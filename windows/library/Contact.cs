using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

// The same as src/log/contact.ts, and saved in the same way, so that a backup can be used in both.

public sealed record Contact
{
    public required string Id { get; init; }

    /// <summary>In milliseconds since 1970.</summary>
    public required long Time { get; init; }
    public required string Call { get; init; }

    /// <summary>Null if only the band is known.</summary>
    public double? Khz { get; init; }

    /// <summary>Such as 40 m, or empty.</summary>
    public string Band { get; init; } = "";
    public string Mode { get; init; } = "";

    /// <summary>The report given.</summary>
    public string Sent { get; init; } = "";
    public string Received { get; init; } = "";
    public string Name { get; init; } = "";
    public string Place { get; init; } = "";

    /// <summary>The park or summit that the other station is at.</summary>
    public string Reference { get; init; } = "";
    public string Notes { get; init; } = "";

    /// <summary>The callsign used.</summary>
    public string Station { get; init; } = "";

    /// <summary>The activation it belongs to.</summary>
    public string? Activation { get; init; }
}

[JsonConverter(typeof(ProgrammeConverter))]
public sealed record Programme(string Id, string Label, string Place, int Needed, string Pattern, string Example)
{
    public static readonly Programme Pota = new("pota", "POTA", "Park", 10, @"^[A-Z0-9]{1,4}-[0-9]{4,5}$", "US-0001");
    public static readonly Programme Sota = new("sota", "SOTA", "Summit", 4, @"^[A-Z0-9]{1,8}/[A-Z0-9]{2,3}-[0-9]{3}$", "W4C/WM-001");
    public static readonly IReadOnlyList<Programme> All = [Pota, Sota];

    public override string ToString() => $"{Place} ({Label})";
}

internal sealed class ProgrammeConverter : JsonConverter<Programme>
{
    public override Programme Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options)
    {
        var id = reader.GetString();
        return Programme.All.FirstOrDefault(x => x.Id == id) ?? throw new JsonException();
    }

    public override void Write(Utf8JsonWriter writer, Programme value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value.Id);
}

/// <summary>Going on the air from a park or summit.</summary>
public sealed record Activation
{
    public required string Id { get; init; }
    public required Programme Programme { get; init; }

    /// <summary>One, or several parks that overlap.</summary>
    public required IReadOnlyList<string> References { get; init; }
    public required string Station { get; init; }
    public required long From { get; init; }

    /// <summary>Null while it goes on.</summary>
    public long? To { get; init; }
}

public static partial class Contacts
{
    public static readonly IReadOnlyList<string> Modes = ["CW", "SSB", "FM", "AM", "FT8", "FT4", "JS8", "RTTY", "PSK31", "Other"];

    private static readonly (string Band, double From, double To)[] Limits =
    [
        ("160 m", 1800, 2000), ("80 m", 3500, 4000), ("60 m", 5250, 5450), ("40 m", 7000, 7300),
        ("30 m", 10100, 10150), ("20 m", 14000, 14350), ("17 m", 18068, 18168), ("15 m", 21000, 21450),
        ("12 m", 24890, 24990), ("10 m", 28000, 29700), ("6 m", 50000, 54000), ("2 m", 144000, 148000),
        ("1.25 m", 222000, 225000), ("70 cm", 420000, 450000),
    ];

    public static readonly IReadOnlyList<string> Bands = [.. Limits.Select(x => x.Band)];

    /// <summary>The bands that each station was worked on.</summary>
    public static Dictionary<string, HashSet<string>> WorkedBands(IEnumerable<Contact> contacts) =>
        contacts.GroupBy(x => BaseCall(x.Call)).ToDictionary(x => x.Key, x => x.Select(c => c.Band).ToHashSet());

    public static string NewId() => Guid.NewGuid().ToString();

    public static string BandFor(double khz) => Limits.FirstOrDefault(x => khz >= x.From && khz <= x.To).Band ?? "";

    /// <summary>What was typed, split into references. Null if one of them can't be right.</summary>
    public static IReadOnlyList<string>? ReadReferences(Programme programme, string text)
    {
        var found = Separators().Split(text.ToUpperInvariant()).Where(x => x.Length > 0).Distinct().ToList();
        // A summit has the one.
        if (found.Count == 0 || (programme == Programme.Sota && found.Count > 1)) return null;
        return found.All(x => Regex.IsMatch(x, programme.Pattern)) ? found : null;
    }

    /// <summary>Letters, digits and slashes with at least one of the first two.</summary>
    public static bool IsCallsign(string text) => text.Length > 2 && Callsign().IsMatch(text);

    /// <summary>The callsign itself, without where or how someone is on the air.</summary>
    public static string BaseCall(string call) => call.Split('/').Aggregate((best, part) =>
        IsCallsign(part) && part.Length > (IsCallsign(best) ? best.Length : 0) ? part : best);

    /// <summary>Megahertz or kilohertz, whichever it must be.</summary>
    public static double? ReadFrequency(string text)
    {
        if (!double.TryParse(text.Trim().Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out var n)) return null;
        if (!(n > 0) || !double.IsFinite(n)) return null;
        return Math.Round((n < 1000 ? n * 1000 : n) * 1000) / 1000;
    }

    public static string ShowFrequency(double khz) =>
        (khz / 1000).ToString(khz % 1 != 0 ? "F4" : "F3", CultureInfo.InvariantCulture);

    /// <summary>The usual report for a mode.</summary>
    public static string UsualReport(string mode) => mode switch
    {
        "CW" or "RTTY" or "PSK31" => "599",
        "SSB" or "FM" or "AM" => "59",
        _ => "",
    };

    /// <summary>What a programme counts a station once for.</summary>
    private static object Once(Programme programme, Contact c) =>
        programme == Programme.Sota ? BaseCall(c.Call) : (c.Call, c.Band, c.Mode, c.Reference);

    /// <summary>The contacts of a day that count, as each day in UTC is an activation of its own.</summary>
    public static int Counted(Activation activation, IEnumerable<Contact> contacts, string day) => contacts
        .Where(c => c.Activation == activation.Id && Utc.Day(c.Time) == day)
        .DistinctBy(c => Once(activation.Programme, c))
        .Count();

    /// <summary>An earlier contact that this one repeats: the same station, band and mode on the same day.</summary>
    public static Contact? DuplicateOf(Contact c, IEnumerable<Contact> contacts) => contacts.FirstOrDefault(x =>
        x.Id != c.Id && x.Call == c.Call && x.Band == c.Band && x.Mode == c.Mode && x.Reference == c.Reference
        && x.Activation == c.Activation && Utc.Day(x.Time) == Utc.Day(c.Time));

    /// <summary>What is known of a station: its country, and whether it was worked before.</summary>
    public static (string Text, bool Twice) About(Contact c, IReadOnlyList<Contact> contacts)
    {
        if (DuplicateOf(c, contacts) is { } twice)
            return ($"Already logged at {Utc.Clock(twice.Time)} UTC on this band and mode", true);
        var earlier = contacts.Where(x => x.Id != c.Id && BaseCall(x.Call) == BaseCall(c.Call)).ToList();
        var worked = "";
        if (earlier.Count > 0)
        {
            var name = earlier.FirstOrDefault(x => x.Name.Length > 0)?.Name;
            var times = earlier.Count == 1 ? "once" : $"{earlier.Count} times";
            var band = earlier[0].Band.Length == 0 ? "" : $", {earlier[0].Band}";
            worked = $"{(name == null ? "Worked" : $"{name}, worked")} {times}, last on {Utc.ShowDay(earlier[0].Time)}{band}";
        }
        return (string.Join(". ", new[] { Countries.Of(c.Call) ?? "", worked }.Where(x => x.Length > 0)), false);
    }

    public static string Count(int n) => $"{n:N0} {(n == 1 ? "contact" : "contacts")}";

    /// <summary>Those that have every word of a search in them.</summary>
    public static IEnumerable<Contact> Search(Logbook log, string search)
    {
        var words = search.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (words.Length == 0) return log.Contacts;
        var places = log.Activations.ToDictionary(x => x.Id, x => string.Join(' ', x.References));
        return log.Contacts.Where(c =>
        {
            var place = c.Activation != null && places.TryGetValue(c.Activation, out var known) ? known : "";
            var all = string.Join(' ', c.Call, c.Name, c.Place, c.Reference, c.Notes, c.Mode, c.Band, c.Band.Replace(" ", ""), Utc.Day(c.Time), place);
            return words.All(x => all.Contains(x, StringComparison.OrdinalIgnoreCase));
        });
    }

    [GeneratedRegex(@"[\s,;]+")]
    private static partial Regex Separators();

    [GeneratedRegex(@"^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9]+(?:/[A-Z0-9]+)*$")]
    private static partial Regex Callsign();
}

using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

public sealed record Imported(IReadOnlyList<Contact> Contacts, IReadOnlyList<Activation> Activations, int Skipped);

/// <summary>Files that logs are exchanged in. The same as src/log/adif.ts.</summary>
public static partial class Adif
{
    /// <summary>Modes that ADIF files under another.</summary>
    private static readonly Dictionary<string, string> Groups = new() { ["FT4"] = "MFSK", ["JS8"] = "MFSK", ["PSK31"] = "PSK" };

    /// <summary>ADIF counts characters, of which only the plain ones are allowed.</summary>
    private static string Plain(string value) =>
        NotPlain().Replace(Breaks().Replace(value.Normalize(NormalizationForm.FormD), " "), "").Trim();

    private static string? Field(string name, string value)
    {
        var text = Plain(value);
        return text.Length == 0 ? null : $"<{name}:{text.Length}>{text}";
    }

    /// <summary>`mine` is the park or summit the user was at.</summary>
    private static string Record(Contact c, Programme? programme = null, string mine = "")
    {
        var group = Groups.GetValueOrDefault(c.Mode);
        // Two kinds of place look different enough to tell apart.
        var theirs = Park().IsMatch(c.Reference) ? "POTA" : Summit().IsMatch(c.Reference) ? "SOTA" : null;
        var mhz = c.Khz is { } khz ? (Math.Round(khz * 1000) / 1e6).ToString(CultureInfo.InvariantCulture) : "";
        List<string?> all =
        [
            Field("CALL", c.Call),
            Field("QSO_DATE", Utc.Show(c.Time, "yyyyMMdd")),
            Field("TIME_ON", Utc.Show(c.Time, "HHmmss")),
            Field("BAND", c.Band.Replace(" ", "")),
            Field("FREQ", mhz),
            Field("MODE", group ?? (c.Mode == "Other" ? "" : c.Mode)),
            Field("SUBMODE", group == null ? "" : c.Mode),
            Field("RST_SENT", c.Sent),
            Field("RST_RCVD", c.Received),
            Field("NAME", c.Name),
            Field("QTH", c.Place),
            Field("STATION_CALLSIGN", c.Station),
        ];
        if (programme != null && mine.Length > 0)
            all.AddRange([Field("MY_SIG", programme.Label), Field("MY_SIG_INFO", mine), Field($"MY_{programme.Label}_REF", mine)]);
        if (theirs != null)
            all.AddRange([Field("SIG", theirs), Field("SIG_INFO", c.Reference), Field($"{theirs}_REF", c.Reference)]);
        all.AddRange([Field("COMMENT", c.Notes), "<EOR>"]);
        return string.Join(' ', all.Where(x => x != null));
    }

    private static string File(IEnumerable<string> records, long now) => string.Join('\n',
        "Fieldcopy log",
        Field("ADIF_VER", "3.1.4"),
        Field("CREATED_TIMESTAMP", Utc.Show(now, "yyyyMMdd HHmmss")),
        Field("PROGRAMID", "Fieldcopy"),
        "<EOH>") + "\n\n" + string.Join('\n', records) + "\n";

    public static string Write(IEnumerable<Contact> contacts, IReadOnlyList<Activation> activations, long? now = null) => File(
        contacts.OrderBy(c => c.Time).Select(c =>
        {
            var from = activations.FirstOrDefault(x => x.Id == c.Activation);
            return Record(c, from?.Programme, string.Join(',', from?.References ?? []));
        }),
        now ?? Utc.Now);

    public static string Write(Activation activation, string reference, IEnumerable<Contact> contacts, long? now = null) => File(
        contacts.Where(c => c.Activation == activation.Id).OrderBy(c => c.Time).Select(c => Record(c, activation.Programme, reference)),
        now ?? Utc.Now);

    /// <summary>Named as POTA asks for: callsign, park and date.</summary>
    public static string FileName(Activation activation, string reference) =>
        $"{activation.Station}@{reference}-{Utc.Show(activation.From, "yyyyMMdd")}.adi".Replace('/', '-');

    private static IEnumerable<Dictionary<string, string>> Records(string source)
    {
        var header = HeaderEnd().Match(source);
        var at = header.Success ? header.Index + header.Length : 0;
        var fields = new Dictionary<string, string>();
        for (var tag = Tag().Match(source, at); tag.Success; tag = Tag().Match(source, at))
        {
            at = tag.Index + tag.Length;
            var name = tag.Groups[1].Value.ToUpperInvariant();
            var length = tag.Groups[2].Value;
            if (name == "EOR")
            {
                yield return fields;
                fields = [];
            }
            else if (length.Length > 0)
            {
                var end = (int)Math.Min(source.Length, at + (long.TryParse(length, out var n) ? Math.Min(n, int.MaxValue) : 0));
                fields[name] = source[at..end].Trim();
                at = end;
            }
        }
    }

    /// <summary>Reads the contacts in a file. Those without a callsign or a time are counted as left out.</summary>
    public static Imported Read(string source, Func<string> id)
    {
        var contacts = new List<Contact>();
        var activations = new Dictionary<string, Activation>();
        var skipped = 0;
        foreach (var f in Records(source))
        {
            string Get(params string[] names) => names.Select(x => f.GetValueOrDefault(x)).FirstOrDefault(x => x != null) ?? "";
            var clock = Get("TIME_ON");
            var time = Utc.Read(Get("QSO_DATE"), clock.Length == 0 ? "0000" : clock);
            var call = Get("CALL").ToUpperInvariant();
            if (call.Length == 0 || time is not { } at)
            {
                skipped++;
                continue;
            }
            double? khz = double.TryParse(Get("FREQ"), NumberStyles.Float, CultureInfo.InvariantCulture, out var mhz) && mhz > 0 && double.IsFinite(mhz)
                ? Math.Round(mhz * 1e6) / 1000
                : null;
            var station = Get("STATION_CALLSIGN", "OPERATOR").ToUpperInvariant();
            var band = Get("BAND").ToLowerInvariant();
            var submode = Get("SUBMODE");
            var mode = (submode.Length > 0 ? submode : Get("MODE")).ToUpperInvariant();
            bool Is(string label) => Get($"MY_{label}_REF").Length > 0 || Get("MY_SIG").Equals(label, StringComparison.OrdinalIgnoreCase);
            var programme = Is("SOTA") ? Programme.Sota : Is("POTA") ? Programme.Pota : null;
            var mine = Get("MY_SOTA_REF", "MY_POTA_REF", "MY_SIG_INFO").ToUpperInvariant();
            Activation? activation = null;
            if (mine.Length > 0 && programme != null)
            {
                // One for each place and day.
                var key = $"{station} {mine} {f["QSO_DATE"]}";
                var known = activations.GetValueOrDefault(key) ?? new Activation
                {
                    Id = id(),
                    Programme = programme,
                    References = Between().Split(mine).Where(x => x.Length > 0).ToList(),
                    Station = station,
                    From = at,
                    To = at,
                };
                activation = activations[key] = known with { From = Math.Min(known.From, at), To = Math.Max(known.To ?? at, at) };
            }
            contacts.Add(new Contact
            {
                Id = id(),
                Time = at,
                Call = call[..Math.Min(call.Length, 20)],
                Khz = khz,
                Band = band.Length > 0 ? BandName().Replace(band, "$1 $2") : khz is { } known2 ? Contacts.BandFor(known2) : "",
                Mode = mode is "USB" or "LSB" ? "SSB" : mode,
                Sent = Get("RST_SENT"),
                Received = Get("RST_RCVD"),
                Name = Get("NAME"),
                Place = Get("QTH"),
                Reference = Get("POTA_REF", "SOTA_REF", "SIG_INFO").ToUpperInvariant(),
                Notes = Get("COMMENT", "NOTES"),
                Station = station,
                Activation = activation?.Id,
            });
        }
        return new Imported(contacts, [.. activations.Values], skipped);
    }

    [GeneratedRegex(@"[\r\n\t]+")]
    private static partial Regex Breaks();

    [GeneratedRegex("[^ -~]")]
    private static partial Regex NotPlain();

    [GeneratedRegex(@"^[A-Z0-9]+-[0-9]{4,5}$")]
    private static partial Regex Park();

    [GeneratedRegex(@"/.+-[0-9]{3}$")]
    private static partial Regex Summit();

    [GeneratedRegex("<eoh>", RegexOptions.IgnoreCase)]
    private static partial Regex HeaderEnd();

    [GeneratedRegex("<([a-z0-9_]+)(?::([0-9]+)(?::[^>]*)?)?>", RegexOptions.IgnoreCase)]
    private static partial Regex Tag();

    [GeneratedRegex(@"[\s,]+")]
    private static partial Regex Between();

    [GeneratedRegex(@"^([0-9.]+)\s*(m|cm|mm)$")]
    private static partial Regex BandName();
}

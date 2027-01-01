using System.Globalization;
using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

/// <summary>With a point in its middle.</summary>
public sealed record Country(string Name, Point At);

/// <summary>Tells the country of a callsign, as src/shack/places.ts.</summary>
public static partial class Countries
{
    /// <summary>After a slash, these say how someone is on the air and not where.</summary>
    [GeneratedRegex("^(P|M|MM|AM|A|B|QRP|QRPP|LH|LGT|[0-9])$")]
    private static partial Regex How();

    [GeneratedRegex("^[A-Z0-9]{1,3}[0-9][A-Z0-9]*[A-Z]$")]
    private static partial Regex Call();

    private static readonly Lazy<(Dictionary<int, Country> Ids, Dictionary<string, Country> Prefixes)> Table = new(() =>
    {
        var (ids, prefixes) = (new Dictionary<int, Country>(), new Dictionary<string, Country>());
        foreach (var row in Tables.Rows("entities"))
        {
            var fields = row.Split('|');
            if (fields.Length != 5) continue;
            var country = new Country(fields[1], Tables.Point(fields[2], fields[3]));
            ids[int.Parse(fields[0], CultureInfo.InvariantCulture)] = country;
            foreach (var prefix in fields[4].Split(' ', StringSplitOptions.RemoveEmptyEntries)) prefixes[prefix] = country;
        }
        return (ids, prefixes);
    });

    public static string? Of(string call) => Place(call)?.Name;

    public static Country? ById(int id) => Table.Value.Ids.GetValueOrDefault(id);

    /// <summary>One with a slash, such as EA8/DL1ABC, is where the shorter part says.</summary>
    public static Country? Place(string call)
    {
        var parts = call.ToUpperInvariant().Split('/');
        // At sea or in the air.
        if (parts.Contains("MM") || parts.Contains("AM")) return null;
        var own = parts.Where(x => x.Length > 0 && !How().IsMatch(x)).ToList();
        if (!own.Any(x => Call().IsMatch(x))) return null;
        var where = own.MinBy(x => x.Length)!;
        for (var length = where.Length; length > 0; length--)
            if (Table.Value.Prefixes.TryGetValue(where[..length], out var country)) return country;
        return null;
    }
}

/// <summary>Tables of the site, which are built in.</summary>
internal static class Tables
{
    public static string Text(string name)
    {
        using var reader = new StreamReader(typeof(Tables).Assembly.GetManifestResourceStream(name)!);
        return reader.ReadToEnd();
    }

    /// <summary>The lines between two backticks.</summary>
    public static IEnumerable<string> Rows(string name) => Text(name).Split('`')[1].Split('\n').Select(x => x.TrimEnd('\r'));

    public static Point Point(string lat, string lon) =>
        new(double.Parse(lat, CultureInfo.InvariantCulture), double.Parse(lon, CultureInfo.InvariantCulture));
}

using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

/// <summary>Tells the country of a callsign, as src/shack/places.ts.</summary>
public static partial class Countries
{
    /// <summary>After a slash, these say how someone is on the air and not where.</summary>
    [GeneratedRegex("^(P|M|MM|AM|A|B|QRP|QRPP|LH|LGT|[0-9])$")]
    private static partial Regex How();

    [GeneratedRegex("^[A-Z0-9]{1,3}[0-9][A-Z0-9]*[A-Z]$")]
    private static partial Regex Call();

    private static readonly Lazy<Dictionary<string, string>> Prefixes = new(() =>
    {
        using var reader = new StreamReader(typeof(Countries).Assembly.GetManifestResourceStream("entities")!);
        var found = new Dictionary<string, string>();
        foreach (var row in reader.ReadToEnd().Split('`')[1].Split('\n'))
        {
            var fields = row.Split('|');
            if (fields.Length != 5) continue;
            foreach (var prefix in fields[4].Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries)) found[prefix] = fields[1];
        }
        return found;
    });

    /// <summary>One with a slash, such as EA8/DL1ABC, is where the shorter part says.</summary>
    public static string? Of(string call)
    {
        var parts = call.Split('/');
        // At sea or in the air.
        if (parts.Contains("MM") || parts.Contains("AM")) return null;
        var own = parts.Where(x => x.Length > 0 && !How().IsMatch(x)).ToList();
        if (!own.Any(x => Call().IsMatch(x))) return null;
        var where = own.MinBy(x => x.Length)!;
        for (var length = where.Length; length > 0; length--)
            if (Prefixes.Value.TryGetValue(where[..length], out var country)) return country;
        return null;
    }
}

using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

/// <summary>A place that someone typed or chose.</summary>
public sealed record Found(string Name, Point At, string? Where = null)
{
    /// <summary>Whether it is only the middle of a country.</summary>
    public bool Rough { get; init; }
    public bool City { get; init; }
}

public static class Places
{
    /// <summary>As it is usually written: letters in capitals, except the last two of a locator.</summary>
    public static string Tidy(string text)
    {
        var clean = text.Trim().ToUpperInvariant();
        return Geo.IsLocator(clean) ? clean[..4] + clean[4..].ToLowerInvariant() : clean;
    }

    /// <summary>Reads a locator or a callsign.</summary>
    public static Found? Find(string text)
    {
        var clean = Tidy(text);
        if (Geo.IsLocator(clean)) return new(clean, Geo.FromLocator(clean));
        return Countries.Place(clean) is { } country ? new(clean, country.At, country.Name) { Rough = true } : null;
    }

    /// <summary>What was typed, or the city that fits it best.</summary>
    public static async Task<Found?> Read(string text) =>
        Geo.ReadPoint(text) is { } at ? new(Geo.ToLocator(at), at)
        : Find(text) ?? (await Task.Run(() => Cities.Find(text, 1))).FirstOrDefault();
}

/// <summary>The larger towns of the world, as in src/shack/cities.ts.</summary>
public static partial class Cities
{
    /// <summary>What it is found by, and the words of the country with the state in the US.</summary>
    private sealed record Row(string Key, string[] About, Found Found);

    [GeneratedRegex("\\p{M}+")]
    private static partial Regex Marks();

    [GeneratedRegex("[-'’.]")]
    private static partial Regex Signs();

    private static string Fold(string text) =>
        Signs().Replace(Marks().Replace(text.Normalize(NormalizationForm.FormD), "").ToLowerInvariant(), " ").Trim();

    private static string[] Words(string text) => Fold(text).Split([' ', ','], StringSplitOptions.RemoveEmptyEntries);

    private static string Country(string code)
    {
        try
        {
            return new RegionInfo(code).EnglishName;
        }
        catch (ArgumentException)
        {
            return code;
        }
    }

    /// <summary>The list is large, so it is read when it is first needed.</summary>
    private static readonly Lazy<List<Row>> Table = new(() =>
    {
        var names = new Dictionary<string, (string Where, string[] About)>();
        return [.. Tables.Rows("cities").Select(x => x.Split('|')).Where(x => x.Length == 4).Select(x =>
        {
            if (!names.TryGetValue(x[1], out var country))
            {
                var where = Country(x[1][..2]);
                if (x[1].Length > 3) where = $"{x[1][3..]}, {where}";
                names[x[1]] = country = (where, Words(where));
            }
            return new Row(Fold(x[0]), country.About, new(x[0], Tables.Point(x[2], x[3]), country.Where) { City = true });
        })];
    });

    /// <summary>The largest whose names start with a text. After a comma, it can say where, as in Paris, France.</summary>
    public static IReadOnlyList<Found> Find(string text, int most = 4)
    {
        var parts = text.Split(',', 2);
        var name = Fold(parts[0]);
        if (name.Length < 2) return [];
        var words = parts.Length > 1 ? Words(parts[1]) : [];
        // Those with just this name come first.
        return [.. Table.Value
            .Where(row => row.Key.StartsWith(name, StringComparison.Ordinal)
                && words.All(word => row.About.Any(x => x.StartsWith(word, StringComparison.Ordinal))))
            .OrderBy(row => row.Key != name)
            .Take(most)
            .Select(row => row.Found)];
    }
}

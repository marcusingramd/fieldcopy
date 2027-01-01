namespace Fieldcopy.Core;

/// <summary>Lists that the site has in its source, between backticks.</summary>
internal static class Lists
{
    public static string[] Read(string name)
    {
        using var reader = new StreamReader(typeof(Lists).Assembly.GetManifestResourceStream(name)!);
        return [.. reader.ReadToEnd().Replace("\r", "").Split('`').Where((_, i) => i % 2 == 1).Select(x => x.Trim())];
    }

    public static string[] Words(string text) => text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
}

internal static class Randoms
{
    public static T Pick<T>(this Random random, IReadOnlyList<T> from) => from[random.Next(from.Count)];

    public static List<T> Shuffled<T>(this Random random, IEnumerable<T> items)
    {
        var all = items.ToArray();
        random.Shuffle(all);
        return [.. all];
    }

    public static T Weighted<T>(this Random random, IReadOnlyList<T> items, Func<T, double> weight)
    {
        var left = random.NextDouble() * items.Sum(weight);
        foreach (var item in items)
        {
            left -= weight(item);
            if (left <= 0) return item;
        }
        return items[^1];
    }
}

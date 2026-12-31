using System.Net.Http.Headers;
using System.Text.Json.Serialization;

namespace Fieldcopy.Core;

public sealed record Asset(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("browser_download_url")] string Url);

public sealed record Release(
    [property: JsonPropertyName("tag_name")] string Tag,
    [property: JsonPropertyName("draft")] bool Draft,
    [property: JsonPropertyName("assets")] IReadOnlyList<Asset> Assets);

public sealed record Update(string Version, string Url);

/// <summary>Looks on GitHub for a new version. It is downloaded in the browser, and only if the user chooses to.</summary>
public static class Updates
{
    private const string Releases = "https://api.github.com/repos/marcusingramd/fieldcopy/releases?per_page=20";

    /// <summary>Versions of the app are tagged so, as the site is in the same place.</summary>
    private const string Tag = "app-v";

    /// <summary>The newest release after a version that has a file with an ending.</summary>
    public static Update? Newest(IEnumerable<Release> releases, Version own, string ending) =>
        releases
            .Where(x => !x.Draft && x.Tag.StartsWith(Tag, StringComparison.Ordinal))
            .Select(x => (
                Version: Version.TryParse(x.Tag[Tag.Length..], out var version) ? version : null,
                x.Assets.FirstOrDefault(a => a.Name.EndsWith(ending, StringComparison.Ordinal))?.Url))
            .Where(x => x.Version > own && x.Url != null)
            .OrderByDescending(x => x.Version)
            .Select(x => new Update(x.Version!.ToString(), x.Url!))
            .FirstOrDefault();

    /// <summary>Fails without a connection.</summary>
    public static async Task<Update?> Check(Version own, string ending)
    {
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
        client.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("Fieldcopy", own.ToString()));
        client.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
        return Newest(System.Text.Json.JsonSerializer.Deserialize<List<Release>>(await client.GetStringAsync(Releases)) ?? [], own, ending);
    }
}

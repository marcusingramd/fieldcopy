using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

// The same as src/shack/feeds.ts.

public sealed record Spot
{
    public required string Id { get; init; }

    /// <summary>In milliseconds since 1970.</summary>
    public required long Time { get; init; }
    public required string Call { get; init; }
    public required double Khz { get; init; }
    public string Mode { get; init; } = "";

    /// <summary>The country, park or summit.</summary>
    public string Where { get; init; } = "";

    /// <summary>The number of a park or summit.</summary>
    public string? Reference { get; init; }
    public double? Lat { get; init; }
    public double? Lon { get; init; }

    public Point? Place => Lat is { } lat && Lon is { } lon ? new Point(lat, lon) : null;
}

public sealed record SpaceWeather
{
    public int? Flux { get; init; }
    public int? Sunspots { get; init; }
    public double? K { get; init; }
    public int? A { get; init; }
    public string? Xray { get; init; }
    public int? Wind { get; init; }

    /// <summary>From 0 to 5, as is the storm.</summary>
    public int? Blackout { get; init; }
    public int? Storm { get; init; }

    /// <summary>Whether bands may be worse than in the forecast.</summary>
    public bool Disturbed => K >= 5 || Blackout > 0 || Storm > 0;
}

/// <summary>Reads what the sites send.</summary>
public static partial class Spots
{
    /// <summary>In kHz.</summary>
    private static readonly (string Name, int From, int MorseEnds, int To)[] Limits =
    [
        ("160 m", 1800, 1840, 2000), ("80 m", 3500, 3570, 4000), ("60 m", 5250, 5357, 5450), ("40 m", 7000, 7040, 7300),
        ("30 m", 10100, 10130, 10150), ("20 m", 14000, 14070, 14350), ("17 m", 18068, 18095, 18168), ("15 m", 21000, 21070, 21450),
        ("12 m", 24890, 24915, 24990), ("10 m", 28000, 28070, 29700), ("6 m", 50000, 50100, 54000), ("2 m", 144000, 144110, 148000),
    ];
    public static readonly IReadOnlyList<string> Bands = [.. Limits.Select(x => x.Name)];

    [GeneratedRegex("\\b(FT8|FT4|JS8|RTTY|PSK\\d*|SSTV|SSB|USB|LSB|FM|MSK\\d*|Q65|VARA\\w*|DIGI|FST4\\w*)\\b", RegexOptions.IgnoreCase)]
    private static partial Regex OtherModes();

    [GeneratedRegex("\\bCW\\b", RegexOptions.IgnoreCase)]
    private static partial Regex Morse();

    [GeneratedRegex("\\bQRT\\b", RegexOptions.IgnoreCase)]
    private static partial Regex Ended();

    [GeneratedRegex("^\\d{4} \\d\\d \\d\\d +-?\\d+ +(\\d+)")]
    private static partial Regex Daily();

    /// <summary>Cluster spots do not say the mode, so it is told from the comment or the frequency.</summary>
    public static string ModeOf(double khz, string comment)
    {
        if (OtherModes().Match(comment) is { Success: true } said)
        {
            var mode = said.Value.ToUpperInvariant();
            return mode is "USB" or "LSB" ? "SSB" : mode;
        }
        return Morse().IsMatch(comment) || Limits.Any(x => khz >= x.From && khz < x.MorseEnds) ? "CW" : "";
    }

    private static double? Number(string? text) =>
        double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var x) && double.IsFinite(x) ? x : null;

    private static long? Utc(string? text, string? format = null)
    {
        const DateTimeStyles Style = DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal;
        var read = format == null
            ? DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, Style, out var time)
            : DateTimeOffset.TryParseExact(text, format, CultureInfo.InvariantCulture, Style, out time);
        return read ? time.ToUnixTimeMilliseconds() : null;
    }

    /// <summary>One for each station, the latest.</summary>
    private static List<Spot> Latest(IEnumerable<Spot> spots) =>
        [.. spots.Where(x => x.Call.Length > 0 && x.Khz > 0).OrderByDescending(x => x.Time).DistinctBy(x => x.Id)];

    /// <summary>
    /// Lines such as K8PG^7035.5^W1AW/5^tnx^0550 2026-12-30^L^E^NA^40M^United States^291, with who heard it first.
    /// </summary>
    public static List<Spot> ParseCluster(string text) => Latest(text.Split('\n').SelectMany(IEnumerable<Spot> (line) =>
    {
        var parts = line.Trim().Split('^');
        if (parts.Length < 11 || Utc(parts[4], "HHmm yyyy-MM-dd") is not { } time || Number(parts[1]) is not { } khz) return [];
        var call = parts[2];
        var place = Countries.ById((int)(Number(parts[10]) ?? -1)) ?? Countries.Place(call);
        var band = Limits.FirstOrDefault(x => khz >= x.From && khz <= x.To).Name;
        return
        [
            new()
            {
                Id = $"{call} {band}", Time = time, Call = call, Khz = khz, Mode = ModeOf(khz, parts[3]),
                Where = place?.Name ?? parts[9], Lat = place?.At.Lat, Lon = place?.At.Lon,
            },
        ];
    }));

    private static string? Text(JsonNode? x) => x is JsonValue value ? value.ToString() : null;

    private static IEnumerable<JsonObject> Objects(string text) => JsonNode.Parse(text) is JsonArray all
        ? all.OfType<JsonObject>() : throw new JsonException("Not a list");

    public static List<Spot> ParsePota(string text) => Latest(Objects(text).SelectMany(IEnumerable<Spot> (x) =>
    {
        var (call, reference) = (Text(x["activator"]), Text(x["reference"]));
        if (call == null || reference == null || Utc(Text(x["spotTime"])) is not { } time || Ended().IsMatch(Text(x["comments"]) ?? "")) return [];
        return
        [
            new()
            {
                Id = call, Time = time, Call = call, Khz = Number(Text(x["frequency"])) ?? 0, Mode = (Text(x["mode"]) ?? "").ToUpperInvariant(),
                Where = Text(x["name"]) ?? reference, Reference = reference, Lat = Number(Text(x["latitude"])), Lon = Number(Text(x["longitude"])),
            },
        ];
    }));

    public static List<Spot> ParseSota(string text)
    {
        var ended = new HashSet<string>();
        var spots = new List<Spot>();
        foreach (var (time, x) in Objects(text).Select(x => (Time: Utc(Text(x["timeStamp"])), x)).Where(x => x.Time != null).OrderByDescending(x => x.Time))
        {
            if (Text(x["activatorCallsign"])?.ToUpperInvariant() is not { } call || Text(x["summitCode"]) is not { } summit) continue;
            // The latest comes first, so what follows an end is over.
            if (Text(x["type"]) == "QRT" || Ended().IsMatch(Text(x["comments"]) ?? "")) ended.Add(call);
            if (ended.Contains(call) || Number(Text(x["frequency"])) is not { } mhz) continue;
            spots.Add(new()
            {
                Id = call, Time = time!.Value, Call = call, Khz = Math.Round(mhz * 10000) / 10, Mode = (Text(x["mode"]) ?? "").ToUpperInvariant(),
                Where = Text(x["summitName"]) ?? summit, Reference = summit, Lat = Number(Text(x["latitude"])), Lon = Number(Text(x["longitude"])),
            });
        }
        return Latest(spots);
    }

    /// <summary>The last line of NOAA's daily figures: date, flux, sunspots.</summary>
    public static int? ParseSunspots(string text) =>
        Daily().Match(text.Trim().Split('\n')[^1]) is { Success: true } line ? int.Parse(line.Groups[1].Value, CultureInfo.InvariantCulture) : null;

    /// <summary>NOAA's forecast of the sunspot number, smoothed over a year, for each month such as 2026-12.</summary>
    public static Dictionary<string, double> ParseSunspotForecast(string text)
    {
        var found = new Dictionary<string, double>();
        foreach (var x in Objects(text).Take(24))
            if (Text(x["time-tag"]) is { } month && Number(Text(x["predicted_ssn"])) is { } number) found[month] = number;
        return found;
    }

    /// <summary>Takes what gets the text at a path. What fails is left out.</summary>
    public static async Task<SpaceWeather> Weather(Func<string, Task<string>> get)
    {
        async Task<T?> Part<T>(string path, Func<string, T?> read)
        {
            try
            {
                return read(await get(path));
            }
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException or ArgumentException)
            {
                return default;
            }
        }
        static JsonNode? Newest(string text) => (JsonNode.Parse(text) as JsonArray)?.FirstOrDefault();
        var flux = Part("products/summary/10cm-flux.json", x => Number(Text(Newest(x)?["flux"])));
        var sunspots = Part("text/daily-solar-indices.txt", ParseSunspots);
        var k = Part("products/noaa-planetary-k-index.json", x => (JsonNode.Parse(x) as JsonArray)?.LastOrDefault());
        var xray = Part("json/goes/primary/xray-flares-latest.json", x => Text(Newest(x)?["current_class"]));
        var wind = Part("products/summary/solar-wind-speed.json", x => Number(Text(Newest(x)?["proton_speed"])));
        var scales = await Part("products/noaa-scales.json", x => JsonNode.Parse(x)?["0"]);
        var index = await k as JsonObject;
        var weather = new SpaceWeather
        {
            Flux = (int?)await flux,
            Sunspots = await sunspots,
            K = Number(Text(index?["Kp"])),
            A = (int?)Number(Text(index?["a_running"])),
            Xray = await xray,
            Wind = (int?)await wind,
            Blackout = (int?)Number(Text(scales?["R"]?["Scale"])),
            Storm = (int?)Number(Text(scales?["G"]?["Scale"])),
        };
        return weather != new SpaceWeather() ? weather : throw new HttpRequestException("No connection");
    }
}

/// <summary>Something that is fetched every so often. The last of it is kept for when there is no connection.</summary>
public sealed class Feed<T>(string file, TimeSpan every, Func<Task<T>> load) where T : class
{
    private sealed record Kept(T Data, DateTime At);

    public T? Data { get; private set; }

    /// <summary>When it was fetched.</summary>
    public DateTime? At { get; private set; }
    public bool Failed { get; private set; }

    /// <summary>Called where `Follow` was.</summary>
    public event Action? Changed;

    private void Show(T? data, DateTime? at, bool failed)
    {
        (Data, At, Failed) = (data, at, failed);
        Changed?.Invoke();
    }

    /// <summary>Runs while the page is seen, until it is cancelled.</summary>
    public async Task Follow(CancellationToken stop)
    {
        try
        {
            if (Data == null && await Task.Run(Read, stop) is { } kept) Show(kept.Data, kept.At, false);
            while (true)
            {
                // A clock that was set back must not stop it.
                if (At is { } at) await Task.Delay(TimeSpan.FromTicks(Math.Clamp((at + every - DateTime.UtcNow).Ticks, 0, every.Ticks)), stop);
                try
                {
                    var found = await Task.Run(load, stop);
                    var now = DateTime.UtcNow;
                    await Task.Run(() => Write(new(found, now)), stop);
                    stop.ThrowIfCancellationRequested();
                    Show(found, now, false);
                }
                catch (Exception e) when (!stop.IsCancellationRequested
                    && e is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException or IOException)
                {
                    Show(Data, At, true);
                    await Task.Delay(TimeSpan.FromMinutes(1), stop);
                }
            }
        }
        catch (OperationCanceledException)
        {
            // The page was left.
        }
    }

    private Kept? Read()
    {
        try
        {
            return JsonSerializer.Deserialize<Kept>(File.ReadAllText(file)) is { Data: not null } kept ? kept : null;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException)
        {
            return null;
        }
    }

    private void Write(Kept kept)
    {
        try
        {
            File.WriteAllText(file, JsonSerializer.Serialize(kept));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // It is only for the next time.
        }
    }
}

/// <summary>What the Shack gets from the internet. Files are kept in a folder.</summary>
public sealed class Feeds(string folder)
{
    private const string Noaa = "https://services.swpc.noaa.gov/";

    private static readonly Lazy<HttpClient> Client = new(() =>
    {
        var client = new HttpClient(new SocketsHttpHandler { AutomaticDecompression = System.Net.DecompressionMethods.All, PooledConnectionLifetime = TimeSpan.FromMinutes(10) })
        {
            Timeout = TimeSpan.FromSeconds(20),
        };
        client.DefaultRequestHeaders.UserAgent.ParseAdd("Fieldcopy");
        return client;
    });

    private static Task<string> Get(string url) => Client.Value.GetStringAsync(url);

    private readonly Dictionary<string, Feed<List<Spot>>> spots = [];

    /// <summary>For DX, the latest 200 of all bands or of one.</summary>
    public Feed<List<Spot>> Of(Source source, string band)
    {
        var only = source == Source.Dx && Spots.Bands.Contains(band) ? band.Replace(" m", "M", StringComparison.Ordinal) : "";
        var name = $"{source}-{only}".TrimEnd('-').ToLowerInvariant();
        if (spots.TryGetValue(name, out var feed)) return feed;
        return spots[name] = new(Path.Combine(folder, $"{name}.json"), TimeSpan.FromMinutes(1), source switch
        {
            Source.Pota => async () => Spots.ParsePota(await Get("https://api.pota.app/spot/activator")),
            Source.Sota => async () => Spots.ParseSota(await Get("https://api-db2.sota.org.uk/api/spots/50/all/all")),
            _ => async () => Spots.ParseCluster(await Get($"https://www.hamqth.com/dxc_csv.php?limit=200{(only.Length > 0 ? $"&band={only}" : "")}")),
        });
    }

    public Feed<Dictionary<string, double>> Sunspots { get; } = new(Path.Combine(folder, "sunspots.json"), TimeSpan.FromDays(1),
        async () => Spots.ParseSunspotForecast(await Get($"{Noaa}json/solar-cycle/predicted-solar-cycle.json")));

    public Feed<SpaceWeather> Weather { get; } = new(Path.Combine(folder, "weather.json"), TimeSpan.FromMinutes(10),
        () => Spots.Weather(path => Get(Noaa + path)));
}

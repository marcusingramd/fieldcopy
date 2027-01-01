using System.Diagnostics;
using System.Globalization;
using Fieldcopy.Core;
using Xunit;

namespace Fieldcopy.Tests;

/// <summary>As tests/shack.test.ts and tests/forecast.test.ts.</summary>
public class ShackTest
{
    private static readonly Point London = new(51.5, -0.12), NewYork = new(40.71, -74.01);

    private static long Time(string text) => DateTimeOffset.Parse(text, CultureInfo.InvariantCulture).ToUnixTimeMilliseconds();

    [Fact]
    public void Distances()
    {
        Assert.Equal(5570, Geo.DistanceKm(London, NewYork), 50.0);
        Assert.Equal(288, Geo.Bearing(London, NewYork), 0.5);
        Assert.Equal("FN31pr", Geo.ToLocator(new(41.7148, -72.7272)));
        Assert.Equal("PM95sr", Geo.ToLocator(Geo.FromLocator("PM95sr")));
        Assert.Equal(new(0.5, 1), Geo.FromLocator("JJ00"));
        var parts = Geo.ShortestPath(new(35, 139), new(37, -122));
        Assert.Equal((180.0, -180.0), (parts[0][^1].Lon, parts[1][0].Lon));
        Assert.Single(Geo.ShortestPath(London, NewYork));
        Assert.Equal(51.5, Geo.ReadPoint("51°30'N 0°7'W")!.Value.Lat, 1e-9);
        Assert.Equal(new Point(-33.9, 151.2), Geo.ReadPoint("-33.9, 151.2"));
        Assert.Equal(new Point(-33.9, 151.2), Geo.ReadPoint("-33.9 151.2"));
        Assert.Null(Geo.ReadPoint("91, 0"));
        Assert.Null(Geo.ReadPoint("Paris"));
    }

    [Fact]
    public void Sun()
    {
        Assert.Equal(23.44, Geo.Overhead(Time("2026-06-21T12:00:00Z")).Lat, 0.05);
        var start = Time("2026-06-21T00:00:00Z");
        Assert.InRange(Geo.NextSun(London, start, true)!.Value - Time("2026-06-21T03:43:00Z"), -120_000, 120_000);
        Assert.InRange(Geo.NextSun(London, start, false)!.Value - Time("2026-06-21T20:21:00Z"), -120_000, 120_000);
        Assert.Null(Geo.NextSun(new(78, 15), start, true));
    }

    [Fact]
    public void Zooming()
    {
        const double Shape = 360 / Place.Tall;
        var whole = Place.Start.View(Shape);
        Assert.Equal(1, whole.Zoom(0.5).Zoom, 1e-9);
        var near = whole.Zoom(4, 300, 60).View(Shape);
        // The point stays where it was in the view.
        Assert.Equal(300 / 360.0, (300 - near.Left) / near.Width, 1e-9);
    }

    [Fact]
    public async Task Finding()
    {
        Assert.Equal("Canary Islands", Countries.Of("EA8/DL1ABC"));
        Assert.Equal("Hawaii", Countries.Of("KH6XYZ"));
        Assert.Null(Countries.Of("G4ABC/MM"));
        var paris = (await Places.Read("paris"))!;
        Assert.Equal(("Paris", "France"), (paris.Name, paris.Where));
        Assert.Equal("TX, United States", (await Places.Read("Paris, tx"))!.Where);
        Assert.Equal("São Paulo", (await Places.Read("sao paulo"))!.Name);
        Assert.Equal("FM18", (await Places.Read("fm18"))!.Name);
        Assert.True((await Places.Read("k1abc"))!.Rough);
        Assert.Equal("IO91wm", (await Places.Read("51.5, -0.12"))!.Name);
        Assert.Null(await Places.Read("zzzzzz"));
    }

    [Fact]
    public async Task Reading()
    {
        var spots = Spots.ParseCluster(
            "K8PG^7035.5^W1AW/5^ARRL 250 tnx^0550 2026-12-30^L^E^NA^40M^United States^291\n"
            + "K8PG^7035.4^W1AW/5^^0540 2026-12-30^L^E^NA^40M^United States^291\n"
            + "R6AS^7074.0^R8CGE^<TR> FT8 -14 dB^0548 2026-12-30^L^E^AS^40M^Russia (Asiatic)^15\n<html>\n");
        Assert.Equal(["W1AW/5 CW United States", "R8CGE FT8 Asiatic Russia"], spots.Select(x => $"{x.Call} {x.Mode} {x.Where}"));
        Assert.Equal(Time("2026-12-30T05:50:00Z"), spots[0].Time);
        Assert.Equal("", Spots.ModeOf(14200, ""));

        static List<Spot> Pota(string comments) => Spots.ParsePota($$"""
            [{"spotId":1,"activator":"JL1VNI/1","frequency":"7002","mode":"CW","reference":"JP-1264","name":"Koganei",
              "spotTime":"2026-12-30T05:40:19","latitude":35.7,"longitude":139.5,"comments":{{comments}}}]
            """);
        Assert.Empty(Pota("\"QRT TNX\""));
        var park = Assert.Single(Pota("null"));
        Assert.Equal((7002, new Point(35.7, 139.5)), (park.Khz, park.Place));

        static string Sota(string time, string mhz, string type) => $$"""
            {"activatorCallsign":"JM1OZP/1","summitCode":"JA/YN-092","summitName":"Madarayama","mode":"CW",
             "timeStamp":"2026-12-30T05:{{time}}:00Z","frequency":{{mhz}},"type":"{{type}}"}
            """;
        var spot = Sota("30", "7.0231", "NORMAL");
        Assert.Equal(7023.1, Assert.Single(Spots.ParseSota($"[{spot}]")).Khz);
        Assert.Empty(Spots.ParseSota($"[{Sota("50", "null", "QRT")},{spot}]"));

        Assert.Equal(80, Spots.ParseSunspots("#---\n2026 12 02  114     80      310      2    -999      *  13  1\n"));
        Assert.Null(Spots.ParseSunspots(""));
        Assert.Equal(81.2, Spots.ParseSunspotForecast("""[{"time-tag": "2026-12", "predicted_ssn": 81.2}]""")["2026-12"]);

        var weather = await Spots.Weather(path => path switch
        {
            "products/noaa-planetary-k-index.json" => Task.FromResult("""[{"Kp": 2, "a_running": 7}, {"Kp": 5.33, "a_running": 56}]"""),
            "products/noaa-scales.json" => Task.FromResult("""{"0": {"R": {"Scale": "0"}, "G": {"Scale": "1"}}}"""),
            _ => Task.FromException<string>(new HttpRequestException()),
        });
        Assert.Equal(new SpaceWeather { K = 5.33, A = 56, Blackout = 0, Storm = 1 }, weather);
        Assert.True(weather.Disturbed);
        await Assert.ThrowsAsync<HttpRequestException>(() => Spots.Weather(_ => Task.FromResult("[]")));
    }

    /// <summary>Against the ITU's own program.</summary>
    [Theory]
    [InlineData(1, 60, -10, 24, -61.2623, -49.7414, -49.6375, 110.6084, 1, "20 m", 21.3)]
    [InlineData(2, 140, -10, 38, 17.3818, 91.3635, 4.0668, -90.5972, 1, "20 m", 38.33)]
    [InlineData(3, 60, 2, 24, -12.301, -29.3452, -32.8114, 122.8937, 1, "15 m", 63.83)]
    [InlineData(3, 140, -10, 24, -56.5777, -18.3205, -39.0756, 161.7848, 7, "20 m", 20.53)]
    [InlineData(4, 5, -20, 24, -19.4382, -44.6177, -46.0325, -163.3273, 7, "40 m", 17.12)]
    [InlineData(4, 140, -20, 24, 13.8961, -132.3086, 62.3917, -9.2888, 7, "40 m", 26.11)]
    public async Task Forecasts(
        int month, int sunspots, double power, double needed, double lat, double lon, double toLat, double toLon, int hour, string band, double percent)
    {
        var chart = await Forecast.Chart(new(month, sunspots, power, needed), new(lat, lon), new(toLat, toLon), TestContext.Current.CancellationToken);
        // The band's frequency here differs a little from the one in the case.
        Assert.Equal(percent, chart[Forecast.Bands.ToList().FindIndex(x => x.Band == band)][hour], 2.0);
    }

    [Fact]
    public void Levels() => Assert.Equal([-1, 0, 3, 4], new[] { 5f, 10f, 89f, 100f }.Select(Forecast.LevelOf));

    /// <summary>Also writes the pictures, to look at them.</summary>
    [Fact]
    public async Task Map()
    {
        var colors = new MapColors(new(0xF0, 0xF3, 0xF8), new(0xC4, 0xCA, 0xD3), new(0x1A, 0x1A, 0x1A, 0.3), new(0x00, 0x5F, 0xB8), new(0xC2, 0x7A, 0x1E, 0.47));
        Reach? reach = null;
        await Forecast.Reach(new(6, 56, -8, 24), London, "20 m", 18, x => reach = x, TestContext.Current.CancellationToken);
        var sun = Geo.Overhead(Time("2026-06-21T18:00:00Z"));
        foreach (var (name, place) in new[] { ("world", Place.Start), ("europe", new Place(6, 185, 38)), ("near", new Place(16, 180, 36)) })
        {
            const int Width = 1200, Height = 550;
            var view = place.View((double)Width / Height);
            MapPicture.Draw(view, Width, Height, 1, colors, sun, reach);
            var time = Stopwatch.StartNew();
            var dots = MapPicture.Draw(view, Width, Height, 1, colors, sun, reach);
            TestContext.Current.TestOutputHelper!.WriteLine($"{name}: {time.ElapsedMilliseconds} ms");
            await using var ppm = File.Create($"{name}.ppm");
            ppm.Write(System.Text.Encoding.ASCII.GetBytes($"P6 {Width} {Height} 255\n"));
            ppm.Write([.. Enumerable.Range(0, Width * Height).SelectMany(i => new[] { dots[(4 * i) + 2], dots[(4 * i) + 1], dots[4 * i] })]);
        }

        // The middle of Africa is land, and the middle of the Pacific is sea.
        var plain = MapPicture.Draw(Place.Start.View(360 / Place.Tall), 360, 165, 0, colors, null, null);
        (byte, byte) At(int x, int y) => (plain[((y * 360) + x) * 4], plain[(((y * 360) + x) * 4) + 2]);
        Assert.Equal((0xD3, 0xC4), At(200, 75));
        Assert.Equal((0xF8, 0xF0), At(40, 85));
    }
}

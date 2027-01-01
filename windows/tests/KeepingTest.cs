using Fieldcopy.Core;
using Xunit;

namespace Fieldcopy.Tests;

public class KeepingTest
{
    private static readonly Settings Used = new()
    {
        Mode = Mode.Accurate,
        Decoder = new() { Sensitivity = 7, Noise = Noise.Light, Hz = 610, Within = 200 },
        Plain = false,
        Log = new() { Call = "K1XYZ", Frequency = "14.060", Mode = "CW" },
        Sound = new() { Wpm = 25, EffectiveWpm = 12, Pitch = 550, Volume = 40, Tone = ToneKind.Hum, Silent = true },
        Keying = new() { Type = KeyType.Paddles, Wpm = 18, DahLength = 3 },
        Shack = new() { Station = "FN31", Units = Units.Miles, Source = Source.Pota, Band = "40 m", Morse = false, Reach = false, ReachBand = "15 m", Mode = ForecastMode.Ft8, Watts = 5, Gain = -3 },
        Theme = Look.Dark,
    };

    private static readonly Progress Learned = new()
    {
        Experience = Experience.New,
        Mode = Order.Koch,
        Chars = new Dictionary<string, Stats> { ["K"] = new() { Seen = 3, Correct = 2, Recent = "101" } },
        Codes = new Dictionary<string, Stats> { ["<AR>"] = new() { Seen = 1, Correct = 1, Recent = "1" } },
        Scores = new() { Koch = new Dictionary<int, double> { [0] = 0.95 } },
        Points = new() { Falling = 120, Contact = 40 },
        Speed = new(18, 36),
    };

    [Fact]
    public void Backups()
    {
        var contact = new Contact { Id = "a", Time = 1_700_000_000_000, Call = "W1ABC", Band = "20m", Mode = "CW" };
        var text = Backup.Write(Used, Learned, new Logbook { Contacts = [contact] });
        var read = Backup.Read(text)!;
        Assert.Equal(Used with { History = true }, read.Settings(new() { History = true }));
        Assert.Equal(Json(Learned), Json(read.Progress));
        Assert.Equal([contact], read.Contacts);
        // Read by the site as it is written here.
        Assert.Contains("\"tone\": \"hum\"", text);
        Assert.Contains("\"mode\": \"ft8\"", text);
        Assert.Contains("\"units\": \"miles\"", text);
    }

    private static string Json(Progress x) => System.Text.Json.JsonSerializer.Serialize(x);

    [Fact]
    public void DamagedBackups()
    {
        Assert.Null(Backup.Read("CQ"));
        Assert.Null(Backup.Read("{\"version\":1}"));
        var read = Backup.Read("""
            {"version":1,"settings":{"wpm":900,"tone":"loud","decoder":{"mode":7}},"log":{"contacts":[{"id":"x"},4]},
            "progress":{"mode":"other","chars":{"E":{"seen":-1,"correct":3,"recent":"1x"},"EE":{"seen":1}}}}
            """)!;
        Assert.Equal(new Settings { Sound = new() { Wpm = 40 } }, read.Settings(new()));
        Assert.Equal((Experience.New, Order.Simple), (read.Progress.Experience, read.Progress.Mode));
        Assert.Equal("E", Assert.Single(read.Progress.Chars).Key);
        Assert.Empty(read.Contacts);
    }
}

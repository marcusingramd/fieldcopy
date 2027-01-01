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
        var text = Backup.Write(Used, Learned, new Logbook { Contacts = [contact] }, [new(5, "CQ")]);
        var read = Backup.Read(text)!;
        Assert.Equal(Used with { History = true }, read.Settings!(new() { History = true }));
        Assert.Equal(Json(Learned), Json(read.Progress!));
        Assert.Equal([contact], read.Log!.Contacts);
        Assert.Equal([new Entry(5, "CQ")], read.Texts);
        var some = Backup.Read(Backup.Write(null, null, null, [new(5, "CQ")]))!;
        Assert.True(some is { Progress: null, Settings: null, Log: null, Texts: [_] });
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
        Assert.Equal(new Settings { Sound = new() { Wpm = 40 } }, read.Settings!(new()));
        Assert.Equal((Experience.New, Order.Simple), (read.Progress!.Experience, read.Progress!.Mode));
        Assert.Equal("E", Assert.Single(read.Progress!.Chars).Key);
        Assert.Empty(read.Log!.Contacts);
    }

    private static string Made(string name) => Path.Combine(AppContext.BaseDirectory, name);

    /// <summary>Backups with recordings, from here and from the site and the Android app if they are there.</summary>
    [Fact]
    public void Archives()
    {
        foreach (var name in new[] { "site.zip", "android.zip" })
        {
            if (!File.Exists(Made(name))) continue;
            var folder = Directory.CreateTempSubdirectory().FullName;
            var opened = Backup.Open(Made(name))!;
            Assert.Contains(BackupPart.Recordings, opened.Parts);
            using var recordings = new Recordings(folder);
            Assert.True(Backup.AddRecordings(opened, recordings));
            Assert.Equal(opened.Recordings.Order(), recordings.All!.Select(x => x.Id).Order());
            Assert.Contains(recordings.All!, x => x.Passages is [{ Checked: true }, ..]);
            // Once more changes nothing.
            Assert.True(Backup.AddRecordings(opened, recordings));

            var copy = Made("windows.zip");
            Assert.True(Backup.Write(copy, Backup.Write(Used, null, null, null), recordings.All));
            var again = Backup.Open(copy)!;
            Assert.Equal([BackupPart.Settings, BackupPart.Recordings], again.Parts);
            using var others = new Recordings(Directory.CreateTempSubdirectory().FullName);
            Assert.True(Backup.AddRecordings(again, others));
            Assert.Equal(recordings.All!.Select(x => (x.Id, x.Seconds, x.Checked)), others.All!.Select(x => (x.Id, x.Seconds, x.Checked)));
        }
        File.WriteAllText(Made("no.zip"), "PK no");
        Assert.Null(Backup.Open(Made("no.zip")));
    }
}

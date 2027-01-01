using Fieldcopy.Core;
using Xunit;

namespace Fieldcopy.Tests;

/// <summary>Listens to a recording with windows/core, built for this computer, as fast as it was sent.</summary>
public class DecodeTest
{
    private const int Rate = 48_000, Dit = Rate * 60 / 1000;

    /// <summary>CQ CQ DE K1ABC K, at 20 WPM.</summary>
    private static string Record(string folder)
    {
        var keys = string.Concat("-.-. --.-/-.. ./-.- .---- .- -... -.-./-.-".Select(x => x switch { '.' => "10", '-' => "1110", ' ' => "00", _ => "000000" }));
        var noise = new Random(1);
        var path = Path.Combine(folder, "morse.wav");
        using var file = new BinaryWriter(File.Create(path));
        file.Write(new byte[24]);
        file.Write(Rate);
        file.Write(new byte[16]);
        for (var i = 0; i < (keys.Length + 40) * Dit; i++)
        {
            var key = i / Dit - 20;
            var tone = key >= 0 && key < keys.Length && keys[key] == '1' ? Math.Sin(2 * Math.PI * 600 * i / Rate) * 6000 : 0;
            file.Write((short)(tone + noise.Next(-300, 300)));
        }
        return path;
    }

    [Theory]
    [InlineData(Mode.Fast)]
    [InlineData(Mode.Conversation)]
    [InlineData(Mode.Accurate)]
    public void Decodes(Mode mode)
    {
        var folder = Directory.CreateTempSubdirectory().FullName;
        var store = new Store(folder);
        store.Change(x => x with { Mode = mode, Input = $"file:{Record(folder)}", History = true });
        Assert.Equal(store.Current, new Store(folder).Current);
        using (var history = new History(folder))
        using (var talker = new Talker(folder))
        using (var recordings = new Recordings(Path.Combine(folder, "recordings")))
        using (var listener = new Listener(store, history, talker, recordings))
        {
            var spectrum = new Spectrum();
            var level = 0.0;
            listener.Load(mode);
            listener.Start();
            listener.Record();
            Assert.True(SpinWait.SpinUntil(() =>
            {
                Thread.Sleep(20);
                spectrum.Read(listener);
                level = Math.Max(level, spectrum.Level);
                return listener.Current.Text.EndsWith("C K");
            }, 30_000), listener.Current.ToString());
            Assert.True(level > 0.3);
            Assert.InRange(listener.Current.Hz!.Value, 580, 620);
            listener.Stop();
            Assert.True(SpinWait.SpinUntil(() => listener.Current.Status == Status.Ready, 5000));
            Assert.Equal("CQ DE K1ABC K", listener.Current.Text);
            Assert.True(SpinWait.SpinUntil(() => recordings.All is { Count: 1 }, 5000));
            Check(recordings, mode);
        }
        using var again = new History(folder);
        Assert.True(SpinWait.SpinUntil(() => again.Entries != null, 5000));
        Assert.Equal("CQ DE K1ABC K", Assert.Single(again.Entries!).Text);
        if (mode != Mode.Conversation) return;
        // Goes on from what was kept.
        using var kept = new Talker(folder);
        kept.Open(true);
        Assert.True(SpinWait.SpinUntil(() => kept.Current.Messages.Count > 0, 5000));
        Assert.Equal("K1ABC", Assert.Single(kept.Current.Stations).Call);
        Assert.Equal("Calling any station this is K1ABC over", string.Join(' ', kept.Current.Plain[0].Select(x => x.Text)));
        Assert.Contains("UTC  K1ABC (", kept.Current.AsText());
        Assert.Equal("K1ABC", kept.Current.DraftOf(kept.Current.Stations[0], "").Call);
    }

    [Fact]
    public void PutsTextTogether()
    {
        var copy = new Copy("AB ", "999") + new Copy(" CDE", "9268");
        Assert.Equal(new Copy("AB CDE", "999268"), copy);
        Assert.Equal([("AB ", Doubt.None), ("C", Doubt.Much), ("DE", Doubt.Some)], copy.Parts());
        Assert.Equal("CDE", copy.Latest(4).Text);
    }

    /// <summary>The recording has the sound and the text, which can be corrected.</summary>
    private static void Check(Recordings recordings, Mode mode)
    {
        var made = recordings.All!.Single();
        Assert.InRange(made.Seconds, 5, 30);
        recordings.Split(made);
        Assert.True(SpinWait.SpinUntil(() => recordings.All!.Single().Passages != null, 5000));
        var passages = recordings.All!.Single().Passages!;
        // A passage can end within a word, as Accurate decides on several letters at once.
        Assert.Equal("CQDEK1ABCK", string.Concat(passages.Select(x => x.Decoded)).Replace(" ", ""));
        recordings.Correct(made.Id, 0, passages[0] with { Text = "CQ ", Checked = true });
        Assert.True(SpinWait.SpinUntil(() => recordings.All!.Single().Checked == 1, 5000));

        var saved = Path.Combine(Path.GetDirectoryName(made.File)!, "..", "saved.wav");
        Assert.True(Recordings.Write(recordings.All!.Single(), saved));
        var bytes = File.ReadAllBytes(saved);
        Assert.Equal(bytes.Length - 8, BitConverter.ToInt32(bytes, 4));
        var (sound, text) = RecordingFile.Read(saved);
        Assert.Equal(made.Seconds, sound / 2.0 / 9600, 1e-9);
        Assert.Equal((mode, "CQ"), (text.Settings.Mode, Assert.Single(text.Corrected!).Text));
        Assert.Equal(mode == Mode.Conversation, text.Conversation != null);
        // The tone is in it.
        Assert.Contains(Enumerable.Range(0, sound / 2), i => BitConverter.ToInt16(bytes, 44 + (2 * i)) > 3000);
        recordings.Delete(made.Id);
        Assert.True(SpinWait.SpinUntil(() => recordings.All!.Count == 0, 5000));
        Assert.Empty(Directory.GetFiles(Path.GetDirectoryName(made.File)!));
    }

    [Fact]
    public void SplitsWhereWordsEnd()
    {
        Heard[] heard = [new(3, "CQ ", Ago: 0.5), new(4, "DE", Ago: 0.5), new(9, "K1ABC", Ago: 0.5)];
        var found = Recordings.Passages(heard, "", Mode.Fast, 10);
        Assert.Equal(["CQ DE", "K1ABC"], found.Select(x => x.Decoded));
        Assert.Equal([(1.3, 3.9), (7.3, 8.9)], found.Select(x => (x.From, x.To)));
    }

    /// <summary>A recording that was cut off when the app closed is made whole.</summary>
    [Fact]
    public void Completes()
    {
        var folder = Directory.CreateTempSubdirectory().FullName;
        File.WriteAllBytes(Path.Combine(folder, "1000.wav"), [.. RecordingFile.Head(0, 0), .. new byte[19201]]);
        File.WriteAllText(Path.Combine(folder, "1000.notes"), "{\"mode\":\"accurate\"}\n{\"at\":1,\"text\":\"CQ\"}\n{\"at\":");
        using var recordings = new Recordings(folder);
        Assert.True(SpinWait.SpinUntil(() => recordings.All is { Count: 1 }, 5000));
        var made = recordings.All!.Single();
        Assert.Equal(1, made.Seconds);
        var text = RecordingFile.Read(made.File).Text;
        Assert.Equal((Mode.Accurate, "CQ", "1970-01-01T00:00:01.000Z"), (text.Settings.Mode, text.Heard.Single().Text, text.From));
    }
}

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
        using (var listener = new Listener(store, history, talker))
        {
            var spectrum = new Spectrum();
            var level = 0.0;
            listener.Load(mode);
            listener.Start();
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
}

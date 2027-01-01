using System.Text.Json.Serialization;

namespace Fieldcopy.Core;

public enum ToneKind { Clean, Chirp, Drift, Hum, Buzzer, Spark }

/// <summary>When a tone is on, in seconds.</summary>
public sealed record Span(double From, double To);

/// <summary>How Morse is played.</summary>
public sealed record SoundSettings
{
    /// <summary>Seconds before a text begins, so that the start is not lost.</summary>
    public const double Lead = 0.05;

    /// <summary>Speed of each character.</summary>
    public int Wpm { get; init; } = 20;

    /// <summary>Overall speed once the gaps between characters are stretched.</summary>
    public int EffectiveWpm { get; init; } = 10;
    public int Pitch { get; init; } = 600;

    /// <summary>0 to 100</summary>
    public int Volume { get; init; } = 70;
    public ToneKind Tone { get; init; }

    /// <summary>Signals are shown instead of played.</summary>
    public bool Silent { get; init; }

    [JsonIgnore]
    public double Loudness => Math.Pow(Volume / 100.0, 2) * 0.8;

    /// <summary>Seconds of silence between characters and between words.</summary>
    private static (double Between, double Words) Gaps(double wpm, double effective)
    {
        if (effective >= wpm) return (3.6 / wpm, 8.4 / wpm);
        // Farnsworth timing (ARRL): stretch only the gaps between characters and words.
        var extra = (60 * wpm - 37.2 * effective) / (effective * wpm);
        return (3 * extra / 19, 7 * extra / 19);
    }

    /// <summary>Seconds one character or word takes to play.</summary>
    public double Duration(string word) =>
        word.Sum(c => Morse.CodeOf(c).Sum(x => x == '-' ? 4 : 2) - 1) * 1.2 / Wpm + (word.Length - 1) * Gaps(Wpm, EffectiveWpm).Between;

    public SoundSettings AtSpeed(int speed) => this with { EffectiveWpm = speed, Wpm = Math.Max(Wpm, speed) };

    /// <summary>When the tones of a text are on. The shares are of the speed of a character, and overall.</summary>
    public IReadOnlyList<Span> Spans(string text, double after = Lead, double pace = 1, double overall = 1)
    {
        var dit = 1.2 / (Wpm * pace);
        var (between, words) = Gaps(Wpm * pace, EffectiveWpm * overall);
        var t = after;
        var spans = new List<Span>();
        foreach (var word in Lists.Words(text.ToUpperInvariant()))
        {
            var all = Morse.Signals(word);
            foreach (var code in all)
            {
                spans.AddRange(Spans(code, dit, t));
                t = spans[^1].To + between;
            }
            if (all.Count > 0) t += words - between;
        }
        return spans;
    }

    /// <summary>When the tones of a signal are on, with dits of a length.</summary>
    public static IReadOnlyList<Span> Spans(string code, double dit, double after) =>
        [.. Timing.Standard(code, dit).Select(x => new Span(after + x.Start, after + x.Start + x.Length))];
}

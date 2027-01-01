namespace Fieldcopy.Core;

/// <summary>What a keyer needs from outside. Times are in seconds.</summary>
public interface IClock
{
    double Now { get; }

    /// <summary>Returns a way to cancel it.</summary>
    Action After(double seconds, Action action);
}

/// <summary>A tone that follows a key.</summary>
public interface ITone
{
    void Down(bool on);

    /// <summary>On for a set time.</summary>
    void Pulse(double seconds);
}

/// <summary>Told what was keyed.</summary>
public interface IKeyed
{
    /// <summary>The signal so far, and whether a tone is on.</summary>
    void OnSignal(string code, bool on);

    /// <summary>A pause ended the character.</summary>
    void OnChar(string code, IReadOnlyList<Mark> marks);

    /// <summary>A longer pause ended the word.</summary>
    void OnWord();

    /// <summary>The length of a tone, or of the silence before it.</summary>
    void OnLength(Length kind, double seconds);

    /// <summary>Whether more is clearly to come, so a slow pause should not end the character.</summary>
    bool IsUnfinished(string code);
}

/// <summary>Turns presses into signals: a straight key by timing, paddles by an iambic keyer.</summary>
public sealed class Keyer(IClock clock, Func<KeyingSettings> settings, ITone tone, IKeyed told)
{
    // Between the standard gaps of 1, 3 and 7 dits, so standard timing is read correctly.
    private const double CharGap = 2.4, WordGap = 5;

    /// <summary>Seconds allowed when a character is clearly unfinished.</summary>
    private const double Patience = 0.5;

    private string code = "";
    private List<Mark> marks = [];
    private Action cancel = () => { }, cancelWord = () => { };

    /// <summary>When the character's first tone began, and when the last tone ended.</summary>
    private double startedAt;
    private double? endedAt, downAt;
    private bool wordEnded;

    /// <summary>Estimated dit length of a straight key, which follows the operator's own speed.</summary>
    private double unit;
    private readonly HashSet<Lever> held = [], queued = [];
    private bool sending;
    private Lever last = Lever.Dah;

    private double Dit => settings().DitLength;

    /// <summary>Call before adding to the code.</summary>
    private double ToneStarts()
    {
        var now = clock.Now;
        if (endedAt is { } ended) told.OnLength(code.Length > 0 ? Length.Element : wordEnded ? Length.Word : Length.Letter, now - ended);
        wordEnded = false;
        if (code.Length == 0) (marks, startedAt) = ([], now);
        return now;
    }

    private void ToneEnded(bool isDah, double from, double length)
    {
        endedAt = from + length;
        marks.Add(new Mark(from - startedAt, length));
        told.OnLength(isDah ? Length.Dah : Length.Dit, length);
    }

    public void Press(Lever lever)
    {
        if (lever == Lever.Straight)
        {
            if (downAt != null) return;
            ClearTimers();
            tone.Down(true);
            downAt = ToneStarts();
            told.OnSignal(code, true);
            return;
        }
        if (!held.Add(lever)) return;
        queued.Add(lever);
        if (!sending) Next();
    }

    public void Release(Lever lever)
    {
        if (lever != Lever.Straight)
        {
            held.Remove(lever);
            return;
        }
        if (downAt is not { } from) return;
        var length = clock.Now - from;
        downAt = null;
        tone.Down(false);
        if (unit == 0) unit = Dit;
        // The dividing line sits midway, as a ratio, between a dit and a dah.
        var dah = settings().DahLength;
        var isDah = length >= unit * Math.Sqrt(dah);
        unit = Math.Clamp(unit * 0.75 + (isDah ? length / dah : length) * 0.25, Dit / 2, Dit * 1.25);
        ToneEnded(isDah, from, length);
        code += isDah ? '-' : '.';
        told.OnSignal(code, false);
        // Clipped dits do not mean the gaps are short too.
        WaitForChar(Math.Max(unit, Dit), 0);
    }

    /// <summary>Sends the next element. Squeezing both paddles alternates.</summary>
    private void Next()
    {
        var other = last == Lever.Dit ? Lever.Dah : Lever.Dit;
        bool Wanted(Lever x) => held.Contains(x) || queued.Contains(x);
        if (!Wanted(other) && !Wanted(last))
        {
            sending = false;
            // One dit of silence has already passed.
            WaitForChar(Dit, Dit);
            return;
        }
        if (Wanted(other)) last = other;
        ClearTimers();
        sending = true;
        queued.Remove(last);
        var isDah = last == Lever.Dah;
        var (dit, length) = (Dit, isDah ? Dit * settings().DahLength : Dit);
        tone.Pulse(length);
        var from = ToneStarts();
        code += isDah ? '-' : '.';
        told.OnSignal(code, true);
        cancel = clock.After(length, () =>
        {
            ToneEnded(isDah, from, length);
            told.OnSignal(code, false);
            // From when it began, so that late timers do not add up.
            cancel = clock.After(Math.Max(0, from + length + dit - clock.Now), Next);
        });
    }

    private void WaitForChar(double dit, double passed)
    {
        ClearTimers();
        var charGap = Math.Max(CharGap * dit, told.IsUnfinished(code) ? Patience : 0) - passed;
        var wordGap = Math.Max(WordGap * dit, charGap + passed + dit) - passed;
        cancel = clock.After(charGap, () =>
        {
            var (done, all) = (code, marks);
            (code, marks, last) = ("", [], Lever.Dah);
            told.OnSignal("", false);
            told.OnChar(done, all);
        });
        cancelWord = clock.After(wordGap, () =>
        {
            wordEnded = true;
            told.OnWord();
        });
    }

    private void ClearTimers()
    {
        cancel();
        cancelWord();
    }

    /// <summary>Lets go of everything and drops the unfinished character.</summary>
    public void Reset()
    {
        ClearTimers();
        tone.Down(false);
        (code, downAt, endedAt, wordEnded, sending, last) = ("", null, null, false, false, Lever.Dah);
        held.Clear();
        queued.Clear();
        told.OnSignal("", false);
    }
}

/// <summary>What was keyed freely: text, a prosign, or a signal that means nothing.</summary>
public abstract record KeyedItem
{
    public sealed record Char(char Value) : KeyedItem;

    public sealed record Prosign(Code Code) : KeyedItem;

    public sealed record Unknown(string Code) : KeyedItem;

    public static KeyedItem Read(string code) =>
        // First, because BT is the same signal as an equals sign.
        CodeGroup.FindProsign(code) is { } prosign ? new Prosign(prosign) : Morse.DecodeAny(code) is { } c ? new Char(c) : new Unknown(code);

    /// <summary>Signals that mean nothing are left out.</summary>
    public static string Text(IEnumerable<KeyedItem> items) => string.Concat(items.Select(x => x switch
    {
        Char c => $"{c.Value}",
        Prosign p => p.Code.Id,
        _ => "",
    })).Trim();
}

public enum KeyingMode { Characters, Words, Free }

/// <summary>Keying characters or words that are shown, or anything at all.</summary>
public sealed class KeyingRound : IKeyed
{
    private const int CharacterCount = 20;

    private readonly Func<KeyingSettings> settings;
    private readonly int most, wpm;
    private readonly List<(char Char, bool Right)> results = [];

    /// <summary>`most` is how much is kept of what was keyed freely.</summary>
    public KeyingRound(KeyingMode mode, Progress progress, Func<KeyingSettings> settings, Random? random = null, int most = 60)
    {
        random ??= Random.Shared;
        (Mode, this.settings, this.most, wpm) = (mode, settings, most, settings().Wpm);
        var pool = progress.Known();
        Prompts = mode switch
        {
            KeyingMode.Characters => [.. Enumerable.Range(0, CharacterCount).Select(_ => $"{Lesson.PickReview(progress, pool, random)}")],
            KeyingMode.Words => Copying.Build(progress, CopyKind.Words, random),
            _ => [],
        };
        Characters = mode == KeyingMode.Words ? Copying.CharactersIn(progress, CopyKind.Words) : pool.Count;
    }

    public KeyingMode Mode { get; }
    public IReadOnlyList<string> Prompts { get; }

    /// <summary>How many characters the round is made from.</summary>
    public int Characters { get; }
    public int Index { get; private set; }

    /// <summary>Letters of the prompt keyed so far.</summary>
    public int Letter { get; private set; }

    /// <summary>The last wrong signal, until the letter is keyed correctly.</summary>
    public string? Mistake { get; private set; }
    public IReadOnlyList<KeyedItem> Items { get; private set; } = [];
    public Timing Timing { get; private set; } = new();

    /// <summary>The signal being keyed, and whether the tone is on.</summary>
    public string Signal { get; private set; } = "";
    public bool On { get; private set; }

    public event Action? Changed;

    /// <summary>The lengths that say something in this mode.</summary>
    public IReadOnlyList<Length> Measured => [.. Length.All.Take(Mode switch { KeyingMode.Characters => 3, KeyingMode.Words => 4, _ => 5 })];

    public string? Prompt => Index < Prompts.Count ? Prompts[Index] : null;
    public bool Complete => Prompt is { } prompt && Letter >= prompt.Length;
    public bool Over => Mode != KeyingMode.Free && Prompt == null;
    private char? Target => Prompt is { } prompt && Letter < prompt.Length ? prompt[Letter] : null;
    private int Right => results.Count(x => x.Right);
    public int Points => (int)Math.Floor(Right * Copying.Worth(Characters, wpm) + 0.5);
    public int Percent => results.Count == 0 ? 0 : (int)Math.Floor(100.0 * Right / results.Count + 0.5);
    public IReadOnlyList<string> Missed => [.. results.Where(x => !x.Right).Select(x => $"{x.Char}").Distinct()];

    public void OnSignal(string code, bool on)
    {
        (Signal, On) = (code, on);
        Changed?.Invoke();
    }

    public void OnChar(string code, IReadOnlyList<Mark> marks)
    {
        if (Over) return;
        Timing = Timing with { Code = code, Marks = marks };
        if (Mode == KeyingMode.Free) Items = [.. Items.Append(KeyedItem.Read(code)).TakeLast(most)];
        else if (Target is { } target)
        {
            if (Morse.CharOf(code) == target)
            {
                results.Add((target, Mistake == null));
                Mistake = null;
                Letter++;
            }
            else Mistake = code;
        }
        Changed?.Invoke();
    }

    public void OnWord()
    {
        if (Mode != KeyingMode.Free) return;
        Items = [.. Items.Append(new KeyedItem.Char(' ')).TakeLast(most)];
        Changed?.Invoke();
    }

    public void OnLength(Length kind, double seconds)
    {
        if (Over) return;
        if (kind == Length.Letter || kind == Length.Word)
        {
            if (Mode == KeyingMode.Characters) return;
            // Within a word every pause is between letters. Pauses before a word or after a mistake do not count.
            if (Mode == KeyingMode.Words)
            {
                if (Letter == 0 || Complete || Mistake != null) return;
                kind = Length.Letter;
            }
        }
        Timing = Timing.Add(kind, seconds, settings().DitLength);
    }

    public bool IsUnfinished(string code) => Target is { } target && Morse.CodeOf(target) is var whole && whole != code
        && whole.StartsWith(code, StringComparison.Ordinal);

    public void Advance()
    {
        Index++;
        Letter = 0;
        Changed?.Invoke();
    }

    public void Clear()
    {
        (Items, Timing) = ([], new());
        Changed?.Invoke();
    }
}

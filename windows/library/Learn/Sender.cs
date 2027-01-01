using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

/// <summary>The next thing to send: a signal, a space (empty code) or something with no signal (null).</summary>
public sealed partial record Token(int Length, string? Code, bool Prosign = false)
{
    /// <summary>Prosigns that need no brackets as a word of their own. AS does, being an ordinary word too.</summary>
    private static readonly IReadOnlyList<string> Words = [.. CodeGroup.Prosigns.Select(x => x.Id.Trim('<', '>')).Where(x => x != "AS")];

    /// <summary>
    /// Reads a token from the text, or null if there is nothing complete there yet. `settled` means typing has stopped
    /// for now, so a word at the end is taken as it stands.
    /// </summary>
    public static Token? At(string text, int from, bool settled)
    {
        if (from >= text.Length) return null;
        var rest = text[from..];
        var spaces = rest.TakeWhile(char.IsWhiteSpace).Count();
        if (spaces > 0) return new Token(spaces, "");
        if (Joined().Match(rest) is { Success: true } joined) return new Token(joined.Length, Morse.Signals(joined.Value.ToUpperInvariant())[0], true);
        // Perhaps still being typed.
        if (Joining().IsMatch(rest)) return null;
        if (from == 0 || char.IsWhiteSpace(text[from - 1]))
        {
            var word = string.Concat(rest.TakeWhile(x => !char.IsWhiteSpace(x))).ToUpperInvariant();
            var ended = settled || word.Length < rest.Length;
            if (ended && Words.Contains(word)) return new Token(word.Length, Morse.Signals($"<{word}>")[0], true);
            if (!ended && Words.Any(x => x.StartsWith(word, StringComparison.Ordinal))) return null;
        }
        return new Token(1, Morse.EncodeAny(rest[0]));
    }

    /// <summary>The prosigns still to be sent from a place on.</summary>
    public static IEnumerable<Range> Prosigns(string text, int from)
    {
        for (var at = from; at < text.Length;)
        {
            var token = At(text, at, false);
            var length = token?.Length ?? 1;
            if (token?.Prosign == true) yield return at..(at + length);
            at += length;
        }
    }

    [GeneratedRegex("^<[a-z]{1,4}>", RegexOptions.IgnoreCase)]
    private static partial Regex Joined();

    [GeneratedRegex("^<[a-z]{0,4}$", RegexOptions.IgnoreCase)]
    private static partial Regex Joining();
}

/// <summary>
/// Sends text character by character while it is still being typed. `sound` sounds a signal after so many seconds, with
/// dits of a length, and returns a way to cut it short.
/// </summary>
public sealed class Sender(IClock clock, Func<KeyingSettings> settings, Func<string, double, double, Action> sound)
{
    private const double Lead = 0.03;

    /// <summary>How long before a character is due to take it from the text. Longer than the lead, or gaps would stretch.</summary>
    private const double Ahead = 0.09;

    /// <summary>How long to wait for the rest of a word that may be a prosign.</summary>
    private const double Hold = 1;
    private const int Most = 5000;

    private readonly List<Range> sent = [];
    private bool settled = true, running;
    private double endedAt = double.NegativeInfinity;
    private int gap = 3;
    private Action cut = () => { }, cancel = () => { }, cancelHold = () => { };

    public string Text { get; private set; } = "";

    /// <summary>The part of the text being sent. All before it has been sent, and all after it waits.</summary>
    public int Start { get; private set; }
    public int End { get; private set; }
    public string Signal { get; private set; } = "";
    public bool Paused { get; private set; }
    public IReadOnlyList<Range> Prosigns => [.. sent, .. Token.Prosigns(Text, End)];

    public event Action? Changed;

    /// <summary>Returns false if it changes what has been sent.</summary>
    public bool Type(string value)
    {
        if (value.Length > Most || value.Length < End || !value.AsSpan(0, End).SequenceEqual(Text.AsSpan(0, End))) return false;
        if (value == Text) return true;
        Text = value;
        settled = false;
        Poke();
        cancelHold();
        cancelHold = clock.After(Hold, () =>
        {
            settled = true;
            Poke();
        });
        Changed?.Invoke();
        return true;
    }

    /// <summary>Adds a word at the end.</summary>
    public void Add(string word) => Type($"{Text}{(Text.Length == 0 || char.IsWhiteSpace(Text[^1]) ? "" : " ")}{word} ");

    public void Restart(string? value = null)
    {
        Halt();
        (Text, Start, End, settled, Paused) = (value ?? Text, 0, 0, true, false);
        sent.Clear();
        Poke();
        Changed?.Invoke();
    }

    public void Pause(bool on)
    {
        Paused = on;
        Poke();
        Changed?.Invoke();
    }

    /// <summary>Stops at once.</summary>
    public void Halt()
    {
        cancel();
        cancelHold();
        cut();
        (running, endedAt, gap, Signal) = (false, double.NegativeInfinity, 3, "");
    }

    private void Poke()
    {
        if (!running && !Paused) Next();
    }

    /// <summary>Takes the next token, after which it can no longer be changed.</summary>
    private Token? Take()
    {
        if (Token.At(Text, End, settled) is not { } token) return null;
        Start = End;
        End += token.Length;
        if (token.Prosign) sent.Add(Start..End);
        return token;
    }

    private void Next()
    {
        var dit = settings().DitLength;
        var token = Paused ? null : Take();
        while (token != null && string.IsNullOrEmpty(token.Code))
        {
            if (token.Code == "") gap = 7;
            token = Take();
        }
        if (token?.Code is not { } code)
        {
            (running, Start, Signal) = (false, End, "");
            Changed?.Invoke();
            return;
        }
        running = true;
        var now = clock.Now;
        var from = Math.Max(now + Lead, endedAt + gap * dit);
        cut = sound(code, dit, from - now);
        endedAt = from + (code.Sum(x => x == '-' ? 4 : 2) - 1) * dit;
        (gap, Signal) = (3, code);
        cancel = clock.After(endedAt + 3 * dit - now - Ahead, Next);
        Changed?.Invoke();
    }
}

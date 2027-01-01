namespace Fieldcopy.Core;

public enum CopyKind { Words, Callsigns }

/// <summary>Words and callsigns to copy, and what copying them is worth. The same as src/lib/words.ts and points.ts.</summary>
public static class Copying
{
    public const int Round = 10, SpeedRound = 20, Slowest = 5, Fastest = 40;

    private static readonly string[] Source = Lists.Read("words");
    private static readonly IReadOnlyList<string> Words = [.. Lists.Words(Source[0].ToUpperInvariant()).Distinct()];

    /// <summary>Common national ones. A callsign is a prefix, a digit, then up to three letters.</summary>
    private static readonly IReadOnlyList<string> Prefixes = Lists.Words(Source[1]);

    private static bool Usable(string word, IReadOnlyList<char> chars) => word.All(chars.Contains);

    private static List<char> Letters(IEnumerable<char> chars) => [.. chars.Where(char.IsAsciiLetter)];

    private static List<char> Digits(IEnumerable<char> chars) => [.. chars.Where(char.IsAsciiDigit)];

    /// <summary>How many characters the words or callsigns of a round are made from.</summary>
    public static int CharactersIn(Progress progress, CopyKind kind)
    {
        var chars = progress.Known();
        var letters = Letters(chars).Count;
        if (kind == CopyKind.Callsigns) return letters + Digits(chars).Count;
        return letters > 1 ? letters : chars.Count;
    }

    public static bool CanCopyCallsigns(Progress progress)
    {
        var chars = progress.Known();
        return Digits(chars).Count > 0 && Prefixes.Any(x => Usable(x, chars));
    }

    private static string Group(IReadOnlyList<char> chars, int length, Random random) =>
        string.Concat(Enumerable.Range(0, length).Select(_ => random.Pick(chars)));

    /// <summary>Letters to make up groups from while there are too few real words.</summary>
    private static IReadOnlyList<char> ForGroups(IReadOnlyList<char> chars) => Letters(chars) is { Count: > 1 } letters ? letters : chars;

    /// <summary>A round of different words, shortest first, using only characters met so far.</summary>
    public static IReadOnlyList<string> Build(Progress progress, CopyKind kind, Random random)
    {
        var chars = progress.Known();
        var round = new List<string>();
        void Add(string word)
        {
            if (!round.Contains(word)) round.Add(word);
        }
        if (kind == CopyKind.Callsigns)
        {
            var prefixes = Prefixes.Where(x => Usable(x, chars)).ToList();
            var (digits, own) = (Digits(chars), Letters(chars));
            string Callsign() => random.Pick(prefixes) + random.Pick(digits) + Group(own, 2 + random.Next(2), random);
            // Few characters make few callsigns, so some may repeat.
            for (var i = 0; i < Round * 20 && round.Count < Round; i++) Add(Callsign());
            while (round.Count < Round) round.Add(Callsign());
        }
        else
        {
            round.AddRange(random.Shuffled(Words.Where(x => Usable(x, chars))).Take(Round));
            var letters = ForGroups(chars);
            while (round.Count < Round) Add(Group(letters, 2 + random.Next(3), random));
        }
        return [.. round.OrderBy(x => x.Length)];
    }

    /// <summary>Marks which characters of a target were copied, allowing for missed or extra ones (longest common subsequence).</summary>
    public static bool[] Compare(string target, string typed)
    {
        var best = new int[target.Length + 1, typed.Length + 1];
        for (var i = target.Length - 1; i >= 0; i--)
            for (var j = typed.Length - 1; j >= 0; j--)
                best[i, j] = target[i] == typed[j] ? best[i + 1, j + 1] + 1 : Math.Max(best[i + 1, j], best[i, j + 1]);
        var copied = new bool[target.Length];
        for (int i = 0, j = 0; i < target.Length && j < typed.Length;)
        {
            if (target[i] == typed[j])
            {
                copied[i++] = true;
                j++;
            }
            else if (best[i + 1, j] >= best[i, j + 1]) i++;
            else j++;
        }
        return copied;
    }

    /// <summary>What one character is worth: more when it is picked from more characters, and more at higher speeds.</summary>
    public static double Worth(int characters, double wpm) => Math.Log2(Math.Max(2, characters)) * wpm / 10;

    /// <summary>Characters copied, less any extra ones typed, so guessing does not pay.</summary>
    public static int Copied(string target, string typed) =>
        Math.Max(0, Compare(target, typed).Count(x => x) - Math.Max(0, typed.Length - target.Length));

    /// <summary>The harder of two speeds. A lower one can win if the words were made from more characters.</summary>
    public static BestSpeed Better(BestSpeed a, BestSpeed b)
    {
        if (a.Wpm == 0 || b.Wpm == 0) return a.Wpm != 0 ? a : b;
        var known = a.Characters != 0 && b.Characters != 0;
        var x = known ? Worth(a.Characters, a.Wpm) : a.Wpm;
        var y = known ? Worth(b.Characters, b.Wpm) : b.Wpm;
        // On a tie, keep the one that says how it was measured.
        return y > x || (y == x && a.Characters == 0) ? b : a;
    }

    /// <summary>Short words of similar length, so speed is what makes them harder.</summary>
    public static IReadOnlyList<string> BuildSpeed(Progress progress, Random random)
    {
        var chars = progress.Known();
        var words = random.Shuffled(Words.Where(x => x.Length is >= 3 and <= 5 && Usable(x, chars))).Take(SpeedRound).ToList();
        var letters = ForGroups(chars);
        while (words.Count < SpeedRound) words.Add(Group(letters, 2 + random.Next(3), random));
        return words;
    }

    /// <summary>A little below the best so far, or the speed already in use.</summary>
    public static int StartSpeed(int best, int current) => Math.Max(Slowest, best != 0 ? best - 3 : current);

    /// <summary>Climbs quickly until the first miss, then one up for a hit and two down for a miss.</summary>
    public static int NextSpeed(int speed, IReadOnlyList<bool> answers) =>
        Math.Clamp(speed + (answers.Count == 0 || !answers[^1] ? -2 : answers.All(x => x) ? 2 : 1), Slowest, Fastest);

    /// <summary>The average over the second half, once the speed has settled.</summary>
    public static int SpeedReached(IReadOnlyList<int> speeds) => (int)Math.Floor(speeds.TakeLast(SpeedRound / 2).Average() + 0.5);
}

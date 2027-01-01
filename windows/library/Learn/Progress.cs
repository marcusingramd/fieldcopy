using System.Text.Json.Serialization;

namespace Fieldcopy.Core;

// The names and shapes here are those of the website's backups, so that each can read the other's.

public sealed record Stats
{
    public int Seen { get; init; }
    public int Correct { get; init; }

    /// <summary>Latest answers, oldest first: 1 correct, 0 wrong.</summary>
    public string Recent { get; init; } = "";
}

/// <summary>What the user knew before starting. Skipped: every letter and number in the exercises, with levels opening in order.</summary>
public enum Experience { New, Alphabet, Skipped }

public enum Order { Simple, Koch }

/// <summary>The best score of each level, 0 to 1.</summary>
public sealed record Scores
{
    public IReadOnlyDictionary<int, double> Simple { get; init; } = new Dictionary<int, double>();
    public IReadOnlyDictionary<int, double> Koch { get; init; } = new Dictionary<int, double>();
    public IReadOnlyDictionary<int, double> Codes { get; init; } = new Dictionary<int, double>();

    public IReadOnlyDictionary<int, double> Of(Order order) => order == Order.Simple ? Simple : Koch;
}

/// <summary>The best points in each activity.</summary>
public sealed record Points
{
    public int Falling { get; init; }
    public int Words { get; init; }
    public int Callsigns { get; init; }
    public int KeyedCharacters { get; init; }
    public int KeyedWords { get; init; }
    public int Contact { get; init; }
    public int Contest { get; init; }
    public int Pileup { get; init; }

    /// <summary>Points are whole numbers.</summary>
    public static int Best(int before, double points) => Math.Max(before, (int)Math.Floor(points + 0.5));
}

/// <summary>How many characters the words were made from is zero if it was not saved.</summary>
public sealed record BestSpeed(int Wpm = 0, int Characters = 0)
{
    public override string ToString() => Characters == 0 ? $"{Wpm} WPM" : $"{Wpm} WPM, {Characters} characters";
}

public sealed record Progress
{
    public const double Pass = 0.9;
    private const int Recent = 10, MinAttempts = 8;

    /// <summary>Null until they have been asked.</summary>
    public Experience? Experience { get; init; }
    public Order Mode { get; init; }
    public IReadOnlyDictionary<string, Stats> Chars { get; init; } = new Dictionary<string, Stats>();

    /// <summary>Prosigns, Q-codes and abbreviations.</summary>
    public IReadOnlyDictionary<string, Stats> Codes { get; init; } = new Dictionary<string, Stats>();
    public Scores Scores { get; init; } = new();
    public Points Points { get; init; } = new();
    public BestSpeed Speed { get; init; } = new();

    public static IReadOnlyList<string> Levels(Order order) => order == Order.Simple
        ? ["ET", "AIMN", "SURW", "DKGO", "HVFL", "PJBX", "CYZQ", "123", "456", "7890", ".,?", "/="]
        : ["KM", "URE", "SNA", "PTL", "WI.", "JZ=", "FOY", ",VG", "5/Q", "92H", "38B", "?47", "C1D", "60X"];

    public static string Name(Order order) => order == Order.Simple ? "Simple to complex" : "Koch";

    public bool IsMastered(char c)
    {
        var recent = Chars.GetValueOrDefault($"{c}")?.Recent ?? "";
        return recent.Length >= MinAttempts && recent.Count(x => x == '1') >= Pass * recent.Length;
    }

    [JsonIgnore]
    public int Mastered => Morse.All.Count(IsMastered);

    /// <summary>Learned once the last three answers were right.</summary>
    public bool IsLearned(Code code) => Codes.GetValueOrDefault(code.Id)?.Recent.EndsWith("111", StringComparison.Ordinal) == true;

    /// <summary>A level is done once passed, or once its characters are mastered through the other order.</summary>
    public bool IsDone(Order order, int level) =>
        Scores.Of(order).GetValueOrDefault(level) >= Pass || Levels(order)[level].All(IsMastered);

    public bool IsUnlocked(Order order, int level) =>
        Experience == Core.Experience.Alphabet || level == 0 || IsDone(order, level) || IsDone(order, level - 1);

    public bool IsCodeLevelDone(int level) => Scores.Codes.GetValueOrDefault(level) >= Pass || CodeLevel.All[level].Items.All(IsLearned);

    /// <summary>Each group can be started at any time.</summary>
    public bool IsCodeLevelUnlocked(int level) => Experience == Core.Experience.Alphabet || CodeLevel.All[level].Number == 1
        || IsCodeLevelDone(level) || IsCodeLevelDone(level - 1);

    /// <summary>Every letter and number and whatever else was met, or for beginners only the characters met so far and the first level's.</summary>
    public IReadOnlyList<char> Known()
    {
        var met = Morse.All.Where(x => Chars.ContainsKey($"{x}")).ToList();
        if (Experience != Core.Experience.New) return [.. Morse.All.Where(x => char.IsAsciiLetterOrDigit(x) || met.Contains(x))];
        var first = Levels(Mode)[0];
        return met.Count >= first.Length ? met : [.. met.Concat(first).Distinct()];
    }

    private static Stats With(Stats? x, bool right, bool silent)
    {
        x ??= new();
        if (silent) return x;
        var recent = x.Recent + (right ? '1' : '0');
        return new Stats { Seen = x.Seen + 1, Correct = x.Correct + (right ? 1 : 0), Recent = recent[Math.Max(0, recent.Length - Recent)..] };
    }

    private static Dictionary<K, V> Set<K, V>(IReadOnlyDictionary<K, V> all, K key, V value) where K : notnull => new(all) { [key] = value };

    /// <summary>Silent answers only mark a character as met, because mastery means knowing it by ear.</summary>
    public Progress Answered(char c, bool right, bool silent) =>
        this with { Chars = Set(Chars, $"{c}", With(Chars.GetValueOrDefault($"{c}"), right, silent)) };

    public Progress Answered(Code code, bool right, bool silent) =>
        this with { Codes = Set(Codes, code.Id, With(Codes.GetValueOrDefault(code.Id), right, silent)) };

    /// <summary>After a word was typed.</summary>
    public Progress Answered(string word, string typed, bool silent)
    {
        var copied = Copying.Compare(word, typed);
        return word.Select((c, i) => (c, i)).Aggregate(this, (now, x) => now.Answered(x.c, copied[x.i], silent));
    }

    /// <summary>Keeps the score of a level if it is the best so far.</summary>
    public Progress Scored(Track track, int level, double score)
    {
        IReadOnlyDictionary<int, double> Best(IReadOnlyDictionary<int, double> x) => Set(x, level, Math.Max(score, x.GetValueOrDefault(level)));
        return this with
        {
            Scores = track switch
            {
                Track.Simple => Scores with { Simple = Best(Scores.Simple) },
                Track.Koch => Scores with { Koch = Best(Scores.Koch) },
                _ => Scores with { Codes = Best(Scores.Codes) },
            },
        };
    }

    /// <summary>Puts right what a damaged or edited file may have.</summary>
    public Progress Cleaned()
    {
        static IReadOnlyDictionary<string, Stats> Clean(IReadOnlyDictionary<string, Stats>? all, Func<string, bool> valid) =>
            (all ?? new Dictionary<string, Stats>()).Where(x => x.Value != null && valid(x.Key)).ToDictionary(x => x.Key, x =>
            {
                var seen = Math.Max(0, x.Value.Seen);
                var recent = string.Concat((x.Value.Recent ?? "").Where(c => c is '0' or '1'));
                return new Stats { Seen = seen, Correct = Math.Clamp(x.Value.Correct, 0, seen), Recent = recent[Math.Max(0, recent.Length - Recent)..] };
            });
        static IReadOnlyDictionary<int, double> Levels(IReadOnlyDictionary<int, double>? all) =>
            (all ?? new Dictionary<int, double>()).Where(x => x.Key is >= 0 and < 100).ToDictionary(x => x.Key, x => Math.Clamp(x.Value, 0, 1));
        static int Most(int x) => Math.Clamp(x, 0, 1_000_000);
        var ids = CodeGroup.Codes.Select(x => x.Id).ToHashSet();
        var (scores, p, speed) = (Scores ?? new(), Points ?? new(), Speed ?? new());
        return this with
        {
            Chars = Clean(Chars, x => x.Length == 1 && Morse.All.Contains(x[0])),
            Codes = Clean(Codes, ids.Contains),
            Scores = new Scores { Simple = Levels(scores.Simple), Koch = Levels(scores.Koch), Codes = Levels(scores.Codes) },
            Points = new Points
            {
                Falling = Most(p.Falling), Words = Most(p.Words), Callsigns = Most(p.Callsigns), KeyedCharacters = Most(p.KeyedCharacters),
                KeyedWords = Most(p.KeyedWords), Contact = Most(p.Contact), Contest = Most(p.Contest), Pileup = Most(p.Pileup),
            },
            Speed = new BestSpeed(Math.Clamp(speed.Wpm, 0, Copying.Fastest), Math.Clamp(speed.Characters, 0, 99)),
        };
    }
}

/// <summary>What the user has learned, kept on this computer.</summary>
public sealed class Study
{
    private readonly string path;

    public Study(string folder)
    {
        path = Path.Combine(folder, "progress.json");
        Current = (File.Exists(path) ? Json.Try<Progress>(File.ReadAllText(path)) : null)?.Cleaned() ?? new();
    }

    public Progress Current { get; private set; }

    public event Action? Changed;

    /// <summary>Only to be called on one thread.</summary>
    public void Change(Func<Progress, Progress> patch)
    {
        Current = patch(Current);
        try
        {
            Files.Replace(path, Json.Write(Current));
        }
        catch (IOException)
        {
            // It lasts until the app closes.
        }
        Changed?.Invoke();
    }
}

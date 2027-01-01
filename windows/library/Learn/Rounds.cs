namespace Fieldcopy.Core;

/// <summary>A word that is typed after it was heard.</summary>
public abstract class Typing(int most)
{
    public string Typed { get; private set; } = "";
    public bool Submitted { get; protected set; }
    public abstract string? Word { get; }
    public bool Correct => Submitted && Typed == Word;
    public bool Wrong => Submitted && !Correct;

    public void Add(char c)
    {
        if (!Submitted && Typed.Length < most) Typed += c;
    }

    public void Remove()
    {
        if (!Submitted && Typed.Length > 0) Typed = Typed[..^1];
    }

    /// <summary>Returns what to change in the progress, or null if there is nothing to hand in.</summary>
    public abstract Func<Progress, Progress>? Submit(bool silent);

    public virtual void Advance()
    {
        Typed = "";
        Submitted = false;
    }
}

/// <summary>Word copy: ten words or callsigns. Each missed one comes back once, without points.</summary>
public sealed class CopyRound : Typing
{
    public sealed record Result(string Word, bool Correct, double Points, bool Read);

    private readonly List<(string Word, bool Scored)> prompts;
    private readonly List<Result> results = [];
    private bool replayed;

    /// <summary>Whether the current word was shown, as it is in silent mode.</summary>
    private bool read;

    public CopyRound(CopyKind kind, Progress progress, int wpm, Random? random = null) : base(12)
    {
        (Kind, Wpm, Characters) = (kind, wpm, Copying.CharactersIn(progress, kind));
        prompts = [.. Copying.Build(progress, kind, random ?? Random.Shared).Select(x => (x, true))];
    }

    public CopyKind Kind { get; }
    public int Wpm { get; }
    public int Characters { get; }
    public int Index { get; private set; }
    public IReadOnlyList<Result> Results => results;
    public override string? Word => Index < prompts.Count ? prompts[Index].Word : null;
    public int Right => results.Count(x => x.Correct);
    public double Points => results.Sum(x => x.Points);

    /// <summary>Points are halved for a word that was heard again before it was typed.</summary>
    public void HearAgain() => replayed |= !Submitted;

    public void Shown() => read = true;

    public override Func<Progress, Progress>? Submit(bool silent)
    {
        if (Word is not { } word || Submitted || Typed.Length == 0) return null;
        var (given, scored) = (Typed, prompts[Index].Scored);
        Submitted = true;
        if (Wrong && scored) prompts.Insert(Math.Min(Index + 4, prompts.Count), (word, false));
        if (scored)
        {
            var shown = read || silent;
            var earned = shown ? 0 : Copying.Copied(word, given) * Copying.Worth(Characters, Wpm);
            results.Add(new Result(word, Correct, replayed ? earned / 2 : earned, shown));
        }
        return x => x.Answered(word, given, silent);
    }

    public override void Advance()
    {
        base.Advance();
        (replayed, read) = (false, false);
        Index++;
    }
}

/// <summary>Speed: words get faster as they are copied and slower when missed, which settles at the user's copying speed.</summary>
public sealed class SpeedRound : Typing
{
    private readonly IReadOnlyList<string> words;
    private readonly List<int> speeds;
    private readonly List<bool> answers = [];

    public SpeedRound(Progress progress, int first, Random? random = null) : base(8)
    {
        words = Copying.BuildSpeed(progress, random ?? Random.Shared);
        Characters = Copying.CharactersIn(progress, CopyKind.Words);
        speeds = [first];
    }

    public int Characters { get; }
    public IReadOnlyList<bool> Answers => answers;
    public int Index => speeds.Count - 1;
    public override string? Word => Index < words.Count ? words[Index] : null;
    public int Speed => speeds[^1];
    public int Reached => Copying.SpeedReached([.. speeds.SkipLast(1)]);

    /// <summary>An empty answer counts as a miss, so a word that went by too fast can be skipped.</summary>
    public override Func<Progress, Progress>? Submit(bool silent)
    {
        if (Word is not { } word || Submitted) return null;
        var given = Typed;
        Submitted = true;
        answers.Add(Correct);
        return x => x.Answered(word, given, silent);
    }

    public override void Advance()
    {
        base.Advance();
        speeds.Add(Copying.NextSpeed(Speed, answers));
    }
}

public enum Fall { Falling, Caught, Landed }

/// <summary>A signal that falls. `X` and `Y` are 0 to 1, and `Time` is how many seconds it takes to land.</summary>
public sealed record Falling(int Id, char Char, double X, double Y, double Time)
{
    public Fall State { get; init; }

    /// <summary>Seconds since it was caught or landed.</summary>
    public double Age { get; init; }

    /// <summary>Whether it was shown, as it is in silent mode.</summary>
    public bool Read { get; init; }

    public double Linger => State == Fall.Caught ? 0.35 : 1.4;
}

/// <summary>Falling signals. `Tick` moves it on, and `hear` plays a character.</summary>
public sealed class FallingGame
{
    private readonly Study study;
    private readonly Func<SoundSettings> sound;
    private readonly Action<Falling> hear;
    private readonly Random random;
    private double hurtFor, next = 0.4;
    private char upcoming;
    private int ids;
    private List<Falling> signals = [];
    private readonly List<char> missed = [];

    public FallingGame(Study study, Func<SoundSettings> sound, Action<Falling> hear, Random? random = null)
    {
        (this.study, this.sound, this.hear, this.random) = (study, sound, hear, random ?? Random.Shared);
        Pool = study.Current.Known();
        upcoming = Lesson.PickReview(study.Current, Pool, this.random);
    }

    /// <summary>Fixed for the round, so that keys do not move.</summary>
    public IReadOnlyList<char> Pool { get; }
    public IReadOnlyList<Falling> Signals => signals;
    public int Caught { get; private set; }
    public double Points { get; private set; }
    public int Lives { get; private set; } = 5;

    /// <summary>Whether a life was lost just now.</summary>
    public bool Hurt => hurtFor > 0;
    public IReadOnlyList<char> Missed => missed;
    public bool Over => Lives <= 0;

    private void Spawn()
    {
        var now = sound();
        var pace = Math.Pow(0.975, Caught);
        var length = now.Silent ? 0 : now.Duration($"{upcoming}");
        // Always well to one side of the previous one.
        var x = ((signals.Count > 0 ? signals[^1].X : 0.5) + 0.3 + random.NextDouble() * 0.4) % 1;
        var signal = new Falling(ids++, upcoming, x, 0, Math.Max(4, 9 * pace) + length) { Read = now.Silent };
        signals.Add(signal);
        // Leaves time to hear one signal before the next begins.
        next = Math.Max(1.5, Math.Max(3.6 * pace, length + 0.6));
        upcoming = Lesson.PickReview(study.Current, Pool, random);
        hear(signal);
    }

    private void LoseLife()
    {
        Lives--;
        hurtFor = 0.6;
    }

    public void Tick(double seconds)
    {
        if (Over) return;
        var silent = sound().Silent;
        var moved = new List<Falling>();
        foreach (var x in signals)
        {
            if (x.State != Fall.Falling)
            {
                if (x.Age + seconds < x.Linger) moved.Add(x with { Age = x.Age + seconds });
                continue;
            }
            var y = x.Y + seconds / x.Time;
            if (y < 1)
            {
                moved.Add(x with { Y = y, Read = x.Read || silent });
                continue;
            }
            if (!missed.Contains(x.Char)) missed.Add(x.Char);
            if (!Over)
            {
                study.Change(p => p.Answered(x.Char, false, silent));
                LoseLife();
            }
            moved.Add(x with { Y = 1, State = Fall.Landed });
        }
        signals = moved;
        if (Over) return;
        next -= seconds;
        hurtFor -= seconds;
        if (signals.All(x => x.State != Fall.Falling)) next = Math.Min(next, 0.5);
        if (next <= 0) Spawn();
    }

    /// <summary>The falling signal nearest the ground, or the nearest of one character.</summary>
    public Falling? Lowest(char? c = null) =>
        signals.Where(x => x.State == Fall.Falling && (c == null || x.Char == c)).MaxBy(x => x.Y);

    /// <summary>Returns the signal that was caught. A wrong key costs a life.</summary>
    public Falling? Respond(char c)
    {
        if (Over) return null;
        if (Lowest(c) is not { } hit)
        {
            if (Lowest() != null) LoseLife();
            return null;
        }
        var now = sound();
        signals = [.. signals.Select(x => x.Id == hit.Id ? x with { State = Fall.Caught } : x)];
        Caught++;
        if (!hit.Read && !now.Silent) Points += Copying.Worth(Pool.Count, now.EffectiveWpm);
        study.Change(p => p.Answered(c, true, now.Silent));
        return hit;
    }
}

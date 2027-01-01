namespace Fieldcopy.Core;

/// <summary>What a level belongs to.</summary>
public enum Track { Simple, Koch, Codes }

/// <summary>What is taught or asked. For a character the answer is the character itself.</summary>
public sealed record Step(string Id, string Answer, bool Teach = false, IReadOnlyList<string>? Choices = null);

/// <summary>One go at a level. A missed prompt comes back shortly, and it ends once enough answers were right.</summary>
public sealed class Lesson
{
    private const int CharPrompts = 20, CodePrompts = 16, MostChoices = 4;

    private readonly Random random;
    private readonly List<Step> steps;
    private readonly List<(string Id, bool Right)> results = [];

    public Lesson(Track track, int level, Progress progress, Random? random = null)
    {
        (Track, Level, this.random) = (track, level, random ?? Random.Shared);
        if (Order is not { } order)
        {
            (Total, Pool, steps) = (CodePrompts, [], CodeRound(progress));
            return;
        }
        (Total, Pool) = (CharPrompts, [.. Levels.Take(level + 1).SelectMany(x => x)]);
        var teach = progress.IsDone(order, level) ? [] : Levels[level].Where(x => !progress.IsMastered(x));
        steps = [.. teach.Select(x => new Step($"{x}", $"{x}", true)), .. Prompts(progress).Select(x => new Step($"{x}", $"{x}"))];
    }

    public Track Track { get; }
    public int Level { get; }
    public int Total { get; }

    /// <summary>What can be typed. Codes have choices instead.</summary>
    public IReadOnlyList<char> Pool { get; }

    private Order? Order => Track == Track.Codes ? null : Track == Track.Koch ? Core.Order.Koch : Core.Order.Simple;
    private IReadOnlyList<string> Levels => Progress.Levels(Order!.Value);

    public int Index { get; private set; }
    public string? Answer { get; private set; }

    /// <summary>Right answers so far.</summary>
    public int Position { get; private set; }

    public Step? Step => Index < steps.Count ? steps[Index] : null;
    public bool Correct => Answer != null && Answer == Step?.Answer;
    public bool Wrong => Answer != null && !Correct;
    public double Score => results.Count == 0 ? 0 : (double)results.Count(x => x.Right) / results.Count;
    public bool Passed => Score >= Progress.Pass;
    public IReadOnlyList<string> Missed => [.. results.Where(x => !x.Right).Select(x => x.Id).Distinct()];
    public bool HasNext => Passed && Level + 1 < (Order == null ? CodeLevel.All.Count : Levels.Count);
    public string Name => Order == null ? $"{CodeLevel.All[Level].Group.Name} level {CodeLevel.All[Level].Number}" : $"Level {Level + 1}";

    /// <summary>Picks a character at random, weakest most often.</summary>
    public static char PickReview(Progress progress, IReadOnlyList<char> from, Random random) => random.Weighted(from, c =>
        progress.Chars.GetValueOrDefault($"{c}") is { Seen: > 0 } x ? 1.2 - (double)x.Correct / x.Seen : 1);

    /// <summary>Over half the prompts are new characters; the rest review earlier ones, weakest most often.</summary>
    private List<char> Prompts(Progress progress)
    {
        var fresh = Levels[Level];
        var review = Levels.Take(Level).SelectMany(x => x).ToList();
        var freshCount = review.Count == 0 ? CharPrompts : (int)(CharPrompts * 0.6);
        var left = new Dictionary<char, int>();
        for (var i = 0; i < CharPrompts; i++)
        {
            var c = i < freshCount ? fresh[i % fresh.Length] : PickReview(progress, review, random);
            left[c] = left.GetValueOrDefault(c) + 1;
        }
        var prompts = new List<char>();
        while (prompts.Count < CharPrompts)
        {
            var options = left.Keys.Where(x => left[x] > 0).ToList();
            // Never three of the same in a row while there is an alternative.
            if (prompts.Count > 1 && prompts[^1] == prompts[^2] && options.Count > 1) options.Remove(prompts[^1]);
            var next = random.Weighted(options, x => left[x]);
            left[next]--;
            prompts.Add(next);
        }
        return prompts;
    }

    /// <summary>A prompt with the right meaning and others from the same group.</summary>
    private Step Ask(CodeGroup group, Code code)
    {
        var others = group.Items.Select(x => x.Meaning).Distinct().Where(x => x != code.Meaning);
        return new Step(code.Id, code.Meaning, false, random.Shuffled(random.Shuffled(others).Take(MostChoices - 1).Append(code.Meaning)));
    }

    /// <summary>Introduces the level's codes, then mixes them with ones from earlier levels, those not yet learned first.</summary>
    private List<Step> CodeRound(Progress progress)
    {
        var (group, number, items) = CodeLevel.All[Level];
        var teach = progress.IsCodeLevelDone(Level) ? [] : items.Where(x => !progress.IsLearned(x));
        var earlier = CodeLevel.All.Take((Level - number + 1)..Level).SelectMany(x => x.Items);
        var review = new Queue<Code>(random.Shuffled(earlier).OrderBy(progress.IsLearned));
        var prompts = new List<Code>();
        while (prompts.Count < CodePrompts)
        {
            // Each pass covers the level and one earlier code, without the same code twice in a row.
            var pass = random.Shuffled(review.TryDequeue(out var old) ? items.Append(old) : items);
            if (prompts.Count > 0 && pass[0] == prompts[^1]) pass = [.. pass.Skip(1), pass[0]];
            prompts.AddRange(pass);
        }
        return [.. teach.Select(x => new Step(x.Id, x.Meaning, true)), .. prompts.Take(CodePrompts).Select(x => Ask(group, x))];
    }

    /// <summary>Returns what to change in the progress, or null if this isn't the time for an answer.</summary>
    public Func<Progress, Progress>? Respond(string given, bool silent)
    {
        if (Step is not { Teach: false } now || Answer != null) return null;
        var right = given == now.Answer;
        Answer = given;
        results.Add((now.Id, right));
        var code = new Code(now.Id, now.Answer);
        if (right) Position++;
        // The missed one returns shortly.
        else if (Order == null) steps.Insert(Math.Min(Index + 3, steps.Count), Ask(CodeLevel.All[Level].Group, code));
        else steps.Insert(Math.Min(Index + 4, steps.Count), now);
        return x => Order == null ? x.Answered(code, right, silent) : x.Answered(now.Id[0], right, silent);
    }

    public void Advance()
    {
        Answer = null;
        Index++;
    }
}

namespace Fieldcopy.Core;

public enum KeyType { Straight, Paddles }

/// <summary>A key of the keyboard. Adapters for real keys and paddles act as one. `Code` is a virtual key of Windows.</summary>
public sealed record KeyBinding(int Code, string Label);

/// <summary>What is pressed: a straight key, or one side of paddles.</summary>
public enum Lever { Straight, Dit, Dah }

public sealed record KeyingSettings
{
    public KeyType Type { get; init; }
    public KeyBinding Straight { get; init; } = new(32, "Space");
    public KeyBinding Dit { get; init; } = new(219, "[");
    public KeyBinding Dah { get; init; } = new(221, "]");
    public int Wpm { get; init; } = 12;

    /// <summary>In dits. The textbook length is 3.</summary>
    public double DahLength { get; init; } = 2.5;

    /// <summary>In seconds.</summary>
    [System.Text.Json.Serialization.JsonIgnore]
    public double DitLength => 1.2 / Wpm;

    public KeyBinding Binding(Lever lever) => lever switch { Lever.Straight => Straight, Lever.Dit => Dit, _ => Dah };

    /// <summary>Choosing the other paddle's key swaps the two.</summary>
    public KeyingSettings Bind(Lever lever, KeyBinding to) => lever switch
    {
        Lever.Straight => this with { Straight = to },
        Lever.Dit => this with { Dit = to, Dah = to.Code == Dah.Code ? Dit : Dah },
        _ => this with { Dah = to, Dit = to.Code == Dit.Code ? Dah : Dit },
    };

    [System.Text.Json.Serialization.JsonIgnore]
    public IReadOnlyList<Lever> Levers => Type == KeyType.Straight ? [Lever.Straight] : [Lever.Dit, Lever.Dah];
}

/// <summary>What is measured, its standard length in dits, and how often it is in PARIS, the word that defines WPM.</summary>
public sealed record Length(string Label, int Dits, int Count, double Rest = double.PositiveInfinity)
{
    public static readonly Length Dit = new("Dit", 1, 10), Dah = new("Dah", 3, 4), Element = new("Gap in letter", 1, 9),
        Letter = new("Letter gap", 3, 4, 5), Word = new("Word gap", 7, 1, 3);

    public static readonly IReadOnlyList<Length> All = [Dit, Dah, Element, Letter, Word];

    /// <summary>Anything many times too long is a rest, not timing.</summary>
    public bool IsRest(double seconds, double dit) => seconds > Dits * dit * Rest;
}

/// <summary>One tone of a character, in seconds from its start.</summary>
public sealed record Mark(double Start, double Length);

public sealed record Timing
{
    private const int Latest = 12;

    /// <summary>The latest lengths of each kind, in seconds.</summary>
    private Dictionary<Length, List<double>> Recent { get; init; } = [];

    /// <summary>The last character keyed.</summary>
    public string Code { get; init; } = "";
    public IReadOnlyList<Mark> Marks { get; init; } = [];

    public Timing Add(Length kind, double seconds, double dit) => kind.IsRest(seconds, dit) ? this : this with
    {
        Recent = new(Recent) { [kind] = [.. Recent.GetValueOrDefault(kind, []).Append(seconds).TakeLast(Latest)] },
    };

    /// <summary>The usual length, ignoring the odd slip. Null before there is any.</summary>
    public double? Typical(Length kind)
    {
        if (!Recent.TryGetValue(kind, out var all)) return null;
        var sorted = all.Order().ToList();
        return Math.Max(0.02, sorted[sorted.Count / 2] + sorted[(sorted.Count + 1) / 2 - 1]) / 2;
    }

    /// <summary>Speed as keyed, from everything measured so far.</summary>
    public double? Wpm
    {
        get
        {
            var known = Length.All.Select(x => (Kind: x, Seconds: Typical(x))).Where(x => x.Seconds != null).ToList();
            return known.Count == 0 ? null : 1.2 * known.Sum(x => x.Kind.Count * x.Kind.Dits) / known.Sum(x => x.Kind.Count * x.Seconds!.Value);
        }
    }

    /// <summary>How a character would be keyed at the standard timing.</summary>
    public static IReadOnlyList<Mark> Standard(string code, double dit)
    {
        var start = 0.0;
        return [.. code.Select(x =>
        {
            var mark = new Mark(start, (x == '-' ? 3 : 1) * dit);
            start += mark.Length + dit;
            return mark;
        })];
    }
}

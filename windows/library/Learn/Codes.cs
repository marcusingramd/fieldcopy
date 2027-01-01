namespace Fieldcopy.Core;

/// <summary>`Id` is also what is sent, such as `&lt;AR>` or QTH. Angle brackets mean the letters are sent as one signal, with no gaps.</summary>
public sealed record Code(string Id, string Meaning);

public sealed record CodeGroup(string Name, string Text, IReadOnlyList<Code> Items)
{
    private static readonly (string Name, string Text)[] Names =
    [
        ("Prosigns", "Short signals that keep a contact running smoothly. Letters with a line above are sent as one signal."),
        ("Q-codes", "Three-letter codes that stand for common phrases. Add a question mark to turn most of them into a question."),
        ("Abbreviations", "Shortened words and phrases you will hear in most contacts."),
    ];

    public static readonly IReadOnlyList<CodeGroup> All =
    [
        .. Names.Zip(Lists.Read("codes"), (about, list) => new CodeGroup(about.Name, about.Text,
            [.. list.Split('\n').Select(x => x.Split(' ', 2)).Select(x => new Code(x[0], x[1]))])),
    ];

    public static readonly IReadOnlyList<Code> Codes = [.. All.SelectMany(x => x.Items)];

    public static readonly IReadOnlyList<Code> Prosigns = [.. All[0].Items.Where(x => x.Id[0] == '<')];

    private static readonly Dictionary<string, Code> BySignal = Prosigns.ToDictionary(x => Morse.Signals(x.Id)[0]);

    /// <summary>The prosign a signal stands for. The mistake signal is eight dits, but few people count them.</summary>
    public static Code? FindProsign(string code) =>
        BySignal.GetValueOrDefault(code.Length >= 7 && code.All(x => x == '.') ? "........" : code);

    public override string ToString() => Name;
}

/// <summary>Its number is its place in the group.</summary>
public sealed record CodeLevel(CodeGroup Group, int Number, IReadOnlyList<Code> Items)
{
    private const int Size = 4;

    public static readonly IReadOnlyList<CodeLevel> All = [.. CodeGroup.All.SelectMany(group =>
    {
        var size = group.Items.Count;
        var count = (size + Size - 1) / Size;
        // Split evenly, so the last level is not left with a single code.
        int Edge(int i) => (i * size + count - 1) / count;
        return Enumerable.Range(0, count).Select(i => new CodeLevel(group, i + 1, [.. group.Items.Take(Edge(i)..Edge(i + 1))]));
    })];
}

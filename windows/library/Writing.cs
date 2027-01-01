using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

/// <summary>A run of words, and whether they differ from what was decoded.</summary>
public sealed record Marked(string Text, bool Changed);

/// <summary>What a language model is asked about decoded text, and checks of its answer. As in the Android app.</summary>
public static partial class Writing
{
    /// <summary>Small models lose track of longer texts.</summary>
    private const int Most = 3000;

    /// <summary>Short enough that the answer is never cut off.</summary>
    private const int Piece = 360;

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();

    [GeneratedRegex(@"^[^\p{L}\p{N}?/]+|[^\p{L}\p{N}?/]+$")]
    private static partial Regex Edges();

    [GeneratedRegex(@"(?<=\s)(?=\S)")]
    private static partial Regex Starts();

    private static string[] Words(string text) => Spaces().Split(text).Where(x => x.Length > 0).ToArray();

    /// <summary>A word without the punctuation around it, as Morse has no small letters.</summary>
    private static string Plain(string word) => Edges().Replace(word, "").ToUpperInvariant();

    /// <summary>The end of a text, if it is too long for a model.</summary>
    public static string Latest(string text)
    {
        if (text.Length <= Most) return text.Trim();
        var end = text[^Most..];
        return end[(end.IndexOf(' ') + 1)..].Trim();
    }

    /// <summary>Cuts a text at spaces into parts of at most a number of characters.</summary>
    public static IReadOnlyList<string> Pieces(string text, int most = Piece)
    {
        var all = new List<string>();
        foreach (var word in Words(text))
        {
            if (all.Count > 0 && all[^1].Length + 1 + word.Length <= most) all[^1] += $" {word}";
            else all.Add(word);
        }
        return all;
    }

    /// <summary>Marks the words of a corrected text that were not decoded that way.</summary>
    public static IReadOnlyList<Marked> Changes(string decoded, string corrected)
    {
        var before = Words(decoded).Select(Plain).ToArray();
        var after = Words(corrected);
        var now = after.Select(Plain).ToArray();
        // The longest run of words that both have, in the same order.
        var common = new int[before.Length + 1, now.Length + 1];
        for (var a = before.Length - 1; a >= 0; a--)
            for (var b = now.Length - 1; b >= 0; b--)
                common[a, b] = before[a] == now[b] ? common[a + 1, b + 1] + 1 : Math.Max(common[a + 1, b], common[a, b + 1]);
        var kept = now.Select(x => x.Length == 0).ToArray();
        var (i, j) = (0, 0);
        while (i < before.Length && j < now.Length)
        {
            if (before[i] == now[j])
            {
                kept[j] = true;
                (i, j) = (i + 1, j + 1);
            }
            // One word in place of another, rather than of the next that happens to be the same.
            else if (common[i + 1, j + 1] == common[i, j]) (i, j) = (i + 1, j + 1);
            else if (common[i + 1, j] >= common[i, j + 1]) i++;
            else j++;
        }
        return Joined(after.Select((x, at) => new Marked(at < after.Length - 1 ? $"{x} " : x, !kept[at])));
    }

    /// <summary>Marks what a summary gives with digits in it, such as a callsign or a report, that was never decoded.</summary>
    public static IReadOnlyList<Marked> Unheard(string decoded, string summary)
    {
        var heard = Words(decoded).Select(Plain).ToHashSet();
        return Joined(Starts().Split(summary).Select(x => new Marked(x, Plain(x.Trim()) is var name && name.Any(char.IsDigit) && !heard.Contains(name))));
    }

    private static List<Marked> Joined(IEnumerable<Marked> runs)
    {
        var all = new List<Marked>();
        foreach (var x in runs)
        {
            if (all.Count > 0 && all[^1].Changed == x.Changed) all[^1] = x with { Text = all[^1].Text + x.Text };
            else all.Add(x);
        }
        return all;
    }

    /// <summary>The corrected text alone, as some models go on to explain it.</summary>
    public static string Corrected(string answer) => answer.Trim().Split('\n')[0].Trim();

    public static string Correcting(string text) => $"""
        You fix text that a computer decoded from Morse code on amateur radio. Weak signals leave wrong letters, missing letters and spaces in the wrong place.
        Rules:
        - Fix spaces and words with an obvious mistake.
        - Keep abbreviations such as CQ, DE, UR, TNX, FER, ES, WX, QTH and 73 as they are.
        - Never change callsigns or numbers.
        - Never add anything that isn't there. If you are not sure, leave it as it is.
        - Answer with the fixed text only, in capitals.

        Text: CQ CQ D E K1ABC K1ABC K
        Fixed: CQ CQ DE K1ABC K1ABC K

        Text: TNX FE R CALL UR RST 5NN 5NN NAME IS BO B BOB QTH BOSTPN BOSTON
        Fixed: TNX FER CALL UR RST 5NN 5NN NAME IS BOB BOB QTH BOSTON BOSTON

        Text: {text}
        Fixed:
        """;

    public static string Summarizing(string text) => $"""
        Below is a contact on amateur radio, decoded from Morse code. It may have mistakes. "A DE B" means that B is sending to A. After RST comes a signal report, after NAME or OP a name, after QTH a place. 5NN means 599.
        Write a summary in plain English, in at most four short sentences: which stations talk, their names and places, the reports, and what they talk about.
        Only write what the text says. Leave out what it doesn't say, and don't guess.

        Text: {text}

        Summary:
        """;
}

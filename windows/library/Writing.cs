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
        var common = Common(before, now);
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

    /// <summary>Abbreviations that a model may not take for mistakes. Single letters can be what is left of a word.</summary>
    private static readonly HashSet<string> Known = ["SRI", "FM", .. CodeGroup.Codes.Select(x => x.Id).Where(x => x.Length > 1 && x[0] != '<')];

    /// <summary>How many letters have to be changed, added or left out to get from one text to the other.</summary>
    private static int Distance(string from, string to)
    {
        var line = Enumerable.Range(0, to.Length + 1).ToArray();
        for (var i = 1; i <= from.Length; i++)
        {
            var last = line[0]++;
            for (var j = 1; j <= to.Length; j++)
                (last, line[j]) = (line[j], Math.Min(Math.Min(line[j], line[j - 1]) + 1, last + (from[i - 1] == to[j - 1] ? 0 : 1)));
        }
        return line[^1];
    }

    private static bool Allowed(string[] before, string[] after)
    {
        var (from, to) = (string.Concat(before), string.Concat(after));
        // Of callsigns and numbers only the spaces may move.
        if (from.Concat(to).Any(char.IsDigit)) return from == to;
        return Distance(from, to) <= Math.Max(1, from.Length / 5)
            && before.Where(Known.Contains).All(x => after.Count(y => y == x) >= before.Count(y => y == x));
    }

    /// <summary>
    /// What to take from a model's answer: moved spaces and single letters. Where it left out, added or rewrote more,
    /// or changed a number, the text stays as it was decoded.
    /// </summary>
    public static string Corrected(string decoded, string answer)
    {
        var before = Words(decoded);
        // Some go on to explain it.
        var after = Words(answer.Trim().Split('\n')[0].ToUpperInvariant());
        var common = Common(before, after);
        var all = new List<string>();
        var (i, j) = (0, 0);
        while (i < before.Length || j < after.Length)
        {
            var (a, b) = (i, j);
            while ((i < before.Length || j < after.Length) && !(i < before.Length && j < after.Length && before[i] == after[j]))
            {
                // One word in place of another, rather than of the next that happens to be the same.
                if (i < before.Length && j < after.Length && common[i + 1, j + 1] == common[i, j]) (i, j) = (i + 1, j + 1);
                else if (j == after.Length || (i < before.Length && common[i + 1, j] >= common[i, j + 1])) i++;
                else j++;
            }
            all.AddRange(Allowed(before[a..i], after[b..j]) ? after[b..j] : before[a..i]);
            if (i < before.Length)
            {
                all.Add(before[i]);
                (i, j) = (i + 1, j + 1);
            }
        }
        return string.Join(' ', all);
    }

    /// <summary>The most words that both have in the same order, from each place in them on.</summary>
    private static int[,] Common(string[] before, string[] after)
    {
        var common = new int[before.Length + 1, after.Length + 1];
        for (var a = before.Length - 1; a >= 0; a--)
            for (var b = after.Length - 1; b >= 0; b--)
                common[a, b] = before[a] == after[b] ? common[a + 1, b + 1] + 1 : Math.Max(common[a + 1, b], common[a, b + 1]);
        return common;
    }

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

    /// <summary>A conversation as a model reads it: who the stations are, and what each of them sent, written out.</summary>
    public static string Told(Conversation talk)
    {
        var stations = talk.Stations.Where(x => talk.Messages.Any(y => y.Station == x.Id)).Select(x => $"- {x.Label}" + string.Concat(
            x.Name is { } name ? $", operator {Conversation.Title(name)}" : "",
            x.Place is { } place ? $", in {Conversation.Title(place)}" : "",
            x.Report is { } report ? $", is received with a signal report of {report.Replace('N', '9').Replace('T', '0')}" : ""));
        var messages = talk.Messages.Select((x, at) => $"{talk.Stations[x.Station].Label}: {string.Join(' ', talk.Plain[at].Select(y => y.Text))}");
        return $"Stations:\n{string.Join('\n', stations)}\n\nMessages:\n{Latest(string.Join('\n', messages))}";
    }

    public static string Summarizing(string told) => $"""
        Below is a conversation between amateur radio stations, received in Morse code. It may have mistakes.

        {told}

        Write a summary in plain English, in at most four short sentences: who talks with whom, where they are, and what they talk about.
        Only write what is there. Leave out what is missing or unclear, and don't guess. Write plain sentences, without a list or a heading.

        Summary:
        """;
}

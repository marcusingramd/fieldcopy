using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

public static partial class Morse
{
    public const string Letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    public const string Digits = "1234567890";
    public const string Punctuation = ".,?/=";
    public const string All = Letters + Digits + Punctuation;

    private static readonly Dictionary<char, string> Codes = All.Zip(Lists.Words(
        ".- -... -.-. -.. . ..-. --. .... .. .--- -.- .-.. -- -. --- .--. --.- .-. ... - ..- ...- .-- -..- -.-- --.. "
        + ".---- ..--- ...-- ....- ..... -.... --... ---.. ----. ----- .-.-.- --..-- ..--.. -..-. -...-")).ToDictionary(x => x.First, x => x.Second);

    private static readonly Dictionary<string, char> FromCode = Codes.ToDictionary(x => x.Value, x => x.Key);

    /// <summary>Recognized when keyed freely, but not taught.</summary>
    private static readonly Dictionary<string, char> More = new()
    {
        [".----."] = '\'', ["-.-.--"] = '!', ["-.--.-"] = ')', ["---..."] = ':', ["-.-.-."] = ';', ["-....-"] = '-',
        [".-..-."] = '"', [".--.-."] = '@',
    };

    private static readonly Dictionary<char, string> MoreCodes = More.ToDictionary(x => x.Value, x => x.Key);

    public static string CodeOf(char c) => Codes.GetValueOrDefault(c, "");

    public static char? CharOf(string code) => FromCode.TryGetValue(code, out var c) ? c : null;

    /// <summary>Null if there is no signal for it.</summary>
    public static string? EncodeAny(char c) => Codes.GetValueOrDefault(char.ToUpperInvariant(c)) ?? MoreCodes.GetValueOrDefault(c);

    public static char? DecodeAny(string code) => CharOf(code) ?? (More.TryGetValue(code, out var c) ? c : null);

    /// <summary>The signals in a word. `&lt;AR>` is one signal, with its letters run together.</summary>
    public static IReadOnlyList<string> Signals(string word) =>
        word.Length > 2 && word[0] == '<' && word[^1] == '>'
            ? [string.Concat(word[1..^1].Select(CodeOf))]
            : [.. word.Select(CodeOf).Where(x => x.Length > 0)];

    public static string Encode(string text) => string.Join(" / ", Lists.Words(text.ToUpperInvariant())
        .Select(word => string.Join(' ', word.Select(CodeOf).Where(x => x.Length > 0)))
        .Where(x => x.Length > 0));

    public static string Decode(string morse) => string.Join(' ', Breaks()
        .Split(Dashes().Replace(Dots().Replace(morse, "."), "-").Trim())
        .Select(word => string.Concat(Lists.Words(word).Select(x => CharOf(x) ?? '\uFFFD'))));

    /// <summary>With signs that are easier to read.</summary>
    public static string Show(string code) => code.Replace('.', '·').Replace('-', '−');

    [GeneratedRegex("[·•]")]
    private static partial Regex Dots();

    [GeneratedRegex("[−–—_]")]
    private static partial Regex Dashes();

    [GeneratedRegex(@"\s*[/|\n]\s*|\s{3,}")]
    private static partial Regex Breaks();
}

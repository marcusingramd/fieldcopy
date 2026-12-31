using System.Text;

namespace Fieldcopy.Core;

/// <summary>Decoded text, with a digit from 0 to 9 for how sure each character is.</summary>
public sealed record Copy(string Text, string Sure)
{
    public static readonly Copy Empty = new("", "");

    /// <summary>Puts another after it, with a single space where both have one.</summary>
    public static Copy operator +(Copy before, Copy next)
    {
        if (next.Text.Length == 0) return before;
        var text = new StringBuilder(before.Text);
        var sure = new StringBuilder(before.Sure);
        for (var i = 0; i < next.Text.Length; i++)
        {
            if (next.Text[i] == ' ' && text.Length > 0 && text[^1] == ' ') continue;
            text.Append(next.Text[i]);
            sure.Append(next.Sure[i]);
        }
        return new Copy(text.ToString(), sure.ToString());
    }

    /// <summary>The end of the text, starting with a whole word.</summary>
    public Copy Latest(int most)
    {
        if (Text.Length <= most) return this;
        var space = Text.IndexOf(' ', Text.Length - most);
        return From(space < 0 ? Text.Length - most : space + 1);
    }

    public Copy From(int start) => new(Text[start..], Sure[start..]);

    /// <summary>The parts of the text that are as sure as each other. The same as src/decoder/copy.ts.</summary>
    public IEnumerable<(string Text, Doubt Doubt)> Parts()
    {
        var from = 0;
        var before = Doubt.None;
        for (var i = 0; i < Text.Length; i++)
        {
            var doubt = Text[i] == ' ' || Sure[i] >= '9' ? Doubt.None : Sure[i] >= '6' ? Doubt.Some : Doubt.Much;
            if (doubt == before) continue;
            if (i > from) yield return (Text[from..i], before);
            (from, before) = (i, doubt);
        }
        if (Text.Length > from) yield return (Text[from..], before);
    }
}

/// <summary>How unsure the decoder was of a letter.</summary>
public enum Doubt { None, Some, Much }

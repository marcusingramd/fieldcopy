using Fieldcopy.Core;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Documents;
using Microsoft.UI.Xaml.Media;
using Windows.UI;
using Windows.UI.Text;
using Windows.UI.ViewManagement;

namespace Fieldcopy;

/// <summary>Marks letters that the decoder was unsure of.</summary>
internal static class Marks
{
    private static readonly AccessibilitySettings Accessibility = new();

    /// <summary>The caution and critical colors of WinUI, on light and dark.</summary>
    private static Color ColorOf(Doubt doubt, bool dark) => (doubt, dark) switch
    {
        (Doubt.Some, false) => Color.FromArgb(255, 0x9D, 0x5D, 0x00),
        (Doubt.Some, true) => Color.FromArgb(255, 0xFC, 0xE1, 0x00),
        (_, false) => Color.FromArgb(255, 0xC4, 0x2B, 0x1C),
        (_, true) => Color.FromArgb(255, 0xFF, 0x99, 0xA4),
    };

    public static IEnumerable<Run> Runs(Copy copy, ElementTheme theme)
    {
        foreach (var (text, doubt) in copy.Parts())
        {
            var run = new Run { Text = text };
            if (doubt != Doubt.None && !Accessibility.HighContrast) run.Foreground = new SolidColorBrush(ColorOf(doubt, theme == ElementTheme.Dark));
            if (doubt == Doubt.Much) run.TextDecorations = TextDecorations.Underline;
            yield return run;
        }
    }

    public static void Add(InlineCollection to, IReadOnlyList<Word> words, ElementTheme theme)
    {
        for (var i = 0; i < words.Count; i++)
        {
            var word = words[i];
            if (i > 0 && word.Text is not ("." or "," or "?")) to.Add(new Run { Text = " " });
            foreach (var run in Runs(new Copy(word.Text, word.Sure.PadRight(word.Text.Length, '9')), theme))
            {
                if (word.Label != Label.Other) run.FontWeight = FontWeights.SemiBold;
                if (word.Label is Label.From or Label.To) run.FontFamily = (FontFamily)Application.Current.Resources["CopyFont"];
                to.Add(run);
            }
        }
    }
}

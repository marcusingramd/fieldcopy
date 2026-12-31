using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace Fieldcopy.Controls;

/// <summary>What a station said until another did.</summary>
public sealed partial class TurnView : UserControl
{
    private IReadOnlyList<Word> words = [];
    private bool plain;

    public TurnView() => InitializeComponent();

    public void Show(Turn turn, Station station, IReadOnlyList<Word> next, bool written)
    {
        Sign.Show(station);
        Set(Call, station.Label);
        Set(Called, station.Name == null ? "" : Conversation.Title(station.Name));
        Set(About, string.Join(", ", new[] { $"{Utc.Show((long)turn.From, "HH:mm:ss")}\u00a0UTC", turn.Details }.Where(x => x.Length > 0)));
        if (plain == written && words.SequenceEqual(next)) return;
        (words, plain) = (next, written);
        Block.FontFamily = plain ? FontFamily.XamlAutoFontFamily : (FontFamily)Application.Current.Resources["CopyFont"];
        Draw();
    }

    private static void Set(Microsoft.UI.Xaml.Documents.Run run, string text)
    {
        if (run.Text != text) run.Text = text;
    }

    private void Draw()
    {
        Line.Inlines.Clear();
        Marks.Add(Line.Inlines, words, ActualTheme);
    }

    private void OnTheme(FrameworkElement sender, object e) => Draw();
}

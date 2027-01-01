using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Practice;

/// <summary>How Morse works, and how to learn it.</summary>
internal static class Guide
{
    private static SoundSettings Sound => App.Store.Current.Sound;

    private static int Units(string word, int between) =>
        word.Sum(c => Morse.CodeOf(c).Sum(x => x == '-' ? 4 : 2) - 1) + (word.Length - 1) * between;

    /// <summary>A word drawn to scale. `units` is the width of it all in dits, to draw two words to the same scale.</summary>
    private static Grid Timing(string word, int units, int between = 3, bool lengths = false)
    {
        var grid = new Grid { RowSpacing = 4, MaxWidth = 720, HorizontalAlignment = HorizontalAlignment.Stretch };
        for (var i = 0; i < 3; i++) grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        for (var i = 0; i < units; i++) grid.ColumnDefinitions.Add(new ColumnDefinition());
        void Put(FrameworkElement what, int row, int from, int wide)
        {
            Grid.SetRow(what, row);
            Grid.SetColumn(what, from);
            Grid.SetColumnSpan(what, wide);
            grid.Children.Add(what);
        }
        void Label(string text, int row, int from, int wide)
        {
            var label = Ui.Hint(text);
            (label.HorizontalAlignment, label.TextWrapping) = (HorizontalAlignment.Center, TextWrapping.NoWrap);
            Put(label, row, from, wide);
        }
        var at = 0;
        for (var i = 0; i < word.Length; i++)
        {
            if (i > 0)
            {
                if (lengths) Label($"{between}", 0, at, between);
                at += between;
            }
            var (first, code) = (at, Morse.CodeOf(word[i]));
            for (var j = 0; j < code.Length; j++)
            {
                if (j > 0)
                {
                    if (lengths) Label("1", 0, at, 1);
                    at++;
                }
                var wide = code[j] == '-' ? 3 : 1;
                var mark = Ui.Fill(Ink.Accent);
                (mark.Height, mark.CornerRadius) = (12, new CornerRadius(6));
                Put(mark, 1, at, wide);
                if (lengths) Label($"{wide}", 0, at, wide);
                at += wide;
            }
            Label($"{word[i]}", 2, first, at - first);
        }
        AutomationProperties.SetName(grid, $"{word} in Morse code, drawn to scale");
        return grid;
    }

    private static Button Play(string text, Func<SoundSettings, SoundSettings> how) => Ui.Button("Play", () => App.Speaker.Play(text, how(Sound)));

    public static StackPanel HowItWorks() => Ui.Stack(16,
        Ui.Text("Morse code is a way of sending letters, numbers and punctuation as short and long signals. The short ones are called dits and the long ones are called dahs. It was developed for the telegraph in the 1840s, and amateur radio operators still use it today."),
        Ui.Text("Everything is timed in dits. A dah is as long as 3 dits. You leave a gap of 1 dit between the signals in a letter, 3 between letters and 7 between words."),
        Ui.Card(Ui.Stack(12, Timing("TEA", Units("TEA", 3), lengths: true), Play("TEA", x => x with { EffectiveWpm = x.Wpm }))),
        Ui.Text("Speed is given in words per minute (WPM), using PARIS as the standard word. It takes 50 dits to send, including the gap after it. At 20 WPM, you would send it 20 times in a minute."),
        Ui.Card(Ui.Stack(12, Timing("PARIS", Units("PARIS", 3)), Play("PARIS", x => x with { EffectiveWpm = x.Wpm }))));

    /// <summary>Farnsworth spacing, the two orders and silent mode.</summary>
    public static StackPanel HowToLearn()
    {
        // At the default speeds, the gap between letters works out at about 11 dits.
        var wide = Units("TEA", 11);
        var orders = new Wrap { Gap = 12, RowGap = 12, Least = 200 };
        foreach (var order in Enum.GetValues<Order>())
            orders.Children.Add(Ui.Card(Ui.Stack(4, Ui.Hint(Progress.Name(order)), Ui.Text(string.Join(' ', string.Concat(Progress.Levels(order)).Take(5)), "Subtitle"))));
        return Ui.Stack(16,
            Ui.Text("Try to learn the sound of each character instead of counting dits and dahs. The app uses the Farnsworth method to help with this. Each character is played at full speed, but the gaps between characters are longer, so you have time to think."),
            Ui.Card(Ui.Stack(12, Ui.Text("Normal spacing", "BodyStrong"), Timing("TEA", wide), Play("TEA TEA", x => x with { Wpm = 20, EffectiveWpm = 20 }))),
            Ui.Card(Ui.Stack(12, Ui.Text("Farnsworth spacing", "BodyStrong"), Timing("TEA", wide, 11), Play("TEA TEA", x => x with { Wpm = 20, EffectiveWpm = 10 }))),
            Ui.Text("As you improve, shorten the gaps until the spacing is normal. Word copy offers to do this after a good round, and Speed does it as you play. You can also set both speeds in Settings."),
            Ui.Text("There are two ways to work through the characters. Simple to complex starts with the shortest ones. Koch is a well-known teaching order that starts with K and M. You can switch between them at any time and keep your progress."),
            orders,
            Ui.Text("If you can't use sound, turn on silent mode. The signals are shown on screen instead, but your answers won't count towards mastery or best scores."));
    }
}

/// <summary>Every signal, each played when clicked, and a translator.</summary>
internal sealed partial class Reference : UserControl
{
    private bool playing;
    private string? put;

    public Reference()
    {
        var all = Ui.Stack(8, Translator(), Ui.Fold("How Morse code works", Guide.HowItWorks()));
        foreach (var (name, chars) in new[] { ("Letters", Morse.Letters), ("Numbers", Morse.Digits), ("Punctuation", Morse.Punctuation) })
        {
            var grid = new Wrap { Gap = 8, RowGap = 8, Least = 76 };
            foreach (var c in chars)
            {
                var letter = Ui.Text($"{c}", "Subtitle");
                letter.HorizontalAlignment = HorizontalAlignment.Center;
                var tile = Tile($"{c}", Ui.Stack(6, letter, Ui.Dashes(Morse.CodeOf(c), 3.5, Ink.Quiet)), $"{c}");
                (tile.Padding, tile.MinHeight, tile.HorizontalContentAlignment) = (new Thickness(4), 72, HorizontalAlignment.Center);
                grid.Children.Add(tile);
            }
            Part(all, name, grid);
        }
        foreach (var group in CodeGroup.All)
        {
            var grid = new Wrap { Gap = 8, RowGap = 8, Least = 300 };
            foreach (var code in group.Items)
            {
                var id = Ui.Code(code.Id, "Subtitle");
                id.Width = 64;
                var signals = Ui.Signals(code.Id, 4, Ink.Quiet);
                signals.HorizontalAlignment = HorizontalAlignment.Left;
                var words = Ui.Stack(6, Ui.Text(code.Meaning), signals);
                words.VerticalAlignment = VerticalAlignment.Center;
                var row = Ui.Row(12, id, words);
                words.MaxWidth = 210;
                var tile = Tile(code.Id, row, $"{code.Id.Trim('<', '>')}, {code.Meaning}");
                (tile.Padding, tile.MinHeight) = (new Thickness(16, 10, 16, 10), 64);
                grid.Children.Add(tile);
            }
            Part(all, group.Name, grid);
        }
        Content = all;
    }

    private static void Part(StackPanel all, string name, UIElement grid)
    {
        var title = Ui.Heading(name);
        title.Margin = new Thickness(0, 16, 0, 0);
        all.Children.Add(title);
        all.Children.Add(grid);
    }

    private static Button Tile(string sends, UIElement content, string name)
    {
        var tile = Ui.Button("", () => App.Speaker.Play(sends, App.Store.Current.Sound));
        (tile.Content, tile.Style, tile.MinWidth) = (content, Ui.Style("Entry"), 0);
        AutomationProperties.SetName(tile, name);
        return tile;
    }

    private StackPanel Translator()
    {
        var text = new TextBox { Header = "Text", TextWrapping = TextWrapping.Wrap };
        var morse = new TextBox
        {
            // The label has the usual lettering.
            Header = new TextBlock { Text = "Morse", FontFamily = Microsoft.UI.Xaml.Media.FontFamily.XamlAutoFontFamily }, TextWrapping = TextWrapping.Wrap, FontFamily = (Microsoft.UI.Xaml.Media.FontFamily)Application.Current.Resources["CopyFont"],
        };
        AutomationProperties.SetName(morse, "Morse");
        Button play = null!;
        play = Ui.Button("Play", () =>
        {
            if (playing) App.Speaker.Stop();
            else App.Speaker.Play(text.Text, App.Store.Current.Sound, () => Set(false));
            Set(!playing);
        });
        void Set(bool on)
        {
            playing = on && !App.Store.Current.Sound.Silent;
            play.Content = playing ? "Stop" : "Play";
            play.IsEnabled = playing || Morse.Encode(text.Text).Length > 0;
        }
        // What was put there is not taken for something typed, which a box only tells of later.
        void Follow(TextBox from, TextBox to, Func<string, string> turn) => from.TextChanged += (_, _) =>
        {
            if (from.Text == put) return;
            to.Text = put = turn(from.Text);
            Set(playing);
        };
        Follow(text, morse, x => Morse.Show(Morse.Encode(x)));
        Follow(morse, text, Morse.Decode);
        Set(false);
        return Ui.Stack(8, text, morse, play);
    }
}

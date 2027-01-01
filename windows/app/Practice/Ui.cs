using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Automation.Peers;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Markup;

namespace Fieldcopy.Practice;

/// <summary>What text and signals are drawn in.</summary>
internal enum Ink { Normal, Quiet, Faint, Accent, Right, Wrong }

/// <summary>Makes the parts that the exercises are built from.</summary>
internal static class Ui
{
    private const string Presentation = "http://schemas.microsoft.com/winfx/2006/xaml/presentation";

    private static string Brush(Ink ink) => ink switch
    {
        Ink.Quiet => "TextFillColorSecondaryBrush",
        Ink.Faint => "TextFillColorDisabledBrush",
        Ink.Accent => "AccentTextFillColorPrimaryBrush",
        Ink.Right => "SystemFillColorSuccessBrush",
        Ink.Wrong => "SystemFillColorCriticalBrush",
        _ => "TextFillColorPrimaryBrush",
    };

    /// <summary>Read from text, as only that way the colors follow the theme.</summary>
    private static T Load<T>(string tag, string with) => (T)XamlReader.Load($"<{tag} xmlns=\"{Presentation}\" {with} />");

    public static TextBlock Text(string text, string style = "Body", Ink ink = Ink.Normal)
    {
        var block = Load<TextBlock>("TextBlock", $"Style=\"{{StaticResource {style}TextBlockStyle}}\" Foreground=\"{{ThemeResource {Brush(ink)}}}\"");
        block.Text = text;
        block.TextWrapping = TextWrapping.Wrap;
        return block;
    }

    public static TextBlock Hint(string text) => Text(text, "Caption", Ink.Quiet);

    public static TextBlock Heading(string text, string style = "BodyStrong")
    {
        var block = Text(text, style);
        AutomationProperties.SetHeadingLevel(block, AutomationHeadingLevel.Level2);
        return block;
    }

    /// <summary>A result.</summary>
    public static TextBlock Big(string text)
    {
        var block = Text(text, "Display");
        block.HorizontalAlignment = HorizontalAlignment.Center;
        return block;
    }

    public static Border Fill(Ink ink) => Load<Border>("Border", $"Background=\"{{ThemeResource {Brush(ink)}}}\"");

    /// <summary>The dits and dahs of a signal. A dit is so many pixels wide.</summary>
    public static StackPanel Dashes(string code, double dit, Ink ink = Ink.Normal)
    {
        var row = new StackPanel { Orientation = Orientation.Horizontal, Spacing = dit, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
        foreach (var x in code)
        {
            var mark = Fill(ink);
            (mark.Width, mark.Height, mark.CornerRadius) = (x == '-' ? dit * 3 : dit, dit, new CornerRadius(dit / 2));
            row.Children.Add(mark);
        }
        AutomationProperties.SetName(row, string.Join(' ', code.Select(x => x == '-' ? "dah" : "dit")));
        return row;
    }

    /// <summary>All the signals of a word.</summary>
    public static Wrap Signals(string word, double dit, Ink ink = Ink.Normal)
    {
        var all = new Wrap { Gap = dit * 3.5, RowGap = dit * 1.5, HorizontalAlignment = HorizontalAlignment.Center };
        foreach (var code in Morse.Signals(word)) all.Children.Add(Dashes(code, dit, ink));
        return all;
    }

    /// <summary>The letters of a code. A line above means they are sent as one signal.</summary>
    public static Grid Code(string id, string style = "Body", Ink ink = Ink.Normal)
    {
        var grid = new Grid { HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Center };
        var text = Text(id.Trim('<', '>'), style, ink);
        text.FontFamily = (Microsoft.UI.Xaml.Media.FontFamily)Application.Current.Resources["CopyFont"];
        text.TextWrapping = TextWrapping.NoWrap;
        grid.Children.Add(text);
        if (id[0] == '<')
        {
            var line = Fill(ink);
            (line.Height, line.VerticalAlignment) = (Math.Max(1, text.FontSize / 16), VerticalAlignment.Top);
            line.Margin = new Thickness(0, text.FontSize * 0.12, 0, 0);
            grid.Children.Add(line);
        }
        return grid;
    }

    public static Grid Card(UIElement child, double padding = 16)
    {
        var card = new Grid { Style = Style("Card"), Padding = new Thickness(padding) };
        card.Children.Add(child);
        return card;
    }

    public static Style Style(string name) => (Style)Application.Current.Resources[name];

    public static StackPanel Stack(double gap, params UIElement?[] children) => Panel(Orientation.Vertical, gap, children);

    public static StackPanel Row(double gap, params UIElement?[] children) => Panel(Orientation.Horizontal, gap, children);

    private static StackPanel Panel(Orientation way, double gap, UIElement?[] children)
    {
        var panel = new StackPanel { Orientation = way, Spacing = gap };
        foreach (var x in children)
            if (x != null) panel.Children.Add(x);
        return panel;
    }

    /// <summary>The first takes the room that the others leave.</summary>
    public static Grid Beside(double gap, UIElement first, params UIElement[] others)
    {
        var grid = new Grid { ColumnSpacing = gap };
        grid.ColumnDefinitions.Add(new ColumnDefinition());
        grid.Children.Add(first);
        foreach (var x in others)
        {
            Grid.SetColumn((FrameworkElement)x, grid.ColumnDefinitions.Count);
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            grid.Children.Add(x);
        }
        return grid;
    }

    /// <summary>Buttons in the middle.</summary>
    public static Wrap Buttons(params UIElement?[] all)
    {
        var row = new Wrap { Gap = 8, RowGap = 8, HorizontalAlignment = HorizontalAlignment.Center };
        foreach (var x in all)
            if (x != null) row.Children.Add(x);
        return row;
    }

    public static Button Button(string text, Action click, bool main = false)
    {
        var button = new Button { Content = text, MinWidth = 96, AllowFocusOnInteraction = false, VerticalAlignment = VerticalAlignment.Center };
        if (main) button.Style = Style("AccentButtonStyle");
        button.Click += (_, _) => click();
        return button;
    }

    public static Button IconButton(string glyph, string name, Action click)
    {
        var button = new Button { Content = new FontIcon { Glyph = glyph, FontSize = 16 }, Style = Style("QuietButton"), AllowFocusOnInteraction = false, VerticalAlignment = VerticalAlignment.Center };
        AutomationProperties.SetName(button, name);
        ToolTipService.SetToolTip(button, name);
        button.Click += (_, _) => click();
        return button;
    }

    /// <summary>One of a few, in a row.</summary>
    public static SelectorBar Choice<T>(IEnumerable<(T Value, string Label)> all, T chosen, Action<T> choose, Func<T, bool>? open = null)
    {
        var bar = new SelectorBar { HorizontalAlignment = HorizontalAlignment.Center };
        foreach (var (value, label) in all)
            bar.Items.Add(new SelectorBarItem { Text = label, Tag = value, IsSelected = Equals(value, chosen), IsEnabled = open?.Invoke(value) ?? true });
        bar.SelectionChanged += (_, _) =>
        {
            if (bar.SelectedItem?.Tag is T now && !Equals(now, chosen)) choose(chosen = now);
        };
        return bar;
    }

    public static Expander Fold(string title, UIElement content) => new()
    {
        Header = title,
        Content = content,
        HorizontalAlignment = HorizontalAlignment.Stretch,
        HorizontalContentAlignment = HorizontalAlignment.Stretch,
    };

    public static string Score(int points) => points == 0 ? "–" : $"{points}";
}

/// <summary>Places things next to each other, and on the next line where there is no more room.</summary>
public sealed partial class Wrap : Panel
{
    public double Gap { get; set; }
    public double RowGap { get; set; }

    /// <summary>With a width, all are at least that wide and fill the lines.</summary>
    public double Least { get; set; }

    private List<List<UIElement>> Lines(double width)
    {
        var lines = new List<List<UIElement>>();
        var used = 0.0;
        foreach (var x in Children)
        {
            var wide = Least > 0 ? Least : x.DesiredSize.Width;
            if (lines.Count == 0 || used + Gap + wide > width + 0.5)
            {
                lines.Add([]);
                used = wide;
            }
            else used += Gap + wide;
            lines[^1].Add(x);
        }
        return lines;
    }

    /// <summary>How wide each is when they fill the lines.</summary>
    private double Share(double width)
    {
        var most = Math.Max(1, Math.Floor((width + Gap + 0.5) / (Least + Gap)));
        return (width - (most - 1) * Gap) / most;
    }

    protected override Windows.Foundation.Size MeasureOverride(Windows.Foundation.Size room)
    {
        var fill = Least > 0 && double.IsFinite(room.Width);
        foreach (var x in Children) x.Measure(new(fill ? Share(room.Width) : room.Width, double.PositiveInfinity));
        var lines = Lines(room.Width);
        var height = lines.Sum(x => x.Max(y => y.DesiredSize.Height)) + Math.Max(0, lines.Count - 1) * RowGap;
        var width = lines.Count == 0 ? 0 : lines.Max(x => x.Sum(y => y.DesiredSize.Width) + (x.Count - 1) * Gap);
        return new(fill ? room.Width : Math.Min(width, room.Width), height);
    }

    protected override Windows.Foundation.Size ArrangeOverride(Windows.Foundation.Size room)
    {
        var top = 0.0;
        foreach (var line in Lines(room.Width))
        {
            var height = line.Max(x => x.DesiredSize.Height);
            var total = line.Sum(x => x.DesiredSize.Width) + (line.Count - 1) * Gap;
            var left = Least > 0 || HorizontalAlignment != HorizontalAlignment.Center ? 0 : Math.Max(0, (room.Width - total) / 2);
            foreach (var x in line)
            {
                var width = Least > 0 ? Share(room.Width) : x.DesiredSize.Width;
                x.Arrange(new(left, top, width, height));
                left += width + Gap;
            }
            top += height + RowGap;
        }
        return room;
    }
}

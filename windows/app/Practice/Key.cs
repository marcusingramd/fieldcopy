using System.Runtime.InteropServices;
using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Documents;
using Microsoft.UI.Xaml.Input;

namespace Fieldcopy.Practice;

/// <summary>The key on the screen, and any that is connected. It works while it is open.</summary>
internal sealed partial class Key : IDisposable
{
    private sealed class Silence : ITone
    {
        public void Down(bool on) { }
        public void Pulse(double seconds) { }
    }

    /// <summary>The tone can be replaced while it is used.</summary>
    private sealed class Through(Key key) : ITone
    {
        private ITone To => key.tone ?? (ITone)nothing;

        private readonly Silence nothing = new();
        public void Down(bool on) => To.Down(on);
        public void Pulse(double seconds) => To.Pulse(seconds);
    }

    private readonly Keyer keyer;
    private readonly HashSet<Lever> down = [];
    private readonly Dictionary<Lever, Button> buttons = [];
    private Speaker.Tone? tone;
    private bool open;

    public Key(IKeyed told)
    {
        keyer = new Keyer(App.Clock, () => App.Store.Current.Keying, new Through(this), told);
        App.Store.Changed += OnStore;
    }

    private void OnStore(Settings before)
    {
        if (!open || before.Sound == App.Store.Current.Sound && before.Keying == App.Store.Current.Keying) return;
        Reset();
        tone?.Dispose();
        tone = new Speaker.Tone(App.Store.Current.Sound);
    }

    public void Open()
    {
        if (open) return;
        open = true;
        tone = new Speaker.Tone(App.Store.Current.Sound);
        // Timers are only exact to a millisecond while this is asked for.
        _ = timeBeginPeriod(1);
    }

    public void Close()
    {
        if (!open) return;
        open = false;
        Reset();
        tone?.Dispose();
        tone = null;
        _ = timeEndPeriod(1);
    }

    public void Dispose()
    {
        Close();
        App.Store.Changed -= OnStore;
    }

    public void Reset()
    {
        down.Clear();
        ShowDown();
        keyer.Reset();
    }

    private void Press(Lever lever)
    {
        if (!open || !down.Add(lever)) return;
        ShowDown();
        keyer.Press(lever);
    }

    private void Release(Lever lever)
    {
        if (!down.Remove(lever)) return;
        ShowDown();
        keyer.Release(lever);
    }

    /// <summary>A key of the keyboard. Returns whether it is one of these.</summary>
    public bool On(KeyRoutedEventArgs e, bool pressed)
    {
        var now = App.Store.Current.Keying;
        var code = Keys.CodeOf(e);
        foreach (var lever in now.Levers)
        {
            if (now.Binding(lever).Code != code) continue;
            if (!pressed) Release(lever);
            else if (!e.KeyStatus.WasKeyDown) Press(lever);
            return true;
        }
        return false;
    }

    private void ShowDown()
    {
        foreach (var (lever, button) in buttons) button.Style = Ui.Style(down.Contains(lever) ? "AccentButtonStyle" : "DefaultButtonStyle");
    }

    /// <summary>The keys on the screen.</summary>
    public Grid Pads(double height)
    {
        buttons.Clear();
        var grid = new Grid { ColumnSpacing = 12, MaxWidth = 720 };
        foreach (var lever in App.Store.Current.Keying.Levers)
        {
            var button = new Button
            {
                Content = KeyOptions.Label(lever),
                Height = height,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                FontSize = 18,
                IsTabStop = false,
                AllowFocusOnInteraction = false,
            };
            // Buttons mark these as handled.
            button.AddHandler(UIElement.PointerPressedEvent, new PointerEventHandler((_, _) => Press(lever)), true);
            foreach (var end in new[] { UIElement.PointerReleasedEvent, UIElement.PointerCanceledEvent, UIElement.PointerCaptureLostEvent })
                button.AddHandler(end, new PointerEventHandler((_, _) => Release(lever)), true);
            Grid.SetColumn(button, grid.ColumnDefinitions.Count);
            grid.ColumnDefinitions.Add(new ColumnDefinition());
            grid.Children.Add(button);
            buttons[lever] = button;
        }
        return grid;
    }

    [LibraryImport("winmm.dll")]
    private static partial uint timeBeginPeriod(uint ms);

    [LibraryImport("winmm.dll")]
    private static partial uint timeEndPeriod(uint ms);
}

/// <summary>What was keyed, and how well.</summary>
internal static class Keyed
{
    /// <summary>Within this much of the standard counts as good.</summary>
    private const double Tolerance = 0.25;

    private static string Ms(double seconds) => $"{Math.Round(seconds * 1000)} ms";

    /// <summary>The user's timing beside the standard at the chosen speed. A summary leaves out the last character.</summary>
    public static Grid Timing(Timing timing, IReadOnlyList<Length> kinds, bool summary = false)
    {
        var keying = App.Store.Current.Keying;
        var dit = keying.DitLength;
        var straight = keying.Type == KeyType.Straight;
        // The keyer times dits, dahs and the gaps inside letters for paddles.
        var rows = kinds.Where(x => straight || x == Length.Letter || x == Length.Word).ToList();
        var speed = timing.Wpm is { } wpm ? $"{Math.Round(wpm)} WPM ({Math.Round(wpm * 5)} CPM)" : "–";
        var all = Ui.Stack(8, Ui.Beside(8, Ui.Text($"Your speed: {speed}", "Caption"), Ui.Hint($"Set to {keying.Wpm} WPM")));
        if (straight && !summary && timing.Code.Length > 0)
        {
            var standard = Core.Timing.Standard(timing.Code, dit);
            var width = new[] { standard[^1].Start + standard[^1].Length, timing.Marks[^1].Start + timing.Marks[^1].Length, dit * 9 }.Max();
            all.Children.Add(Ui.Stack(4, Strip("You", timing.Marks, width, Ink.Accent), Strip("Standard", standard, width, Ink.Quiet)));
        }
        if (rows.Count > 0)
        {
            var table = new Grid { RowSpacing = 2 };
            foreach (var width in new[] { 1.4, 1, 1, 1 }) table.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(width, GridUnitType.Star) });
            Cells(table, Ink.Quiet, "Timing", "You", "Standard", "");
            foreach (var kind in rows)
            {
                var target = kind.Dits * dit;
                var share = timing.Typical(kind) / target;
                // The same factor either way.
                var verdict = share == null ? "" : share > 1 + Tolerance ? "Too long" : share < 1 / (1 + Tolerance) ? "Too short" : "Good";
                Cells(table, Ink.Normal, kind.Label, timing.Typical(kind) is { } yours ? Ms(yours) : "–", Ms(target), verdict);
            }
            all.Children.Add(table);
        }
        var card = Ui.Card(all, 12);
        (card.MaxWidth, card.HorizontalAlignment, card.MinWidth) = (480, HorizontalAlignment.Center, 380);
        return card;
    }

    private static void Cells(Grid table, Ink ink, params string[] texts)
    {
        var row = table.RowDefinitions.Count;
        table.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        for (var i = 0; i < texts.Length; i++)
        {
            var cell = Ui.Text(texts[i], "Caption", texts[i] == "Good" ? Ink.Right : texts[i].StartsWith("Too ", StringComparison.Ordinal) ? Ink.Wrong : i == 2 ? Ink.Quiet : ink);
            if (i > 0) cell.TextAlignment = TextAlignment.Right;
            Grid.SetRow(cell, row);
            Grid.SetColumn(cell, i);
            table.Children.Add(cell);
        }
    }

    private static Grid Strip(string name, IReadOnlyList<Mark> marks, double width, Ink ink)
    {
        var line = new Grid();
        line.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(64) });
        void Part(double length, bool on)
        {
            if (on)
            {
                var mark = Ui.Fill(ink);
                (mark.Height, mark.CornerRadius) = (10, new CornerRadius(2));
                Grid.SetColumn(mark, line.ColumnDefinitions.Count);
                line.Children.Add(mark);
            }
            line.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(Math.Max(0, length), GridUnitType.Star) });
        }
        line.Children.Add(Ui.Text(name, "Caption"));
        var at = 0.0;
        foreach (var mark in marks)
        {
            Part(mark.Start - at, false);
            Part(mark.Length, true);
            at = mark.Start + mark.Length;
        }
        Part(width - at, false);
        return line;
    }

    /// <summary>Text with prosigns in another color, and signals that mean nothing drawn.</summary>
    public static RichTextBlock Line(IReadOnlyList<KeyedItem> items, double size)
    {
        var words = new Paragraph();
        foreach (var item in items)
        {
            if (item is KeyedItem.Char { Value: var c })
            {
                if (words.Inlines.LastOrDefault() is Run run) run.Text += c;
                else words.Inlines.Add(new Run { Text = $"{c}" });
                continue;
            }
            UIElement shown = item is KeyedItem.Prosign x ? Ui.Code(x.Code.Id, "Body", Ink.Accent) : Ui.Dashes(((KeyedItem.Unknown)item).Code, 5, Ink.Wrong);
            if (shown is Grid { Children: [TextBlock text, ..] }) text.FontSize = size;
            if (shown is StackPanel dashes) dashes.Margin = new Thickness(6, 0, 6, 5);
            words.Inlines.Add(new InlineUIContainer { Child = shown });
        }
        var block = new RichTextBlock { FontSize = size, FontFamily = (Microsoft.UI.Xaml.Media.FontFamily)Application.Current.Resources["CopyFont"], IsTextSelectionEnabled = false };
        block.Blocks.Add(words);
        return block;
    }

    /// <summary>What the last signal was, if it was not a plain character.</summary>
    public static StackPanel Note(KeyingRound round)
    {
        var row = Ui.Row(12);
        switch (round.Items.LastOrDefault(x => x is not KeyedItem.Char { Value: ' ' }))
        {
            case KeyedItem.Prosign { Code: var code }:
                row.Children.Add(Ui.Code(code.Id));
                row.Children.Add(Ui.Text(code.Meaning));
                break;
            case KeyedItem.Unknown:
                row.Children.Add(Ui.Text("Not a character or prosign", "Body", Ink.Wrong));
                break;
        }
        if (round.Items.Count > 0) row.Children.Add(Ui.Button("Clear", round.Clear));
        foreach (var x in row.Children) ((FrameworkElement)x).VerticalAlignment = VerticalAlignment.Center;
        return row;
    }
}

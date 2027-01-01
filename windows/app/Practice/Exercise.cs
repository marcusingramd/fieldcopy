using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Windows.System;

namespace Fieldcopy.Practice;

/// <summary>A level or activity that is open. The bar has a way out, how far along it is, and silent mode.</summary>
internal abstract partial class Exercise : UserControl
{
    private readonly ContentControl middle = new() { HorizontalContentAlignment = HorizontalAlignment.Stretch, VerticalAlignment = VerticalAlignment.Center, IsTabStop = false };
    private readonly Button silent;
    private readonly Grid body = new() { RowSpacing = 12 };
    private readonly ProgressBar bar = new() { Maximum = 1, VerticalAlignment = VerticalAlignment.Center };
    private readonly TextBlock count = Ui.Text("", "Body", Ink.Quiet);
    private readonly Grid progress;
    private Action cancel = () => { };

    /// <summary>What to do once the page is shown again.</summary>
    private Action? later;
    private bool away;

    protected Exercise(Action<Exercise?> go)
    {
        Go = go;
        IsTabStop = true;
        UseSystemFocusVisuals = false;
        silent = Ui.IconButton("", "", () => App.Store.Change(x => x with { Sound = x.Sound with { Silent = !x.Sound.Silent } }));
        progress = Ui.Beside(12, bar, count);
        var all = new Grid { RowSpacing = 12 };
        all.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        all.RowDefinitions.Add(new RowDefinition());
        var top = new Grid { ColumnSpacing = 8 };
        top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        top.ColumnDefinitions.Add(new ColumnDefinition());
        top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        top.Children.Add(Ui.IconButton("\uE72B", "Back to Practice", () => Go(null)));
        Grid.SetColumn(middle, 1);
        Grid.SetColumn(silent, 2);
        top.Children.Add(middle);
        top.Children.Add(silent);
        Grid.SetRow(body, 1);
        all.Children.Add(top);
        all.Children.Add(body);
        Content = all;

        PreviewKeyDown += OnKeyDown;
        PreviewKeyUp += OnKeyUp;
        CharacterReceived += (_, e) =>
        {
            if (!IsWriting(e.OriginalSource) && Morse.All.Contains(char.ToUpperInvariant(e.Character))) e.Handled = OnChar(char.ToUpperInvariant(e.Character));
        };
        Loaded += (_, _) =>
        {
            App.Store.Changed += OnStore;
            App.Window.Activated += OnWindow;
            ShowSilent();
            Return();
        };
        Unloaded += (_, _) =>
        {
            App.Store.Changed -= OnStore;
            App.Window.Activated -= OnWindow;
            Leave();
        };
    }

    /// <summary>Opens another in place of this, or with null goes back to the list.</summary>
    protected Action<Exercise?> Go { get; }

    protected static SoundSettings Sound => App.Store.Current.Sound;
    protected static KeyingSettings Keying => App.Store.Current.Keying;
    protected static Progress Progress => App.Study.Current;

    /// <summary>Draws everything anew.</summary>
    protected abstract void Show();

    protected virtual void OnEnter() { }
    protected virtual void OnSpace() { }
    protected virtual void OnDelete() { }

    /// <summary>Returns whether the character is used.</summary>
    protected virtual bool OnChar(char c) => false;

    /// <summary>Silent mode was turned on or off.</summary>
    protected virtual void OnSilent() => Show();

    /// <summary>A key that the exercise wants for itself. Returns whether it was used.</summary>
    protected virtual bool OnKey(KeyRoutedEventArgs e, bool down) => false;

    /// <summary>Another page is shown, or another window used.</summary>
    protected virtual void OnPause() { }

    private void Return()
    {
        away = false;
        if (later is { } next)
        {
            later = null;
            next();
        }
        else Show();
        Focus(FocusState.Programmatic);
    }

    private void Leave()
    {
        away = true;
        App.Speaker.Stop();
        OnPause();
    }

    private void OnWindow(object sender, WindowActivatedEventArgs e)
    {
        if (e.WindowActivationState == WindowActivationState.Deactivated) OnPause();
    }

    private void OnStore(Settings before)
    {
        if (before.Sound.Silent == Sound.Silent) return;
        ShowSilent();
        if (Sound.Silent) App.Speaker.Stop();
        OnSilent();
    }

    private void ShowSilent()
    {
        ((FontIcon)silent.Content).Glyph = Sound.Silent ? "\uE74F" : "\uE767";
        var name = Sound.Silent ? "Turn sound on" : "Turn silent mode on";
        AutomationProperties.SetName(silent, name);
        ToolTipService.SetToolTip(silent, name);
    }

    /// <summary>Does something after a moment, unless something else is to be done before.</summary>
    protected void Wait(double seconds, Action action)
    {
        cancel();
        cancel = App.Clock.After(seconds, () =>
        {
            if (away) later = action;
            else action();
        });
    }

    protected void Cancel() => cancel();

    private static bool IsWriting(object? source) => source is TextBox or RichEditBox;

    private void OnKeyDown(object sender, KeyRoutedEventArgs e)
    {
        if (IsWriting(e.OriginalSource)) return;
        // Keys that were bound to a lever, and not those that move through the controls.
        if (OnKey(e, true))
        {
            e.Handled = true;
            return;
        }
        if (e.Key is not (VirtualKey.Enter or VirtualKey.Space or VirtualKey.Back)) return;
        // Those who move through the controls with the keyboard press them with it too.
        if (e.Key != VirtualKey.Back && FocusManager.GetFocusedElement(XamlRoot) is Control { FocusState: FocusState.Keyboard } on && on != this) return;
        e.Handled = true;
        if (e.KeyStatus.WasKeyDown && e.Key != VirtualKey.Back) return;
        if (e.Key == VirtualKey.Enter) OnEnter();
        else if (e.Key == VirtualKey.Space) OnSpace();
        else OnDelete();
    }

    private void OnKeyUp(object sender, KeyRoutedEventArgs e)
    {
        if (!IsWriting(e.OriginalSource) && OnKey(e, false)) e.Handled = true;
    }

    /// <summary>How far along it is.</summary>
    protected void Bar(int done, int total, bool wrong = false)
    {
        (bar.Value, bar.ShowError, count.Text) = ((double)done / total, wrong, $"{done}/{total}");
        AutomationProperties.SetName(bar, $"{done} of {total}");
        middle.Content = progress;
    }

    protected void Bar(UIElement? what) => middle.Content = what;

    protected void Fill(UIElement main, UIElement? foot = null)
    {
        body.Children.Clear();
        body.RowDefinitions.Clear();
        body.RowDefinitions.Add(new RowDefinition());
        body.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        body.Children.Add(main);
        if (foot != null)
        {
            Grid.SetRow((FrameworkElement)foot, 1);
            body.Children.Add(foot);
        }
        // What had the focus may be gone.
        DispatcherQueue.TryEnqueue(() =>
        {
            if (!away && XamlRoot != null && !Holds(FocusManager.GetFocusedElement(XamlRoot) as DependencyObject)) Focus(FocusState.Programmatic);
        });
    }

    private bool Holds(DependencyObject? x)
    {
        for (; x != null; x = VisualTreeHelper.GetParent(x))
            if (x == this) return true;
        return false;
    }

    /// <summary>In the middle, and it scrolls where there is little room.</summary>
    protected static ScrollViewer Stage(params UIElement?[] children)
    {
        var all = Ui.Stack(16, children);
        all.VerticalAlignment = VerticalAlignment.Center;
        all.HorizontalAlignment = HorizontalAlignment.Stretch;
        foreach (var x in all.Children)
            if (x is TextBlock text) (text.TextAlignment, text.HorizontalAlignment) = (TextAlignment.Center, HorizontalAlignment.Center);
        var view = new ScrollViewer { Content = all, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        return view;
    }

    /// <summary>Before an activity: what it is, scores so far and settings.</summary>
    protected void Start(string title, string text, IEnumerable<(string Name, string Value)> stats, Action start, UIElement? options = null,
        UIElement? settings = null, string name = "Start")
    {
        Bar(null);
        var cards = new Wrap { Gap = 8, RowGap = 8, Least = 120 };
        foreach (var (label, value) in stats) cards.Children.Add(Ui.Card(Ui.Stack(2, Ui.Hint(label), Ui.Text(value, "Subtitle")), 12));
        var words = Ui.Text(text);
        var all = Ui.Stack(20, Ui.Text(title, "Title"), options, words, cards, settings);
        foreach (var x in all.Children)
            if (x is TextBlock block) (block.TextAlignment, block.HorizontalAlignment) = (TextAlignment.Center, HorizontalAlignment.Center);
        (all.MaxWidth, all.Margin) = (480, new Thickness(0, 8, 16, 16));
        Fill(new ScrollViewer { Content = all }, Ui.Buttons(Ui.Button(name, start, true)));
    }

    protected static Button Listen(Action click)
    {
        var button = Ui.Button("", click);
        button.Content = new FontIcon { Glyph = "\uE767", FontSize = 40 };
        (button.Width, button.Height, button.CornerRadius, button.HorizontalAlignment) = (104, 104, new CornerRadius(52), HorizontalAlignment.Center);
        AutomationProperties.SetName(button, "Replay");
        return button;
    }

    /// <summary>Keeps its place while there is nothing to say.</summary>
    protected static TextBlock Mistake(string? text) => Ui.Text(text ?? " ", "Body", Ink.Wrong);

    protected static TextBlock? Missed(IReadOnlyList<string> items) =>
        items.Count == 0 ? null : Ui.Hint($"Missed: {string.Join(items.All(x => x.Length == 1) ? " " : ", ", items)}");

    /// <summary>Space that stays the same when its content changes.</summary>
    protected static Grid Hold(double height, UIElement? child)
    {
        var grid = new Grid { MinHeight = height, HorizontalAlignment = HorizontalAlignment.Center };
        if (child is FrameworkElement x) x.VerticalAlignment = VerticalAlignment.Center;
        if (child != null) grid.Children.Add(child);
        return grid;
    }

    protected static void Say(FrameworkElement what) => AutomationProperties.SetLiveSetting(what, Microsoft.UI.Xaml.Automation.Peers.AutomationLiveSetting.Polite);
}

/// <summary>Characters to click. Ten to a row when there are many.</summary>
internal sealed partial class Keypad : UserControl
{
    public Keypad(IReadOnlyCollection<char> pool, Action<char> press)
    {
        Pool = pool;
        var shown = Morse.All.Where(pool.Contains).ToList();
        var dense = shown.Count > 14;
        var (width, height) = dense ? (48, 40) : (52, 48);
        var rows = Ui.Stack(6);
        foreach (var line in shown.Chunk(dense ? 10 : 7))
        {
            var row = Ui.Row(6, [.. line.Select(c =>
            {
                var key = Ui.Button($"{c}", () => press(c));
                (key.MinWidth, key.Width, key.Height, key.Padding, key.FontSize) = (0, width, height, new Thickness(0), 18);
                key.IsTabStop = false;
                return key;
            })]);
            row.HorizontalAlignment = HorizontalAlignment.Center;
            rows.Children.Add(row);
        }
        Content = new Viewbox { Child = rows, StretchDirection = StretchDirection.DownOnly, HorizontalAlignment = HorizontalAlignment.Center };
        Margin = new Thickness(0, 0, 0, 4);
    }

    public IReadOnlyCollection<char> Pool { get; }

    /// <summary>Looks almost the same while it waits, as that is only for a moment.</summary>
    public bool Ready { set => Opacity = value ? 1 : 0.6; }
}

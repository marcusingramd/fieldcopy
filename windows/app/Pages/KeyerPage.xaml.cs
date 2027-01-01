using Fieldcopy.Core;
using Fieldcopy.Practice;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Windows.ApplicationModel.DataTransfer;
using Windows.UI;
using Windows.UI.ViewManagement;

namespace Fieldcopy.Pages;

/// <summary>Sends with a key and shows it as text, or sends what is typed.</summary>
public sealed partial class KeyerPage : Page
{
    private const int Most = 1000;

    private readonly KeyingRound round = new(KeyingMode.Free, App.Study.Current, () => App.Store.Current.Keying, null, Most);
    private readonly UISettings colors = new();
    private readonly Key key;
    private readonly Sender sender;
    private bool typing;

    /// <summary>What the box was last told to hold.</summary>
    private string held = "";

    public KeyerPage()
    {
        InitializeComponent();
        key = new Key(round);
        round.Changed += ShowKeyed;
        sender = new Sender(App.Clock, () => App.Store.Current.Keying, (code, dit, after) => Speaker.Signal(code, dit, after, App.Store.Current.Sound));
        sender.Changed += ShowTyped;
        Box.TextDocument.UndoLimit = 0;
        Options.Content = new KeyOptions();
        var chips = new Wrap { Gap = 8, RowGap = 8 };
        foreach (var code in CodeGroup.Prosigns)
        {
            var add = Ui.Button("", () => sender.Add(code.Id));
            (add.Content, add.MinWidth) = (Ui.Code(code.Id), 48);
            Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(add, $"{code.Id.Trim('<', '>')}, {code.Meaning}");
            ToolTipService.SetToolTip(add, code.Meaning);
            chips.Children.Add(add);
        }
        Prosigns.Content = chips;
        Modes.SelectedItem = Modes.Items[0];
        App.Store.Changed += before =>
        {
            Silent.IsChecked = App.Store.Current.Sound.Silent;
            if (before.Keying != App.Store.Current.Keying) ShowPads();
        };
        Silent.IsChecked = App.Store.Current.Sound.Silent;
        PreviewKeyDown += (_, e) => e.Handled = OnKey(e, true);
        PreviewKeyUp += (_, e) => e.Handled = OnKey(e, false);
        ActualThemeChanged += (_, _) => ShowTyped();
        Loaded += (_, _) =>
        {
            App.Window.Activated += OnWindow;
            Begin();
        };
        Unloaded += (_, _) =>
        {
            App.Window.Activated -= OnWindow;
            key.Close();
            if (sender.Signal.Length > 0) sender.Pause(true);
        };
        ShowPads();
        ShowTyped();
    }

    private bool OnKey(KeyRoutedEventArgs e, bool down)
    {
        // Boxes and lists get their keys first, and so does a button that is being told which key to use.
        if (typing || e.OriginalSource is TextBox or ComboBox or ComboBoxItem or Slider) return false;
        if (FocusManager.GetFocusedElement(XamlRoot) is Control { FocusState: FocusState.Keyboard } on && on != this) return false;
        if (Tuning.Visibility == Visibility.Visible && e.OriginalSource is Button) return false;
        return key.On(e, down);
    }

    private void OnWindow(object from, WindowActivatedEventArgs e)
    {
        if (e.WindowActivationState == WindowActivationState.Deactivated) key.Reset();
    }

    private void Begin()
    {
        if (typing)
        {
            key.Close();
            Box.Focus(FocusState.Programmatic);
            return;
        }
        key.Open();
        Focus(FocusState.Programmatic);
    }

    private void OnMode(SelectorBar from, SelectorBarSelectionChangedEventArgs e)
    {
        typing = from.SelectedItem == from.Items[1];
        Keying.Visibility = typing ? Visibility.Collapsed : Visibility.Visible;
        Typing.Visibility = typing ? Visibility.Visible : Visibility.Collapsed;
        if (!typing && sender.Signal.Length > 0) sender.Pause(true);
        if (IsLoaded) Begin();
    }

    private void OnSilent(object from, RoutedEventArgs e) =>
        App.Store.Change(x => x with { Sound = x.Sound with { Silent = Silent.IsChecked == true } });

    private void OnTune(object from, RoutedEventArgs e) => Tuning.Visibility = Tune.IsChecked == true ? Visibility.Visible : Visibility.Collapsed;

    private void ShowPads()
    {
        Pads.Content = key.Pads(112);
        ShowKeyed();
    }

    private void ShowKeyed()
    {
        Signal.Content = round.Signal.Length == 0 ? null : Ui.Dashes(round.Signal, 9);
        if (round.On) return;
        View.Content = Keyed.Line(round.Items, 20);
        View.UpdateLayout();
        View.ChangeView(null, View.ScrollableHeight, null, true);
        Note.Content = Keyed.Note(round);
        Timing.Content = Keyed.Timing(round.Timing, Length.All);
        CopyButton.IsEnabled = round.Items.Count > 0;
    }

    private void OnCopy(object from, RoutedEventArgs e) => Dialogs.Copy(KeyedItem.Text(round.Items));

    private string Read()
    {
        Box.TextDocument.GetText(TextGetOptions.None, out var text);
        // It always ends with a line of its own.
        return text.EndsWith('\r') ? text[..^1] : text;
    }

    private void OnText(RichEditBox from, RichEditBoxTextChangingEventArgs e)
    {
        if (!e.IsContentChanging) return;
        var text = Read();
        if (text == held) return;
        held = text;
        // What was sent can't be changed, and is put back.
        if (!sender.Type(text)) DispatcherQueue.TryEnqueue(ShowTyped);
    }

    private async void OnPaste(object from, TextControlPasteEventArgs e)
    {
        e.Handled = true;
        var clip = Clipboard.GetContent();
        if (clip.Contains(StandardDataFormats.Text)) Box.TextDocument.Selection.TypeText(await clip.GetTextAsync());
    }

    /// <summary>What was sent, what is being sent, and what waits.</summary>
    private void ShowTyped()
    {
        var dark = ActualTheme == ElementTheme.Dark;
        if (Read() != sender.Text)
        {
            held = sender.Text;
            Box.TextDocument.SetText(TextSetOptions.None, sender.Text);
            Box.TextDocument.Selection.SetRange(held.Length, held.Length);
        }
        var plain = dark ? Color.FromArgb(255, 255, 255, 255) : Color.FromArgb(255, 27, 27, 27);
        var waiting = dark ? Color.FromArgb(255, 150, 150, 150) : Color.FromArgb(255, 115, 115, 115);
        var accent = colors.GetColorValue(dark ? UIColorType.AccentLight2 : UIColorType.AccentDark1);
        var behind = dark ? Color.FromArgb(255, 70, 70, 70) : Color.FromArgb(255, 222, 222, 222);
        Paint(0, held.Length, x => x.BackgroundColor = Microsoft.UI.Text.TextConstants.AutoColor);
        Paint(0, sender.Start, x => x.ForegroundColor = plain);
        Paint(sender.Start, sender.End, x => x.ForegroundColor = accent);
        Paint(sender.End, held.Length, x => x.ForegroundColor = waiting);
        foreach (var range in sender.Prosigns) Paint(range.Start.Value, range.End.Value, x => x.BackgroundColor = behind);

        Sending.Content = sender.Signal.Length == 0 ? null : Ui.Dashes(sender.Signal, 9);
        Pause.Content = sender.Paused ? "Resume" : "Pause";
        Again.IsEnabled = !string.IsNullOrWhiteSpace(sender.Text);
        Clear.IsEnabled = sender.Text.Length > 0;
    }

    private void Paint(int from, int to, Action<ITextCharacterFormat> how)
    {
        if (from < to) how(Box.TextDocument.GetRange(from, to).CharacterFormat);
    }

    private void OnPause(object from, RoutedEventArgs e) => sender.Pause(!sender.Paused);

    private void OnAgain(object from, RoutedEventArgs e) => sender.Restart();

    private void OnClear(object from, RoutedEventArgs e) => sender.Restart("");
}

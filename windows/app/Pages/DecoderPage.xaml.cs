using Fieldcopy.Controls;
using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Pages;

public sealed partial class DecoderPage : Page
{
    private static readonly (Mode Mode, string Label, string Text)[] All =
    [
        (Mode.Fast, "Fast", "Shows each letter as soon as it ends."),
        (Mode.Conversation, "Conversation", "Works out which station is sending and shows the contact as a chat, with times in UTC, callsigns, names and reports."),
        (Mode.Accurate, "Accurate", "Listens for longer before it decides, so letters take about 7 seconds to become final. Fast reads weak signals better."),
    ];

    private static readonly Input Default = new("", "Default microphone");
    private static readonly Input Shared = new(Settings.Shared, "Sound on this computer");

    /// <summary>Whether the controls are being set, and not by the user.</summary>
    private bool filling = true;

    public DecoderPage()
    {
        // Sliders say that they changed as soon as they have a range, before the rest of the page is there.
        InitializeComponent();
        filling = false;
        foreach (var (mode, label, text) in All)
        {
            var item = new SelectorBarItem { Text = label, Tag = mode, IsSelected = mode == App.Store.Current.Mode };
            ToolTipService.SetToolTip(item, text);
            Modes.Items.Add(item);
        }
        Noise.ItemsSource = Enum.GetValues<Noise>();
        ShowInputs([]);
        OnInputsOpened(this, this);
        Sound.Picked += hz => Change(x => x with { Hz = hz });
        Sound.Heard += ShowSignal;
        Talk.Logged += OnLogged;
        var refresh = new Refresh(DispatcherQueue, Show);
        App.Listener.Changed += refresh.Ask;
        App.Talker.Changed += refresh.Ask;
        App.Recordings.Changed += refresh.Ask;
        App.Store.Changed += _ =>
        {
            ShowTuning();
            Place();
            Show();
        };
        ShowTuning();
        Show();
    }

    private static bool Talking => App.Store.Current.Mode == Mode.Conversation;

    private void Show()
    {
        var now = App.Listener.Current;
        var listening = now.Status == Status.Listening;
        Copy.Show(now.Copy, now.Pending);
        if (Talking) Talk.Show(App.Talker.Current, App.Store.Current);
        StartIcon.Glyph = listening ? "\uE71A" : "\uE720";
        StartText.Text = listening ? "Stop" : "Start listening";
        if (AutomationProperties.GetName(Start) != StartText.Text) AutomationProperties.SetName(Start, StartText.Text);
        Start.IsEnabled = now.Status is Status.Ready or Status.Listening;
        Problem.IsOpen = now.Problem != null;
        Problem.Message = now.Problem ?? "";
        Problem.Visibility = Problem.IsOpen ? Visibility.Visible : Visibility.Collapsed;
        var recorded = App.Recordings.Seconds;
        Record.Visibility = listening ? Visibility.Visible : Visibility.Collapsed;
        RecordIcon.Glyph = recorded == null ? "\uE7C8" : "\uE71A";
        RecordText.Text = recorded is { } seconds ? $"Recording {seconds / 60}:{seconds % 60:00}" : "Record";
        AutomationProperties.SetName(Record, recorded == null ? "Record" : "Stop recording");
        ToolTipService.SetToolTip(Record, recorded == null ? "Record" : "Stop recording");
        NotSaved.IsOpen = App.Recordings.Failed;
        NotSaved.Visibility = NotSaved.IsOpen ? Visibility.Visible : Visibility.Collapsed;
        Slow.IsOpen = now.Slow && !NotSaved.IsOpen;
        Slow.Visibility = Slow.IsOpen ? Visibility.Visible : Visibility.Collapsed;
        Slow.Message = $"{App.Store.Current.Mode} mode is slow on this computer, so the text may fall behind.";
        CopyButton.IsEnabled = ClearButton.IsEnabled = now.Text.Length > 0 || (Talking && App.Talker.Current.Messages.Count > 0);
        var writes = Assistant.Chosen != null && (Talking ? App.Talker.Current.Messages.Count > 0 : now.Text.Length > 0);
        Write.Visibility = writes ? Visibility.Visible : Visibility.Collapsed;
        if (writes) Write.Content = Talking ? "Summarize" : "Correct";
        Sound.Show(listening, App.Store.Current.Decoder.Hz ?? (now.Hz is { } hz ? (int)Math.Round(hz) : null));
        ShowSignal();
    }

    private void ShowSignal()
    {
        var now = App.Listener.Current;
        var listening = now.Status == Status.Listening;
        Lamp.Visibility = now.Hz != null ? Visibility.Visible : Visibility.Collapsed;
        Loudness.Value = listening ? Sound.Sound.Level : 0;
        var text = now.Status switch
        {
            Status.Loading => "Loading",
            Status.Listening when Sound.Sound.Silent => "No sound coming in",
            Status.Listening when now.Hz is { } hz => $"{Math.Round(hz)} Hz" + (now.Wpm is { } wpm ? $"   {Math.Round(wpm)} WPM" : ""),
            Status.Listening => "Waiting for a signal",
            _ => "Not listening",
        };
        if (Signal.Text != text) Signal.Text = text;
    }

    private void OnSize(object sender, SizeChangedEventArgs e) => Place();

    /// <summary>The conversation is next to the text, or above it in a narrow window.</summary>
    private void Place()
    {
        var wide = ActualWidth - (Tuning.Visibility == Visibility.Visible ? 316 : 0) >= 880;
        Talk.Visibility = Talking ? Visibility.Visible : Visibility.Collapsed;
        TalkColumn.Width = new GridLength(Talking && wide ? 1 : 0, GridUnitType.Star);
        TalkRow.Height = new GridLength(Talking && !wide ? 1 : 0, GridUnitType.Star);
        Grid.SetRowSpan(Talk, wide ? 2 : 1);
        Grid.SetColumnSpan(Talk, wide ? 1 : 2);
        var beside = Talking && wide;
        Grid.SetColumn(Panel, beside ? 1 : 0);
        Grid.SetColumnSpan(Panel, beside ? 1 : 2);
        Grid.SetRow(Panel, Talking && !wide ? 1 : 0);
        Grid.SetRowSpan(Panel, Talking && !wide ? 1 : 2);
        Inputs.Width = ActualWidth >= 860 ? 230 : 130;
        RecordText.Visibility = ActualWidth >= 860 ? Visibility.Visible : Visibility.Collapsed;
    }

    private void OnMode(SelectorBar sender, SelectorBarSelectionChangedEventArgs e)
    {
        if (sender.SelectedItem?.Tag is Mode mode) App.Store.Change(x => x with { Mode = mode });
    }

    private void OnStart(object sender, RoutedEventArgs e)
    {
        if (App.Listener.Current.Status == Status.Listening) App.Listener.Stop();
        else App.Listener.Start();
    }

    private void OnRecord(object sender, RoutedEventArgs e)
    {
        if (App.Recordings.Seconds == null) App.Listener.Record();
        else App.Listener.EndRecording();
    }

    private void ShowInputs(IReadOnlyList<Input> found)
    {
        Input[] all = [Default, .. found, Shared];
        if (Inputs.ItemsSource is Input[] before && before.SequenceEqual(all)) return;
        filling = true;
        Inputs.ItemsSource = all;
        Inputs.SelectedItem = all.FirstOrDefault(x => x.Id == App.Store.Current.Input) ?? Default;
        filling = false;
    }

    private async void OnInputsOpened(object sender, object e) => ShowInputs(await Task.Run(Listener.Inputs));

    private void OnInput(object sender, SelectionChangedEventArgs e)
    {
        if (filling || Inputs.SelectedItem is not Input input) return;
        App.Store.Change(x => x with { Input = input.Id });
        App.Listener.Restart();
    }

    private void OnCopy(object sender, RoutedEventArgs e)
    {
        var text = App.Listener.Current.Text;
        var talk = App.Talker.Current;
        Dialogs.Copy(Talking && talk.Messages.Count > 0 ? $"{talk.AsText()}{Environment.NewLine}{Environment.NewLine}Decoded text: {text}" : text);
    }

    private async void OnWrite(object sender, RoutedEventArgs e)
    {
        if (Assistant.Chosen is { } model)
            await AnswerDialog.Show(this, model, Talking ? Writing.Told(App.Talker.Current) : App.Listener.Current.Text, !Talking);
    }

    private void OnClear(object sender, RoutedEventArgs e) => App.Listener.Clear();

    private void OnTune(object sender, RoutedEventArgs e)
    {
        Tuning.Visibility = Tune.IsChecked == true ? Visibility.Visible : Visibility.Collapsed;
        Place();
    }

    private static void Change(Func<DecoderSettings, DecoderSettings> patch) => App.Store.Change(x => x with { Decoder = patch(x.Decoder) });

    private void ShowTuning()
    {
        filling = true;
        var now = App.Store.Current.Decoder;
        Sensitivity.Value = now.Sensitivity;
        Noise.SelectedItem = now.Noise;
        Fixed.IsOn = now.Hz != null;
        if (now.Hz is { } hz) Hz.Value = hz;
        Within.Value = now.Within;
        Hz.Visibility = now.Hz != null ? Visibility.Visible : Visibility.Collapsed;
        Within.Visibility = now.Hz != null && Talking ? Visibility.Visible : Visibility.Collapsed;
        PitchHint.Text = now.Hz == null
            ? "Follows the strongest signal. Click a signal in the picture to stay on it."
            : "Only listens to this pitch and ignores other sounds.";
        filling = false;
    }

    private void OnTuned(object sender, object e)
    {
        if (filling || Noise.SelectedItem is not Noise noise) return;
        Change(x => new DecoderSettings
        {
            Sensitivity = (int)Sensitivity.Value,
            Noise = noise,
            Hz = x.Hz == null ? null : (int)Hz.Value,
            Within = (int)Within.Value,
        });
    }

    private void OnFixed(object sender, RoutedEventArgs e)
    {
        if (filling) return;
        Change(x => x with { Hz = Fixed.IsOn ? (int)Math.Round((App.Listener.Current.Hz ?? 600) / 10) * 10 : null });
    }

    private void OnReset(object sender, RoutedEventArgs e) => Change(_ => new DecoderSettings());

    private async void OnLogged(Station station) =>
        await ContactDialog.Show(this, App.Talker.Current.DraftOf(station, App.Store.Current.Log.Call));
}

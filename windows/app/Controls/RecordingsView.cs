using Fieldcopy.Core;
using Fieldcopy.Practice;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Windows.Media.Core;
using Windows.Media.Playback;

namespace Fieldcopy.Controls;

/// <summary>Recordings of what the decoder heard, to listen to and to correct.</summary>
internal sealed partial class RecordingsView : UserControl
{
    private const string PlaySign = "\uE768", PauseSign = "\uE769", StopSign = "\uE71A";

    private readonly StackPanel all = new() { Spacing = 8 };
    private readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromMilliseconds(50) };
    private MediaPlayer? player;

    /// <summary>The recording that is loaded, and where it stops.</summary>
    private long? loaded;
    private double until;
    private bool playing;

    /// <summary>The recording that is corrected, and the line that plays.</summary>
    private long? correcting;
    private int line = -1;

    /// <summary>What is shown, to only make it again when it changed.</summary>
    private (IReadOnlyList<Recording>? All, long? Correcting, bool Ready) shown;

    /// <summary>Shows where it is and whether it plays.</summary>
    private readonly List<Action> follow = [];
    private readonly List<TextBox> lines = [];

    public RecordingsView()
    {
        Content = all;
        timer.Tick += (_, _) => Follow();
        App.Recordings.Changed += new Refresh(DispatcherQueue, Show).Ask;
        Loaded += (_, _) => Show();
        Show();
    }

    private static string Clock(double seconds) => $"{(int)seconds / 60}:{(int)seconds % 60:00}";

    private double At => player?.PlaybackSession.Position.TotalSeconds ?? 0;

    private void Play(Recording recording, double? from = null, double? to = null)
    {
        if (loaded != recording.Id)
        {
            Close();
            player = new MediaPlayer { Source = MediaSource.CreateFromUri(new Uri(recording.File)) };
            player.CommandManager.IsEnabled = false;
            player.MediaEnded += (_, _) => DispatcherQueue.TryEnqueue(() =>
            {
                Pause();
                Seek(0);
            });
            player.MediaFailed += (_, _) => DispatcherQueue.TryEnqueue(Pause);
            loaded = recording.Id;
        }
        if (from is { } at) Seek(at);
        until = to ?? double.MaxValue;
        player!.Play();
        playing = true;
        timer.Start();
        Follow();
    }

    private void Seek(double to)
    {
        if (player != null) player.PlaybackSession.Position = TimeSpan.FromSeconds(to);
    }

    public void Pause()
    {
        player?.Pause();
        playing = false;
        timer.Stop();
        foreach (var x in follow) x();
    }

    private void Close()
    {
        Pause();
        player?.Dispose();
        (player, loaded) = (null, null);
    }

    private void Follow()
    {
        if (playing && At >= until) Pause();
        else
            foreach (var x in follow) x();
    }

    private void Show()
    {
        var recordings = App.Recordings.All;
        var opened = recordings?.FirstOrDefault(x => x.Id == correcting);
        var now = (opened != null ? null : recordings, opened?.Id, opened?.Passages != null);
        if (shown == now && all.Children.Count > 0) return;
        shown = now;
        all.Children.Clear();
        follow.Clear();
        lines.Clear();
        if (opened != null) ShowLines(opened);
        else if (recordings is { Count: 0 }) all.Children.Add(Ui.Text("No recordings yet. You can record while the decoder is listening.", ink: Ink.Quiet));
        else
            foreach (var x in recordings ?? []) all.Children.Add(Ui.Card(Item(x)));
    }

    private static string Time(Recording x) => $"{Utc.ShowDay(x.Id)}, {Utc.Clock(x.Id)} UTC";

    private static void Sign(Button button, string glyph, string name)
    {
        var icon = (FontIcon)button.Content;
        if (icon.Glyph == glyph) return;
        icon.Glyph = glyph;
        AutomationProperties.SetName(button, name);
        ToolTipService.SetToolTip(button, name);
    }

    private StackPanel Item(Recording x)
    {
        var details = $"{Clock(x.Seconds)}, {x.Size / 1e6:0.0} MB" + (x.Checked > 0 ? $", {x.Checked} of {x.Passages!.Count} lines checked" : "");
        var play = Ui.IconButton(PlaySign, "Play", () =>
        {
            if (loaded == x.Id && playing) Pause();
            else Play(x);
        });
        var moving = false;
        var place = new Slider { Maximum = Math.Max(0.1, x.Seconds), StepFrequency = 0.1, VerticalAlignment = VerticalAlignment.Center, IsThumbToolTipEnabled = false };
        AutomationProperties.SetName(place, "Position");
        var clock = Ui.Text("0:00", ink: Ink.Quiet);
        clock.VerticalAlignment = VerticalAlignment.Center;
        place.ValueChanged += (_, e) =>
        {
            if (!moving) Seek(e.NewValue);
            clock.Text = Clock(e.NewValue);
        };
        var row = Ui.Beside(12, place, clock);
        follow.Add(() =>
        {
            var own = loaded == x.Id;
            row.Visibility = own ? Visibility.Visible : Visibility.Collapsed;
            Sign(play, own && playing ? PauseSign : PlaySign, own && playing ? "Pause" : "Play");
            if (!own) return;
            moving = true;
            place.Value = At;
            moving = false;
        });
        follow[^1]();
        var failed = Ui.Text("", "Caption", Ink.Wrong);
        failed.Visibility = Visibility.Collapsed;
        return Ui.Stack(
            4,
            Ui.Beside(
                4,
                Ui.Stack(0, Ui.Text(Time(x), "BodyStrong"), Ui.Hint(details)),
                play,
                Ui.Button("Correct text", () =>
                {
                    Close();
                    correcting = x.Id;
                    App.Recordings.Split(x);
                    Show();
                }),
                Ui.IconButton("\uE74E", "Save", async () =>
                {
                    if (await Dialogs.Save(x.Name, "Recording", path => Recordings.Write(x, path)) != false) return;
                    (failed.Text, failed.Visibility) = ("The file couldn't be saved.", Visibility.Visible);
                }),
                Ui.IconButton("\uE74D", "Delete", async () =>
                {
                    if (!await Dialogs.Ask(this, "Delete recording?", "This deletes the recording and its text. You can't undo this.", "Delete")) return;
                    if (loaded == x.Id) Close();
                    App.Recordings.Delete(x.Id);
                })),
            row,
            failed);
    }

    /// <summary>A recording a line at a time, with the text of each to correct.</summary>
    private void ShowLines(Recording x)
    {
        var back = Ui.IconButton("\uE72B", "Back to recordings", () =>
        {
            Close();
            (correcting, line) = (null, -1);
            Show();
        });
        var title = Ui.Row(12, back, Ui.Stack(0, Ui.Heading("Correct text"), Ui.Hint(Time(x))));
        title.Margin = new Thickness(0, 0, 0, 8);
        all.Children.Add(title);
        if (x.Passages is not { } passages) return;
        if (passages.Count == 0) all.Children.Add(Ui.Text("No text was decoded in this recording.", ink: Ink.Quiet));
        for (var i = 0; i < passages.Count; i++) all.Children.Add(Line(x, passages[i], i));
    }

    private Grid Line(Recording x, Passage first, int i)
    {
        var (passage, at) = (first, Clock(first.From));
        void PlayLine(int which)
        {
            line = which;
            Play(x, x.Passages![which].From, x.Passages[which].To);
        }
        var play = Ui.IconButton(PlaySign, $"Play {at}", () =>
        {
            if (playing && line == i) Pause();
            else PlayLine(i);
        });
        follow.Add(() => Sign(play, playing && line == i ? StopSign : PlaySign, playing && line == i ? $"Stop {at}" : $"Play {at}"));
        var right = new CheckBox { Content = "Correct", IsChecked = passage.Checked, MinWidth = 0, VerticalAlignment = VerticalAlignment.Center };
        AutomationProperties.SetName(right, $"Correct {at}");
        var box = new TextBox
        {
            Text = passage.Text, CharacterCasing = CharacterCasing.Upper, IsSpellCheckEnabled = false, TextWrapping = TextWrapping.Wrap,
            FontFamily = (FontFamily)Application.Current.Resources["CopyFont"], FontSize = 16,
        };
        AutomationProperties.SetName(box, $"Text at {at}");
        lines.Add(box);
        void Change(Passage next)
        {
            if (next == passage) return;
            passage = next;
            right.IsChecked = next.Checked;
            App.Recordings.Correct(x.Id, i, next);
        }
        box.TextChanged += (_, _) =>
        {
            if (box.Text != passage.Text) Change(passage with { Text = box.Text, Checked = true });
        };
        right.Click += (_, _) => Change(passage with { Checked = right.IsChecked == true });
        box.PreviewKeyDown += (_, e) =>
        {
            if (e.Key != Windows.System.VirtualKey.Enter) return;
            e.Handled = true;
            Change(passage with { Checked = true });
            if (i + 1 >= lines.Count) return;
            lines[i + 1].Focus(FocusState.Keyboard);
            PlayLine(i + 1);
        };
        var grid = new Grid { ColumnSpacing = 8 };
        foreach (var width in new[] { GridLength.Auto, new GridLength(1, GridUnitType.Star), GridLength.Auto }) grid.ColumnDefinitions.Add(new() { Width = width });
        foreach (var (part, column) in new (FrameworkElement, int)[] { (play, 0), (box, 1), (right, 2) })
        {
            Grid.SetColumn(part, column);
            grid.Children.Add(part);
        }
        return grid;
    }
}

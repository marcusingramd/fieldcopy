using System.Diagnostics;
using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace Fieldcopy.Practice;

internal sealed partial class FallingView : Exercise
{
    private readonly Canvas field = new();
    private readonly Border ground = new() { Height = 2 };
    private readonly Dictionary<int, (Button Button, string Look)> drawn = [];
    private FallingGame? game;
    private Keypad? pad;
    private bool paused;

    /// <summary>The signal that is playing.</summary>
    private int? playing;
    private long last;
    private string shownBar = "";

    public FallingView(Action<Exercise?> go) : base(go)
    {
        field.SizeChanged += (_, e) => field.Clip = new RectangleGeometry { Rect = new(0, 0, e.NewSize.Width, e.NewSize.Height) };
        Loaded += (_, _) => CompositionTarget.Rendering += OnFrame;
        Unloaded += (_, _) => CompositionTarget.Rendering -= OnFrame;
    }

    private bool Playing => game is { Over: false } && !paused;

    private void Hear(Falling signal)
    {
        if (Sound.Silent) return;
        playing = signal.Id;
        App.Speaker.Play($"{signal.Char}", Sound, () => playing = null);
    }

    private void Quiet()
    {
        App.Speaker.Stop();
        playing = null;
    }

    private void Begin()
    {
        paused = false;
        drawn.Clear();
        field.Children.Clear();
        game = new FallingGame(App.Study, () => Sound, Hear);
        pad = new Keypad([.. game.Pool], Respond);
        last = Stopwatch.GetTimestamp();
        Show();
    }

    private void Resume()
    {
        paused = false;
        last = Stopwatch.GetTimestamp();
        Show();
    }

    protected override void OnPause()
    {
        if (!Playing) return;
        Quiet();
        paused = true;
        Show();
    }

    private void Respond(char c)
    {
        if (Playing && game!.Respond(c) is { } hit && hit.Id == playing) Quiet();
    }

    protected override void OnEnter()
    {
        if (game == null || game.Over) Begin();
        else if (paused) Resume();
    }

    protected override void OnSpace()
    {
        if (Playing && game!.Lowest() is { } signal) Hear(signal);
    }

    protected override bool OnChar(char c)
    {
        if (!Playing) return false;
        if (game!.Pool.Contains(c)) Respond(c);
        return true;
    }

    private void OnFrame(object? sender, object e)
    {
        if (!Playing) return;
        var now = Stopwatch.GetTimestamp();
        game!.Tick(Math.Min(Stopwatch.GetElapsedTime(last, now).TotalSeconds, 0.05));
        last = now;
        if (game.Over)
        {
            Quiet();
            App.Study.Change(x => x with { Points = x.Points with { Falling = Points.Best(x.Points.Falling, game.Points) } });
            Show();
            return;
        }
        Draw();
    }

    private void Draw()
    {
        foreach (var id in drawn.Keys.Except(game!.Signals.Select(x => x.Id)).ToList())
        {
            field.Children.Remove(drawn[id].Button);
            drawn.Remove(id);
        }
        foreach (var signal in game.Signals)
        {
            var look = $"{signal.State}{signal.Id == playing}{Sound.Silent}";
            if (!drawn.TryGetValue(signal.Id, out var at))
            {
                at = (Ui.Button("", () =>
                {
                    if (game.Signals.FirstOrDefault(x => x.Id == signal.Id) is { State: Fall.Falling } now) Hear(now);
                }), "");
                (at.Button.MinWidth, at.Button.Height, at.Button.IsTabStop) = (64, 48, false);
                field.Children.Add(at.Button);
            }
            if (at.Look != look)
            {
                var falling = signal.State == Fall.Falling;
                var ink = signal.State == Fall.Caught ? Ink.Right : signal.State == Fall.Landed ? Ink.Wrong : signal.Id == playing ? Ink.Accent : Ink.Normal;
                var row = Ui.Row(10);
                if (!falling) row.Children.Add(Ui.Text($"{signal.Char}", "Subtitle", ink));
                if (Sound.Silent || !falling) row.Children.Add(Ui.Dashes(Morse.CodeOf(signal.Char), 6, ink));
                else
                {
                    var sound = Ui.Text("\uE767", "BodyStrong", ink);
                    sound.FontFamily = (FontFamily)Application.Current.Resources["SymbolThemeFontFamily"];
                    row.Children.Add(sound);
                }
                at.Button.Content = row;
                AutomationProperties.SetName(at.Button, falling ? "Signal" : $"{signal.Char}");
                at.Look = look;
            }
            drawn[signal.Id] = at;
            // Its own size counts, so that it stays inside at both ends.
            Canvas.SetLeft(at.Button, Math.Max(0, field.ActualWidth - at.Button.ActualWidth) * signal.X);
            Canvas.SetTop(at.Button, Math.Max(0, field.ActualHeight - 48) * signal.Y);
        }
        ShowBar();
    }

    private void ShowBar()
    {
        var text = $"{(Sound.Silent ? $"Caught {game!.Caught}" : $"Score {Math.Floor(game!.Points + 0.5)}")}|Lives {game.Lives}|{game.Hurt}{paused}";
        if (text == shownBar) return;
        shownBar = text;
        var parts = text.Split('|');
        var pause = Ui.IconButton("\uE769", "Pause", OnPause);
        pause.Visibility = paused ? Visibility.Collapsed : Visibility.Visible;
        var score = Ui.Row(24, Ui.Text(parts[0]), Ui.Text(parts[1], "Body", game.Hurt ? Ink.Wrong : Ink.Normal));
        (score.HorizontalAlignment, score.VerticalAlignment) = (HorizontalAlignment.Center, VerticalAlignment.Center);
        Bar(Ui.Beside(8, score, pause));
        ground.Child = Ui.Fill(game.Hurt ? Ink.Wrong : Ink.Faint);
    }

    protected override void Show()
    {
        shownBar = "";
        if (game == null)
        {
            Start("Falling signals",
                "Type each character before its signal reaches the bottom. You lose a life if you miss one or press the wrong key."
                    + (Sound.Silent ? "" : " Click a signal to hear it again."),
                [("Best score", Ui.Score(Progress.Points.Falling)), ("Characters", $"{Progress.Known().Count}"), ("Mastered", $"{Progress.Mastered}")],
                Begin, null, Sound.Silent ? null : new SpeedOptions());
            return;
        }
        if (game.Over)
        {
            Bar(null);
            var points = (int)Math.Floor(game.Points + 0.5);
            var silent = points == 0 && Sound.Silent;
            Fill(Stage(
                Ui.Big(silent ? $"{game.Caught}" : $"{points}"),
                Ui.Text(silent ? "Caught" : "Points", "Subtitle"),
                Ui.Hint(silent ? "No points in silent mode" : $"{game.Caught} caught, {game.Pool.Count} characters, {Sound.EffectiveWpm} WPM"),
                silent ? null : Ui.Hint($"Best {Math.Max(points, Progress.Points.Falling)}"),
                Missed([.. game.Missed.Select(x => $"{x}")]),
                Ui.Buttons(Ui.Button("Change", () =>
                {
                    game = null;
                    Show();
                }), Ui.Button("Play again", Begin, true))));
            return;
        }
        ShowBar();
        if (paused)
        {
            Fill(Stage(Ui.Text("Paused", "Title"), Ui.Buttons(Ui.Button("Resume", Resume, true))));
            return;
        }
        foreach (var x in new FrameworkElement[] { field, ground, pad! }) (x.Parent as Panel)?.Children.Remove(x);
        var card = Ui.Card(field, 0);
        card.RowDefinitions.Add(new RowDefinition());
        card.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        Grid.SetRow(ground, 1);
        card.Children.Add(ground);
        pad!.Ready = true;
        var foot = new Grid();
        foot.Children.Add(pad);
        Fill(card, foot);
    }
}

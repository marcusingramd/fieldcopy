using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Practice;

/// <summary>Words that are typed after they were heard.</summary>
internal abstract partial class TypingView(Action<Exercise?> go) : Exercise(go)
{
    private Keypad? pad;

    /// <summary>Null on the page before it.</summary>
    protected abstract Typing? Now { get; }

    /// <summary>What can be typed.</summary>
    protected IReadOnlyList<char> Pool { get; set; } = [];

    protected abstract void Submit();
    protected abstract void Replay();
    protected abstract void Advance();

    protected override void OnDelete()
    {
        Now?.Remove();
        Show();
    }

    protected override bool OnChar(char c)
    {
        if (Now?.Word == null) return false;
        if (Pool.Contains(c)) Add(c);
        return true;
    }

    private void Add(char c)
    {
        Now!.Add(c);
        Show();
    }

    /// <summary>The word as it was typed, or once it was handed in, which of its characters were missed.</summary>
    protected void ShowWord(Typing round, bool shown, UIElement listen, string enter, bool canEnter, string? above = null)
    {
        var word = round.Word!;
        var copied = round.Wrong ? Copying.Compare(word, round.Typed) : null;
        Ink InkOf(int i) => !round.Submitted ? Ink.Normal : round.Correct ? Ink.Right : copied?[i] == false ? Ink.Wrong : Ink.Normal;
        var signals = new Wrap { Gap = 28, RowGap = 16, HorizontalAlignment = HorizontalAlignment.Center };
        if (shown || round.Submitted)
            for (var i = 0; i < word.Length; i++) signals.Children.Add(Ui.Dashes(Morse.CodeOf(word[i]), 9, InkOf(i)));
        var letters = Ui.Row(0);
        letters.HorizontalAlignment = HorizontalAlignment.Center;
        var text = round.Submitted ? word : round.Typed;
        for (var i = 0; i < text.Length; i++)
        {
            var letter = Ui.Text($"{text[i]}", "TitleLarge", InkOf(i));
            letter.FontFamily = (Microsoft.UI.Xaml.Media.FontFamily)Application.Current.Resources["CopyFont"];
            letters.Children.Add(letter);
        }
        var line = Ui.Fill(Ink.Faint);
        line.Height = 2;
        var typed = Ui.Stack(4, Hold(56, letters), line);
        (typed.MinWidth, typed.HorizontalAlignment) = (280, HorizontalAlignment.Center);
        Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(typed, text);
        Say(typed);
        var stage = Stage(
            above == null ? null : Ui.Text(above, "Subtitle"),
            Hold(112, shown || round.Submitted ? signals : listen),
            typed,
            Mistake(round.Wrong && round.Typed.Length > 0 ? $"You typed {round.Typed}" : null),
            Hold(36, !round.Wrong ? null : Ui.Buttons(Sound.Silent ? null : Ui.Button("Replay", Replay), Ui.Button("Continue", Advance, true))));
        if (pad?.Pool != Pool) pad = new Keypad(Pool, Add);
        pad.Ready = !round.Submitted;
        (pad.Parent as StackPanel)?.Children.Remove(pad);
        var delete = Ui.IconButton("\uE750", "Delete", OnDelete);
        delete.IsEnabled = !round.Submitted && round.Typed.Length > 0;
        var hand = Ui.Button(enter, Submit, true);
        hand.IsEnabled = canEnter;
        Fill(stage, Ui.Stack(8, pad, Ui.Buttons(delete, hand)));
    }
}

internal sealed partial class CopyView(Action<Exercise?> go) : TypingView(go)
{
    private CopyKind kind;
    private CopyRound? round;
    private bool shortened;

    protected override Typing? Now => round;

    private static int Best(CopyKind kind) => kind == CopyKind.Words ? Progress.Points.Words : Progress.Points.Callsigns;

    private void Begin()
    {
        shortened = false;
        round = new CopyRound(kind, Progress, Sound.EffectiveWpm);
        Pool = PoolOf(Progress);
        Next();
    }

    public static IReadOnlyList<char> PoolOf(Progress progress) => progress.Known();

    private void Next()
    {
        if (round!.Word != null)
        {
            if (Sound.Silent) round.Shown();
            Replay();
        }
        else App.Study.Change(x => x with
        {
            Points = round.Kind == CopyKind.Words
                ? x.Points with { Words = Points.Best(x.Points.Words, round.Points) }
                : x.Points with { Callsigns = Points.Best(x.Points.Callsigns, round.Points) },
        });
        Show();
    }

    protected override void Replay()
    {
        if (round?.Word is { } word) App.Speaker.Play(word, Sound);
    }

    private void HearAgain()
    {
        round?.HearAgain();
        Replay();
    }

    protected override void Advance()
    {
        round!.Advance();
        Next();
    }

    protected override void Submit()
    {
        if (round?.Submit(Sound.Silent) is not { } patch) return;
        App.Study.Change(patch);
        if (round.Wrong) Replay();
        else App.Speaker.Stop();
        if (round.Correct) Wait(1, Advance);
        Show();
    }

    protected override void OnEnter()
    {
        if (round?.Word == null) Begin();
        else if (round.Wrong) Advance();
        else Submit();
    }

    protected override void OnSpace()
    {
        if (round is { Correct: false }) HearAgain();
    }

    protected override void OnSilent()
    {
        if (Sound.Silent) round?.Shown();
        Show();
    }

    private void Change()
    {
        round = null;
        Show();
    }

    protected override void Show()
    {
        if (round == null)
        {
            var callsigns = Copying.CanCopyCallsigns(Progress);
            Start("Word copy",
                $"{(Sound.Silent ? "Read" : "Listen to")} each {(kind == CopyKind.Words ? "word" : "callsign")}, type it, then press Enter."
                    + (callsigns ? "" : " Learn a number to unlock callsigns."),
                [("Best words", Ui.Score(Best(CopyKind.Words))), ("Best callsigns", Ui.Score(Best(CopyKind.Callsigns))), ("Characters", $"{Copying.CharactersIn(Progress, kind)}")],
                Begin,
                Ui.Choice([(CopyKind.Words, "Words"), (CopyKind.Callsigns, "Callsigns")], kind, x =>
                {
                    kind = x;
                    Show();
                }, x => x == CopyKind.Words || callsigns),
                Sound.Silent ? null : new SpeedOptions());
            return;
        }
        if (round.Word == null)
        {
            ShowResult(round);
            return;
        }
        Bar(round.Results.Count, Copying.Round);
        ShowWord(round, Sound.Silent, Listen(HearAgain), "Enter", !round.Submitted && round.Typed.Length > 0);
    }

    private void ShowResult(CopyRound done)
    {
        Bar(null);
        var points = (int)Math.Floor(done.Points + 0.5);
        // Farnsworth: once words are copied well, bring the gaps closer to normal.
        var closer = Math.Min(Sound.Wpm, Sound.EffectiveWpm + 2);
        var read = done.Results.All(x => x.Read);
        UIElement? shorten = shortened ? Ui.Hint($"Overall speed is now {Sound.EffectiveWpm} WPM.") : null;
        if (!shortened && done.Right >= 9 && Sound.EffectiveWpm < Sound.Wpm && !Sound.Silent)
        {
            shorten = Ui.Buttons(Ui.Button($"Shorten the gaps ({Sound.EffectiveWpm} to {closer} WPM)", () =>
            {
                App.Store.Change(x => x with { Sound = x.Sound with { EffectiveWpm = closer } });
                shortened = true;
                Show();
            }));
        }
        Fill(Stage(
            Ui.Big(read ? $"{done.Right}/{Copying.Round}" : $"{points}"),
            read ? Ui.Hint("No points in silent mode") : Ui.Text("Points", "Subtitle"),
            read ? null : Ui.Hint($"{done.Right} of {Copying.Round} {(done.Kind == CopyKind.Words ? "words" : "callsigns")}, {done.Characters} characters, {done.Wpm} WPM"),
            read ? null : Ui.Hint($"Best {Math.Max(points, Best(done.Kind))}"),
            Missed([.. done.Results.Where(x => !x.Correct).Select(x => x.Word)]),
            shorten,
            Ui.Buttons(Ui.Button("Change", Change), Ui.Button("Play again", Begin, true))));
    }
}

internal sealed partial class SpeedView(Action<Exercise?> go) : TypingView(go)
{
    private SpeedRound? round;

    /// <summary>The starting speed, if changed from the suggested one.</summary>
    private int? chosen;

    protected override Typing? Now => round;

    private int First => chosen ?? Copying.StartSpeed(Progress.Speed.Wpm, Sound.EffectiveWpm);

    private void Begin()
    {
        if (Sound.Silent)
        {
            App.Store.Change(x => x with { Sound = x.Sound with { Silent = false } });
            return;
        }
        round = new SpeedRound(Progress, First);
        Pool = CopyView.PoolOf(Progress);
        Next();
    }

    private void Next()
    {
        if (round!.Word != null) Replay();
        else App.Study.Change(x => x with { Speed = Copying.Better(x.Speed, new BestSpeed(round.Reached, round.Characters)) });
        Show();
    }

    protected override void Replay()
    {
        if (round?.Word is { } word) App.Speaker.Play(word, Sound.AtSpeed(round.Speed));
    }

    protected override void Advance()
    {
        round!.Advance();
        Next();
    }

    protected override void Submit()
    {
        if (round?.Submit(false) is not { } patch) return;
        App.Speaker.Stop();
        App.Study.Change(patch);
        if (round.Correct) Wait(0.9, Advance);
        Show();
    }

    protected override void OnEnter()
    {
        if (round?.Word == null) Begin();
        else if (round.Wrong) Advance();
        else Submit();
    }

    protected override void OnSpace()
    {
        if (round?.Wrong == true) Replay();
    }

    /// <summary>Speed can only be measured by ear, so silent mode ends the round.</summary>
    protected override void OnSilent()
    {
        if (Sound.Silent)
        {
            Cancel();
            round = null;
        }
        Show();
    }

    protected override void Show()
    {
        if (round == null)
        {
            var speed = new Slider { Minimum = Copying.Slowest, Maximum = Copying.Fastest, Value = First, Header = $"Starting speed: {First} WPM" };
            speed.ValueChanged += (_, e) =>
            {
                chosen = (int)e.NewValue;
                speed.Header = $"Starting speed: {chosen} WPM";
            };
            Start("Speed",
                Sound.Silent ? "Speed practice needs sound."
                    : "You hear each word once. Type it, then press Enter. Words get faster when you are right and slower when you miss.",
                [("Best WPM", Ui.Score(Progress.Speed.Wpm)), ("Usual WPM", $"{Sound.EffectiveWpm}"), ("Characters", $"{Copying.CharactersIn(Progress, CopyKind.Words)}")],
                Begin, null, Sound.Silent ? null : speed, Sound.Silent ? "Turn off silent mode" : "Start");
            return;
        }
        if (round.Word == null)
        {
            Bar(null);
            var reached = round.Reached;
            var inUse = Sound.EffectiveWpm == reached;
            var use = Ui.Button(inUse ? $"Everything now plays at {reached} WPM" : $"Use {reached} WPM everywhere", () =>
            {
                App.Store.Change(x => x with { Sound = x.Sound.AtSpeed(reached) });
                Show();
            });
            use.IsEnabled = !inUse;
            Fill(Stage(
                Ui.Big($"{reached}"),
                Ui.Text("WPM", "Subtitle"),
                Ui.Hint($"{round.Answers.Count(x => x)} of {Copying.SpeedRound} words, {round.Characters} characters"),
                Ui.Hint($"Best {Progress.Speed}"),
                Ui.Buttons(use),
                Ui.Buttons(Ui.Button("Change", () =>
                {
                    round = null;
                    Show();
                }), Ui.Button("Play again", Begin, true))));
            return;
        }
        Bar(round.Answers.Count, Copying.SpeedRound);
        ShowWord(round, false, new FontIcon { Glyph = "\uE767", FontSize = 56 }, round.Typed.Length == 0 && !round.Submitted ? "Skip" : "Enter", !round.Submitted, $"{round.Speed} WPM");
    }
}

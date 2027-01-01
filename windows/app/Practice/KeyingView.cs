using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;

namespace Fieldcopy.Practice;

/// <summary>Sending characters and words that are shown, or anything at all.</summary>
internal sealed partial class KeyingView(Action<Exercise?> go) : Exercise(go)
{
    private static readonly (KeyingMode Mode, string Label, string Text)[] Modes =
    [
        (KeyingMode.Characters, "Characters", "Key each character shown."),
        (KeyingMode.Words, "Words", "Key each word shown, pausing between letters."),
        (KeyingMode.Free, "Free", "Key anything you like and see it as text. Prosigns are recognized too."),
    ];

    private KeyingMode mode;
    private KeyingRound? round;
    private Key? key;
    private Grid? pads;

    private static int Best(KeyingMode mode) => mode == KeyingMode.Words ? Progress.Points.KeyedWords : Progress.Points.KeyedCharacters;

    private void Begin()
    {
        key?.Dispose();
        round = new KeyingRound(mode, Progress, () => Keying);
        round.Changed += OnRound;
        key = new Key(round);
        pads = key.Pads(112);
        Show();
    }

    private void OnRound()
    {
        if (round!.Complete)
        {
            var now = round;
            Wait(0.5, () =>
            {
                if (now != round || !now.Complete) return;
                now.Advance();
                if (now.Over) Finish(now);
                Show();
            });
        }
        Show();
    }

    private void Finish(KeyingRound done)
    {
        key?.Close();
        App.Study.Change(x => x with
        {
            Points = done.Mode == KeyingMode.Words
                ? x.Points with { KeyedWords = Math.Max(x.Points.KeyedWords, done.Points) }
                : x.Points with { KeyedCharacters = Math.Max(x.Points.KeyedCharacters, done.Points) },
        });
    }

    protected override void OnPause() => key?.Close();

    protected override bool OnKey(KeyRoutedEventArgs e, bool down) => round is { Over: false } && key!.On(e, down);

    private void Change()
    {
        key?.Dispose();
        (key, round) = (null, null);
        Show();
    }

    protected override void Show()
    {
        if (round == null)
        {
            Start("Keying", Modes.First(x => x.Mode == mode).Text,
                [("Best characters", Ui.Score(Best(KeyingMode.Characters))), ("Best words", Ui.Score(Best(KeyingMode.Words))),
                    ("Characters", $"{(mode == KeyingMode.Words ? Copying.CharactersIn(Progress, CopyKind.Words) : Progress.Known().Count)}")],
                Begin,
                Ui.Choice(Modes.Select(x => (x.Mode, x.Label)), mode, x =>
                {
                    mode = x;
                    Show();
                }),
                new KeyOptions());
            return;
        }
        if (round.Over)
        {
            Bar(null);
            Fill(Stage(
                Ui.Big($"{round.Points}"),
                Ui.Text("Points", "Subtitle"),
                Ui.Hint($"{round.Percent}% correct, {round.Characters} characters, {Keying.Wpm} WPM"),
                Ui.Hint($"Best {Math.Max(round.Points, Best(round.Mode))}"),
                Missed(round.Missed),
                Keyed.Timing(round.Timing, round.Measured, true),
                Ui.Buttons(Ui.Button("Change", Change), Ui.Button("Play again", Begin, true))));
            return;
        }
        key!.Open();
        var free = round.Mode == KeyingMode.Free;
        if (free) Bar(null);
        else Bar(round.Index, round.Prompts.Count, round.Mistake != null);
        FrameworkElement main;
        if (free)
        {
            var line = Keyed.Line(round.Items, 26);
            line.TextAlignment = TextAlignment.Center;
            (main, line.MinHeight) = (line, 88);
            Say(line);
        }
        else main = Prompt(round);
        (pads!.Parent as Panel)?.Children.Remove(pads);
        Fill(Stage(
            main,
            Hold(28, round.Signal.Length == 0 ? null : Ui.Dashes(round.Signal, 9)),
            Hold(40, free ? Keyed.Note(round) : MistakeNote(round)),
            Keyed.Timing(round.Timing, round.Measured)), pads);
    }

    private static StackPanel Prompt(KeyingRound round)
    {
        var row = Ui.Row(0);
        var prompt = round.Prompt!;
        for (var i = 0; i < prompt.Length; i++)
            row.Children.Add(Ui.Text($"{prompt[i]}", prompt.Length > 5 ? "TitleLarge" : "Display",
                i < round.Letter ? Ink.Right : i > round.Letter ? Ink.Faint : round.Mistake != null ? Ink.Wrong : Ink.Normal));
        row.HorizontalAlignment = HorizontalAlignment.Center;
        return row;
    }

    private static StackPanel? MistakeNote(KeyingRound round)
    {
        if (round.Mistake is not { } mistake || round.Prompt is not { } prompt || round.Letter >= prompt.Length) return null;
        var target = prompt[round.Letter];
        var row = Ui.Row(12);
        if (Morse.CharOf(mistake) is { } c) row.Children.Add(Ui.Text($"You keyed {c}", "Body", Ink.Wrong));
        else if (CodeGroup.FindProsign(mistake) is { } code)
        {
            row.Children.Add(Ui.Text("You keyed", "Body", Ink.Wrong));
            row.Children.Add(Ui.Code(code.Id, "Body", Ink.Wrong));
        }
        else row.Children.Add(Ui.Text("Not a character", "Body", Ink.Wrong));
        row.Children.Add(Ui.Text($"{target} is"));
        row.Children.Add(Ui.Dashes(Morse.CodeOf(target), 6));
        return row;
    }
}

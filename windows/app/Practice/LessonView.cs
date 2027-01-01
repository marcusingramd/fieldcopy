using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Practice;

/// <summary>A level: new characters or codes are shown first, then asked for by ear.</summary>
internal sealed partial class LessonView(Action<Exercise?> go, Lesson lesson) : Exercise(go)
{
    private Keypad? pad;
    private bool begun;

    private bool Codes => lesson.Track == Track.Codes;
    private bool Waiting => lesson.Step?.Teach == true || lesson.Wrong;

    private void Replay()
    {
        if (lesson.Step is { } step) App.Speaker.Play(step.Id, Sound);
    }

    private void Advance()
    {
        lesson.Advance();
        Begin();
        Show();
    }

    private void Begin()
    {
        begun = true;
        if (lesson.Step != null) Replay();
        else App.Study.Change(x => x.Scored(lesson.Track, lesson.Level, lesson.Score));
    }

    private void Respond(string answer)
    {
        if (lesson.Respond(answer, Sound.Silent) is not { } patch) return;
        App.Study.Change(patch);
        if (lesson.Wrong) Replay();
        else if (!Codes) App.Speaker.Stop();
        // Meanings take longer to read than a letter.
        if (lesson.Correct) Wait(Codes ? 1.3 : 0.7, Advance);
        Show();
    }

    protected override void OnEnter()
    {
        if (lesson.Step == null) (lesson.HasNext ? (Action)Next : Again)();
        else if (Waiting) Advance();
    }

    protected override void OnSpace()
    {
        if (!lesson.Correct) Replay();
    }

    protected override bool OnChar(char c)
    {
        if (lesson.Step is not { } step) return false;
        if (step.Choices is { } choices)
        {
            if (c - '1' is var i && i >= 0 && i < choices.Count) Respond(choices[i]);
        }
        else if (lesson.Pool.Contains(c)) Respond($"{c}");
        return true;
    }

    private void Again() => Go(new LessonView(Go, new Lesson(lesson.Track, lesson.Level, Progress)));

    private void Next() => Go(new LessonView(Go, new Lesson(lesson.Track, lesson.Level + 1, Progress)));

    protected override void Show()
    {
        if (!begun) Begin();
        if (lesson.Step is not { } step)
        {
            ShowResult();
            return;
        }
        Bar(lesson.Position, lesson.Total, lesson.Wrong);
        var reveal = step.Teach || lesson.Answer != null;
        var ink = lesson.Correct ? Ink.Right : Ink.Normal;
        UIElement main;
        if (reveal && Codes)
        {
            var code = Ui.Code(step.Id, "Display", ink);
            code.HorizontalAlignment = HorizontalAlignment.Center;
            main = code;
        }
        else main = reveal ? Ui.Text(step.Id, "Display", ink) : Sound.Silent ? Ui.Signals(step.Id, Codes ? 10 : 14, ink) : Listen(Replay);
        var shown = Ui.Stack(12, Hold(112, main), Hold(16, reveal ? Ui.Signals(step.Id, Codes ? 8 : 14, ink) : null));
        Say(shown);
        var stage = Stage(
            shown,
            Codes ? Ui.Text(reveal ? step.Answer : " ", "Subtitle") : null,
            Mistake(lesson.Wrong ? $"You chose{(Codes ? ":" : "")} {lesson.Answer}" : null),
            Hold(36, !Waiting ? null : Ui.Buttons(Sound.Silent ? null : Ui.Button("Replay", Replay), Ui.Button(step.Teach ? "Next" : "Continue", Advance, true))));
        if (step.Choices is { } choices) Fill(stage, Choices(choices));
        else if (Codes) Fill(stage, new Border { Height = 136 });
        else
        {
            pad ??= new Keypad(lesson.Pool, c => Respond($"{c}"));
            (pad.Ready, pad.IsHitTestVisible) = (lesson.Answer == null && !step.Teach, !step.Teach);
            (pad.Parent as Grid)?.Children.Remove(pad);
            Fill(stage, pad);
        }
    }

    private Wrap Choices(IReadOnlyList<string> choices)
    {
        var all = new Wrap { Gap = 8, RowGap = 8, Least = 280, MaxWidth = 720 };
        foreach (var choice in choices)
        {
            var button = Ui.Button("", () => Respond(choice));
            button.Content = new TextBlock { Text = choice, TextWrapping = TextWrapping.Wrap, TextAlignment = TextAlignment.Center };
            (button.Height, button.HorizontalAlignment) = (64, HorizontalAlignment.Stretch);
            Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(button, choice);
            all.Children.Add(button);
        }
        return all;
    }

    private void ShowResult()
    {
        Bar(null);
        UIElement? missed = Missed(lesson.Missed);
        if (Codes && lesson.Missed.Count > 0)
        {
            var row = Ui.Row(12, Ui.Hint("Missed:"));
            foreach (var id in lesson.Missed.Take(6)) row.Children.Add(Ui.Code(id));
            row.HorizontalAlignment = HorizontalAlignment.Center;
            missed = row;
        }
        var again = Ui.Button(lesson.Passed ? "Repeat" : "Try again", Again, !lesson.HasNext);
        Fill(Stage(
            Ui.Big($"{Math.Round(lesson.Score * 100)}%"),
            Ui.Text(lesson.Passed ? $"{lesson.Name} passed" : $"{Progress.Pass * 100:0}% to pass", "Subtitle"),
            missed,
            Ui.Buttons(again, lesson.HasNext ? Ui.Button("Next level", Next, true) : null)));
    }
}

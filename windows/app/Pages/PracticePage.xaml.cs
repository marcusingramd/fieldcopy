using Fieldcopy.Core;
using Fieldcopy.Practice;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Pages;

/// <summary>Levels to learn from, activities, and every signal to look up.</summary>
public sealed partial class PracticePage : Page
{
    private enum Part { Learn, Practice, Reference }

    private Part? part;
    private bool codes;

    public PracticePage()
    {
        InitializeComponent();
        foreach (var x in Enum.GetValues<Part>()) Parts.Items.Add(new SelectorBarItem { Text = $"{x}", Tag = x });
        App.Study.Changed += () =>
        {
            if (Host.Content == null) Show();
        };
        App.Store.Changed += _ => Silent.IsChecked = App.Store.Current.Sound.Silent;
        Silent.IsChecked = App.Store.Current.Sound.Silent;
        Unloaded += (_, _) => App.Speaker.Stop();
        Show();
    }

    private void OnSilent(object sender, RoutedEventArgs e)
    {
        App.Speaker.Stop();
        App.Store.Change(x => x with { Sound = x.Sound with { Silent = Silent.IsChecked == true } });
    }

    private void OnPart(SelectorBar sender, SelectorBarSelectionChangedEventArgs e)
    {
        if (sender.SelectedItem?.Tag is not Part now || now == part) return;
        part = now;
        Show();
    }

    /// <summary>Opens a level or activity, or with null goes back to the list.</summary>
    private void Open(Exercise? exercise)
    {
        Host.Content = exercise;
        Home.Visibility = exercise == null ? Visibility.Visible : Visibility.Collapsed;
        if (exercise == null) Show();
    }

    private void Show()
    {
        var experience = App.Study.Current.Experience;
        Parts.Visibility = experience == null ? Visibility.Collapsed : Visibility.Visible;
        if (experience == null)
        {
            View.Content = Welcome();
            return;
        }
        // The levels, or for those who know them, the activities.
        part ??= experience == Experience.New ? Part.Learn : Part.Practice;
        Parts.SelectedItem = Parts.Items[(int)part];
        if (part == Part.Reference && View.Content is Reference) return;
        var at = View.VerticalOffset;
        View.Content = part switch { Part.Learn => Learn(), Part.Practice => Activities(), _ => new Reference() };
        View.UpdateLayout();
        View.ChangeView(null, at, null, true);
    }

    /// <summary>Asked once.</summary>
    private static StackPanel Welcome()
    {
        static void Answer(Experience x) => App.Study.Change(y => y with { Experience = x });
        var title = Ui.Text("How much Morse code do you know?", "Subtitle");
        (title.HorizontalAlignment, title.Margin) = (HorizontalAlignment.Center, new Thickness(0, 24, 0, 12));
        var hint = Ui.Hint("You can change this later in Settings.");
        hint.HorizontalAlignment = HorizontalAlignment.Center;
        var all = Ui.Stack(8, title,
            Entry("I'm new to it", "Start with two letters and learn a few more in each level.", "\uE7BE", "", () => Answer(Experience.New)),
            Entry("I know the alphabet", "Practice with every letter and number, get faster and learn prosigns. All levels are open.", "\uEC4A", "", () => Answer(Experience.Alphabet)),
            Ui.Buttons(Ui.Button("Skip", () => Answer(Experience.Skipped))), hint);
        all.MaxWidth = 600;
        return all;
    }

    private static Button Entry(string name, string text, string glyph, string detail, Action click)
    {
        var icon = new FontIcon { Glyph = glyph, FontSize = 24, Width = 40 };
        var words = Ui.Stack(2, Ui.Text(name, "BodyStrong"), Ui.Hint(text), detail.Length == 0 ? null : Ui.Text(detail, "Caption"));
        words.VerticalAlignment = VerticalAlignment.Center;
        var row = new Grid { ColumnSpacing = 12 };
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        row.ColumnDefinitions.Add(new ColumnDefinition());
        row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var more = new FontIcon { Glyph = "\uE974", FontSize = 12 };
        Grid.SetColumn(words, 1);
        Grid.SetColumn(more, 2);
        row.Children.Add(icon);
        row.Children.Add(words);
        row.Children.Add(more);
        var button = Ui.Button("", click);
        (button.Content, button.Style) = (row, Ui.Style("Entry"));
        Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(button, name);
        return button;
    }

    private static string Bests(params (string Name, int Points)[] all)
    {
        var some = all.Where(x => x.Points > 0).ToList();
        return some.Count == 0 ? "" : $"Best {string.Join(", ", some.Select(x => $"{x.Name} {x.Points}"))}";
    }

    private Wrap Activities()
    {
        var (points, speed) = (App.Study.Current.Points, App.Study.Current.Speed);
        var all = new Wrap { Gap = 8, RowGap = 8, Least = 400 };
        all.Children.Add(Entry("Falling signals", "Type each character before its signal reaches the bottom. It gets faster as you go.", "\uE74B",
            points.Falling > 0 ? $"Best {points.Falling}" : "", () => Open(new FallingView(Open))));
        all.Children.Add(Entry("Word copy", "Listen to a word or callsign and type what you hear.", "\uE7F6",
            Bests(("words", points.Words), ("callsigns", points.Callsigns)), () => Open(new CopyView(Open))));
        all.Children.Add(Entry("Speed", "Copy words that speed up as you get them right, and find out how fast you can copy.", "\uEC4A",
            speed.Wpm > 0 ? $"Best {speed}" : "", () => Open(new SpeedView(Open))));
        all.Children.Add(Entry("Keying", "Send characters and words with a key or paddles, and see your timing.", "\uE815",
            Bests(("characters", points.KeyedCharacters), ("words", points.KeyedWords)), () => Open(new KeyingView(Open))));
        all.Children.Add(Entry("Contacts", "Work made-up stations: one contact, a contest or a pile-up.", "\uE8F2",
            Bests(("contact", points.Contact), ("contest", points.Contest), ("pile-up", points.Pileup)), () => Open(new ContactsView(Open))));
        return all;
    }

    private StackPanel Learn()
    {
        var progress = App.Study.Current;
        var track = codes ? Track.Codes : progress.Mode == Order.Koch ? Track.Koch : Track.Simple;
        var (count, of) = codes ? (CodeGroup.Codes.Count(progress.IsLearned), CodeGroup.Codes.Count) : (progress.Mastered, Morse.All.Length);
        var tracks = Ui.Choice([(Track.Simple, "Simple to complex"), (Track.Koch, "Koch"), (Track.Codes, "Prosigns")], track, x =>
        {
            codes = x == Track.Codes;
            if (!codes) App.Study.Change(y => y with { Mode = x == Track.Koch ? Order.Koch : Order.Simple });
            Show();
        });
        tracks.HorizontalAlignment = HorizontalAlignment.Left;
        var all = Ui.Stack(8, tracks, Ui.Hint($"{count} of {of} {(codes ? "learned" : "mastered")}"), new ProgressBar { Value = count, Maximum = of });
        if (!codes)
        {
            all.Children.Add(Ui.Fold("How to learn Morse code", Guide.HowToLearn()));
            var order = progress.Mode;
            var levels = Progress.Levels(order);
            var first = Enumerable.Range(0, levels.Count).FirstOrDefault(x => !progress.IsDone(order, x), -1);
            for (var i = 0; i < levels.Count; i++)
            {
                var name = Ui.Text(levels[i], "Subtitle");
                name.CharacterSpacing = 350;
                all.Children.Add(Level(track, i, i + 1, name, progress.IsDone(order, i), progress.IsUnlocked(order, i), progress.Scores.Of(order), i == first));
            }
            return all;
        }
        var next = Enumerable.Range(0, CodeLevel.All.Count).FirstOrDefault(x => !progress.IsCodeLevelDone(x), -1);
        for (var i = 0; i < CodeLevel.All.Count; i++)
        {
            var level = CodeLevel.All[i];
            if (level.Number == 1)
            {
                var head = Ui.Stack(2, Ui.Heading(level.Group.Name), Ui.Hint(level.Group.Text));
                head.Margin = new Thickness(0, 16, 0, 0);
                all.Children.Add(head);
            }
            var ids = new Wrap { Gap = 16, RowGap = 2, VerticalAlignment = VerticalAlignment.Center };
            foreach (var code in level.Items) ids.Children.Add(Ui.Code(code.Id));
            all.Children.Add(Level(track, i, level.Number, ids, progress.IsCodeLevelDone(i), progress.IsCodeLevelUnlocked(i), progress.Scores.Codes, i == next));
        }
        return all;
    }

    private Grid Level(Track track, int index, int number, FrameworkElement name, bool done, bool open, IReadOnlyDictionary<int, double> scores, bool current)
    {
        var place = Ui.Text($"{number}", "Body", Ink.Quiet);
        place.Width = 24;
        var (row, label) = (new Grid { ColumnSpacing = 12 }, done ? "Practice" : "Start");
        UIElement end;
        if (open)
        {
            var start = Ui.Button(label, () => Open(new LessonView(Open, new Lesson(track, index, App.Study.Current))), current);
            Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(start, $"{label} level {number}");
            end = start;
        }
        else
        {
            var locked = new FontIcon { Glyph = "\uE72E", FontSize = 16, Width = 96 };
            Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(locked, "Locked");
            end = locked;
        }
        var check = Ui.Text(done ? "\uE73E" : "", "Body", Ink.Right);
        check.FontFamily = (Microsoft.UI.Xaml.Media.FontFamily)Application.Current.Resources["SymbolThemeFontFamily"];
        check.Width = 20;
        if (done) Microsoft.UI.Xaml.Automation.AutomationProperties.SetName(check, "Complete");
        UIElement[] parts = [place, name, Ui.Hint(scores.TryGetValue(index, out var score) ? $"{Math.Round(score * 100)}%" : ""), check, end];
        for (var i = 0; i < parts.Length; i++)
        {
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = i == 1 ? new GridLength(1, GridUnitType.Star) : GridLength.Auto });
            ((FrameworkElement)parts[i]).VerticalAlignment = VerticalAlignment.Center;
            Grid.SetColumn((FrameworkElement)parts[i], i);
            row.Children.Add(parts[i]);
        }
        var card = Ui.Card(row);
        (card.Padding, card.MinHeight, card.Opacity) = (new Thickness(16, 8, 12, 8), 56, open ? 1 : 0.6);
        return card;
    }
}

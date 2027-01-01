using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Windows.System;

namespace Fieldcopy.Practice;

/// <summary>Contacts with stations that are made up.</summary>
internal sealed partial class ContactsView : Exercise, IKeyed
{
    /// <summary>Letters and digits.</summary>
    private const int Characters = 36;

    private enum Sending { Nobody, Them, Me }

    private QsoKind kind = QsoKind.Contact;
    private string call = App.Store.Current.Log.Call;

    /// <summary>Whether what to send is typed, what the others send is shown, and what to send next is.</summary>
    private bool typing, open, guide = true;
    private bool wrong;

    private Qso? qso;
    private List<Over> lines = [];
    private List<KeyedItem> items = [];
    private Dictionary<Field, string>[] entries = [];
    private Sending sending;
    private Key? key;
    private string signal = "";
    private bool on;
    private Action unfinished = () => { };

    /// <summary>The points, once it is over.</summary>
    private int? points;

    // These stay while a contact goes on, so that what is typed stays too.
    private StackPanel talk = new(), log = new(), help = new();
    private ScrollViewer view = new();
    private Grid signals = new();
    private TextBox? draft;
    private int logged;

    public ContactsView(Action<Exercise?> go) : base(go) => SizeChanged += (_, e) =>
    {
        if (qso != null && points == null && e.PreviousSize.Width >= 720 != e.NewSize.Width >= 720) Lay();
    };

    private static int Best(QsoKind kind) => kind == QsoKind.Contact ? Progress.Points.Contact : kind == QsoKind.Contest ? Progress.Points.Contest : Progress.Points.Pileup;

    private void Begin()
    {
        var own = call.Trim().ToUpperInvariant();
        wrong = !Contacts.IsCallsign(own);
        if (wrong)
        {
            Show();
            return;
        }
        App.Store.Change(x => x with { Log = x.Log with { Call = own } });
        key?.Dispose();
        var (first, overs) = Qso.Begin(kind, own);
        (qso, points, lines, items, sending, signal, on) = (first, null, [], [], Sending.Nobody, "", false);
        entries = [.. Enumerable.Range(0, kind.Count).Select(_ => new Dictionary<Field, string>())];
        key = typing ? null : new Key(this);
        Lay();
        Wait(0.3, () => Hear(overs));
    }

    private void Hear(IReadOnlyList<Over> overs, bool again = false)
    {
        if (overs.Count == 0) return;
        if (!again) lines.AddRange(overs);
        var slow = Math.Pow(0.85, qso!.Slower);
        sending = Sending.Them;
        void End()
        {
            sending = Sending.Nobody;
            Show();
        }
        // Shown, so there is only a moment to wait.
        if (Sound.Silent) Wait(0.6, End);
        else
        {
            Cancel();
            App.Speaker.Play([.. overs.Select(x =>
            {
                var o = qso.Others[x.From!.Value];
                return new Part(x.Text) { Hz = o.Hz, Level = o.Level, After = 0.4 + o.Late, Pace = o.Pace * Math.Max(slow, 0.75), Overall = o.Pace * slow };
            })], Sound, End);
        }
        Show();
    }

    /// <summary>The user's turn is over.</summary>
    private void Finish(string text, bool written = false)
    {
        unfinished();
        items = [];
        if (text.Length > 0 && qso is { Done: false })
        {
            if (!written) lines.Add(new Over(null, text));
            (qso, var overs) = qso.Respond(text);
            Hear(overs);
        }
        Show();
    }

    private void Send()
    {
        var text = string.Join(' ', draft!.Text.ToUpperInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (text.Length == 0 || sending == Sending.Me) return;
        draft.Text = "";
        Cancel();
        if (Sound.Silent)
        {
            Finish(text);
            return;
        }
        lines.Add(new Over(null, text));
        sending = Sending.Me;
        App.Speaker.Play(text, Sound with { Wpm = Keying.Wpm, EffectiveWpm = Keying.Wpm }, () =>
        {
            sending = Sending.Nobody;
            Finish(text, true);
        });
        Show();
    }

    /// <summary>After this long without keying it is the other station's turn.</summary>
    private void Watch()
    {
        unfinished();
        if (items.Count == 0 || on || signal.Length > 0) return;
        unfinished = App.Clock.After(Math.Max(kind.Turn, 14 * Keying.DitLength), () => Finish(KeyedItem.Text(items)));
    }

    public void OnSignal(string code, bool now)
    {
        (signal, on) = (code, now);
        // Keying breaks in on a station that is sending.
        if (on && sending != Sending.Nobody)
        {
            Cancel();
            App.Speaker.Stop();
            sending = Sending.Nobody;
            Show();
        }
        Watch();
        ShowSignal();
    }

    public void OnChar(string code, IReadOnlyList<Mark> marks)
    {
        items.Add(KeyedItem.Read(code));
        Watch();
        Show();
    }

    public void OnWord()
    {
        var text = KeyedItem.Text(items);
        if (Qso.HandsOver(text)) Finish(text);
        else if (items.Count > 0) items.Add(new KeyedItem.Char(' '));
        Watch();
    }

    public void OnLength(Length length, double seconds) { }

    public bool IsUnfinished(string code) => false;

    private bool Going => qso is { Done: false } && points == null;

    protected override bool OnKey(KeyRoutedEventArgs e, bool down) => Going && key?.On(e, down) == true;

    protected override void OnPause()
    {
        unfinished();
        key?.Close();
    }

    /// <summary>Shown from the start, or once the station has been worked.</summary>
    private bool Shows(int from) => open || qso!.Done || qso.Worked.Contains(from);

    private void End()
    {
        Cancel();
        unfinished();
        App.Speaker.Stop();
        key?.Close();
        var copied = qso!.Copied(entries) * Copying.Worth(Characters, Math.Min(Sound.Wpm, Sound.EffectiveWpm));
        var sent = typing ? 0 : qso.Sent * Copying.Worth(Characters, Keying.Wpm);
        points = Sound.Silent || open ? 0 : (int)Math.Floor(copied + sent + 0.5);
        App.Study.Change(x => x with
        {
            Points = kind == QsoKind.Contact ? x.Points with { Contact = Math.Max(x.Points.Contact, points.Value) }
                : kind == QsoKind.Contest ? x.Points with { Contest = Math.Max(x.Points.Contest, points.Value) }
                : x.Points with { Pileup = Math.Max(x.Points.Pileup, points.Value) },
        });
        Show();
    }

    private void Change()
    {
        key?.Dispose();
        (key, qso, points) = (null, null, null);
        Show();
    }

    private void ShowStart()
    {
        var own = new TextBox { Header = "Your callsign", Text = call, CharacterCasing = CharacterCasing.Upper, MaxLength = 16 };
        own.TextChanged += (_, _) => call = own.Text;
        own.KeyDown += (_, e) =>
        {
            if (e.Key == VirtualKey.Enter) Begin();
        };
        var error = Ui.Text("Enter a callsign. If you have none, make one up, such as W1ABC.", "Caption", Ink.Wrong);
        error.Visibility = wrong ? Visibility.Visible : Visibility.Collapsed;
        var with = new ComboBox { Header = "Send with", ItemsSource = new[] { "Key", "Keyboard" }, SelectedIndex = typing ? 1 : 0, HorizontalAlignment = HorizontalAlignment.Stretch };
        with.SelectionChanged += (_, _) => typing = with.SelectedIndex == 1;
        var what = new ToggleSwitch { Header = "Show what to send", IsOn = guide };
        what.Toggled += (_, _) => guide = what.IsOn;
        var theirs = new ToggleSwitch { Header = "Show what they send", IsOn = open, OnContent = "Without points", OffContent = "Off" };
        theirs.Toggled += (_, _) => open = theirs.IsOn;
        Start("Contacts", kind.Text,
            [.. QsoKind.All.Select(x => ($"Best {x.Label.ToLowerInvariant().Replace("one ", "")}", Ui.Score(Best(x))))],
            Begin,
            Ui.Choice(QsoKind.All.Select(x => (x, x.Label)), kind, x =>
            {
                kind = x;
                Show();
            }),
            Ui.Stack(16, Ui.Stack(4, own, error), with, what, theirs, Ui.Fold("Speed", new SpeedOptions()), Ui.Fold("Your key", new KeyOptions())));
    }

    /// <summary>Places the parts that stay.</summary>
    private void Lay()
    {
        talk = Ui.Stack(8);
        view = new ScrollViewer { Content = talk, Padding = new Thickness(16) };
        log = Ui.Stack(8);
        help = Ui.Stack(4);
        signals = new Grid { Height = 16 };
        logged = -1;
        var card = Ui.Card(view, 0);
        var book = Ui.Card(new ScrollViewer { Content = log, Padding = new Thickness(16, 12, 16, 16) }, 0);
        UIElement controls;
        if (typing)
        {
            var before = draft?.Text ?? "";
            draft = new TextBox { PlaceholderText = "Type what to send", CharacterCasing = CharacterCasing.Upper, Text = before };
            AutomationProperties.SetName(draft, "Type what to send");
            draft.KeyDown += (_, e) =>
            {
                if (e.Key == VirtualKey.Enter) Send();
            };
            controls = Ui.Beside(8, draft, Ui.Button("Send", Send, true));
        }
        else controls = Ui.Stack(8, signals, key!.Pads(96));
        var foot = Ui.Stack(12, help, controls);
        var wide = ActualWidth >= 720;
        var main = new Grid { ColumnSpacing = 16, RowSpacing = 12 };
        main.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        main.RowDefinitions.Add(new RowDefinition { Height = wide ? GridLength.Auto : new GridLength(1, GridUnitType.Star) });
        main.Children.Add(card);
        main.Children.Add(book);
        if (wide)
        {
            main.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(3, GridUnitType.Star) });
            main.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(2, GridUnitType.Star) });
            Grid.SetColumn(book, 1);
            Grid.SetRowSpan(book, 2);
            Grid.SetRow(foot, 1);
            main.Children.Add(foot);
            Fill(main);
        }
        else
        {
            Grid.SetRow(book, 1);
            Fill(main, foot);
        }
        Bar(null);
        Show();
    }

    protected override void Show()
    {
        if (qso == null)
        {
            ShowStart();
            return;
        }
        if (points is { } reached)
        {
            ShowResult(reached);
            return;
        }
        if (Going) key?.Open();
        else key?.Close();
        ShowTalk();
        ShowLog();
        ShowSignal();
        help.Children.Clear();
        if (qso.Done) help.Children.Add(Ui.Heading(kind == QsoKind.Contact ? "Contact finished" : "All stations worked"));
        else if (guide)
        {
            var send = Ui.Text($"Send {qso.Hint}", "BodyStrong");
            send.FontFamily = (Microsoft.UI.Xaml.Media.FontFamily)Application.Current.Resources["CopyFont"];
            help.Children.Add(send);
            help.Children.Add(Ui.Hint(qso.Tip));
        }
        var again = Ui.Button("Hear again", () => Hear(qso.Last, true));
        again.IsEnabled = qso.Last.Count > 0 && sending == Sending.Nobody;
        var buttons = Ui.Row(8, qso.Done ? null : again, Ui.Button("Check log", End, qso.Done));
        buttons.HorizontalAlignment = HorizontalAlignment.Right;
        help.Children.Add(buttons);
    }

    private void ShowSignal()
    {
        signals.Children.Clear();
        if (signal.Length > 0) signals.Children.Add(Ui.Dashes(signal, 8));
    }

    private static string InMorse(string text) => string.Join(" / ", text.Split(' ').Select(x => Morse.Show(string.Join(' ', Morse.Signals(x)))));

    private void ShowTalk()
    {
        talk.Children.Clear();
        for (var i = 0; i < lines.Count; i++)
        {
            var (from, text) = lines[i];
            if (from == null || Shows(from.Value)) talk.Children.Add(Bubble(from == null, Copy(text)));
            else if (Sound.Silent) talk.Children.Add(Bubble(false, Copy(InMorse(text))));
            else
                talk.Children.Add(Bubble(false, Ui.Row(8, new FontIcon { Glyph = "\uE767", FontSize = 16 },
                    Ui.Text(sending == Sending.Them && i == lines.Count - 1 ? "Sending" : "• • •"))));
        }
        if (items.Count > 0) talk.Children.Add(Bubble(true, Keyed.Line(items, 15)));
        view.UpdateLayout();
        view.ChangeView(null, view.ScrollableHeight, null);

        static TextBlock Copy(string text)
        {
            var block = Ui.Text(text);
            block.FontFamily = (Microsoft.UI.Xaml.Media.FontFamily)Application.Current.Resources["CopyFont"];
            return block;
        }
    }

    private static Grid Bubble(bool mine, UIElement content)
    {
        var bubble = Ui.Card(content, 10);
        bubble.HorizontalAlignment = mine ? HorizontalAlignment.Right : HorizontalAlignment.Left;
        bubble.Margin = mine ? new Thickness(40, 0, 0, 0) : new Thickness(0, 0, 40, 0);
        if (mine) bubble.Style = Ui.Style("Mine");
        return bubble;
    }

    /// <summary>What the user wrote down: those worked and the next, latest first.</summary>
    private void ShowLog()
    {
        var rows = Math.Min(qso!.Worked.Count, entries.Length - 1);
        if (rows == logged) return;
        logged = rows;
        log.Children.Clear();
        log.Children.Add(Ui.Heading("Your log"));
        for (var row = rows; row >= 0; row--)
        {
            var entry = entries[row];
            var line = new Wrap { Gap = 8, RowGap = 8, Least = 110 };
            foreach (var field in kind.Fields)
            {
                var name = entries.Length > 1 ? $"{row + 1}. {Label(field)}" : Label(field);
                var box = new TextBox { Header = name, Text = entry.GetValueOrDefault(field, ""), CharacterCasing = CharacterCasing.Upper };
                box.TextChanged += (_, _) => entry[field] = box.Text;
                box.KeyDown += (_, e) =>
                {
                    // Back to the key.
                    if (e.Key == VirtualKey.Enter && !typing) Focus(FocusState.Programmatic);
                };
                line.Children.Add(box);
            }
            log.Children.Add(line);
        }
    }

    private static string Label(Field field) => field switch { Field.Call => "Callsign", _ => $"{field}" };

    private void ShowResult(int reached)
    {
        Bar(null);
        var rows = Ui.Stack(8);
        for (var row = 0; row < qso!.Worked.Count; row++)
        {
            var other = qso.Others[qso.Worked[row]];
            var line = new Wrap { Gap = 16, RowGap = 12, Least = 150 };
            foreach (var field in kind.Fields)
            {
                var typed = entries[row].GetValueOrDefault(field, "").Trim();
                var right = other.IsRight(field, typed);
                var mark = Ui.Text(right ? "\uE73E" : "\uE711", "Body", right ? Ink.Right : Ink.Wrong);
                mark.FontFamily = (Microsoft.UI.Xaml.Media.FontFamily)Application.Current.Resources["SymbolThemeFontFamily"];
                mark.VerticalAlignment = VerticalAlignment.Center;
                AutomationProperties.SetName(mark, right ? "Right" : "Wrong");
                var given = Ui.Text(right ? "" : typed, "Body", Ink.Wrong);
                given.TextDecorations = Windows.UI.Text.TextDecorations.Strikethrough;
                line.Children.Add(Ui.Stack(2, Ui.Hint(Label(field)), Ui.Row(6, mark, Ui.Text(other[field], "BodyStrong"), given)));
            }
            rows.Children.Add(Ui.Card(line));
        }
        rows.MaxWidth = 640;
        Fill(Stage(
            Ui.Big($"{reached}"),
            Ui.Text("Points", "Subtitle"),
            Ui.Hint(open ? "No points when the text is shown" : Sound.Silent ? "No points in silent mode" : $"Best {Best(kind)}"),
            qso.Worked.Count == 0 ? Ui.Hint("No contacts finished") : rows),
            Ui.Buttons(Ui.Button("Change", Change), Ui.Button("Go again", Begin, true)));
    }
}

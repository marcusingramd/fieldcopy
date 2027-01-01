using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Pages;

/// <summary>A contact as it is shown in the list.</summary>
public sealed class ContactRow(Contact contact)
{
    public Contact Contact => contact;
    public string Clock => Utc.Clock(contact.Time);
    public string Call => contact.Call;
    public string On => contact.Khz is { } khz ? Contacts.ShowFrequency(khz) : contact.Band;
    public string Mode => contact.Mode;
    public string Reports => $"{Or(contact.Sent)} / {Or(contact.Received)}";
    public string About => string.Join(", ", new[] { contact.Name, contact.Place, contact.Reference, contact.Notes }.Where(x => x.Length > 0));

    private static string Or(string report) => report.Length == 0 ? "–" : report;

    /// <summary>What a screen reader says.</summary>
    public override string ToString() => string.Join(", ", new[] { Call, $"{Clock} UTC", On, Mode, About }.Where(x => x.Length > 0));
}

/// <summary>The contacts of a day.</summary>
public sealed partial class Day(IEnumerable<ContactRow> rows) : List<ContactRow>(rows)
{
    public string Title => Utc.ShowDay(this[0].Contact.Time);
}

public sealed partial class LogbookPage : Page
{
    private readonly DispatcherTimer saying = new() { Interval = TimeSpan.FromSeconds(6) };
    private Contact? deleted;
    private string day = "";

    public LogbookPage()
    {
        InitializeComponent();
        Form.Fill(new Draft());
        Form.Entered += LogContact;
        saying.Tick += (_, _) => Hide();
        var refresh = new Refresh(DispatcherQueue, Show);
        App.Log.Changed += refresh.Ask;
        App.Store.Changed += _ => Show();
        // The count starts again at midnight in UTC.
        var clock = new DispatcherTimer { Interval = TimeSpan.FromSeconds(5) };
        clock.Tick += (_, _) =>
        {
            if (day != Utc.Day(Utc.Now)) Show();
        };
        clock.Start();
        Show();
    }

    private static Logbook Now => App.Log.Current;

    private static Visibility If(bool shown) => shown ? Visibility.Visible : Visibility.Collapsed;

    private void Show()
    {
        Failed.IsOpen = Now.Failed;
        Own.Label = App.Store.Current.Log.Call is { Length: > 0 } call ? call : "Your callsign";
        Export.IsEnabled = Now.Contacts.Count > 0;
        ShowActive();
        ShowPast();
        ShowList();
    }

    private void ShowList()
    {
        var found = Contacts.Search(Now, Search.Text).ToList();
        Days.Source = found.GroupBy(x => Utc.Day(x.Time)).Select(x => new Day(x.Select(c => new ContactRow(c)))).ToList();
        Count.Text = found.Count == Now.Contacts.Count ? Contacts.Count(found.Count) : $"{found.Count:N0} of {Contacts.Count(Now.Contacts.Count)}";
        Empty.Text = !Now.Ready || found.Count > 0 ? "" : Now.Contacts.Count == 0 ? "No contacts yet." : "Nothing found.";
        Titles.Visibility = If(found.Count > 0);
    }

    private void ShowActive()
    {
        day = Utc.Day(Utc.Now);
        var active = Now.Active;
        ActiveCard.Visibility = If(active != null);
        StartCard.Visibility = If(active == null);
        if (active == null) return;
        var programme = active.Programme;
        var count = Contacts.Counted(active, Now.Contacts, day);
        var total = Now.Contacts.Count(x => x.Activation == active.Id);
        var left = programme.Needed - count;
        ActivePlace.Text = $"{programme.Label} {string.Join(", ", active.References)}";
        ActiveSince.Text = $"{active.Station}, since {Utc.Clock(active.From)} UTC";
        ActiveCount.Text = $"{count} of {programme.Needed} needed. {(left > 0 ? $"{left} to go" : $"{programme.Place} activated")}";
        (ActiveBar.Maximum, ActiveBar.Value) = (programme.Needed, Math.Min(count, programme.Needed));
        var each = programme == Programme.Pota ? ", once for each band and mode" : "";
        ActiveAll.Text = $"{Contacts.Count(total)} in all. Only different stations count{each}, and the count starts again at 00:00 UTC.";
        ActiveAll.Visibility = If(total != count);
    }

    private void ShowPast()
    {
        var past = Now.Activations.Where(x => x.To != null).ToList();
        PastTitle.Visibility = If(past.Count > 0);
        var open = Past.Children.OfType<Expander>().Where(x => x.IsExpanded).Select(x => x.Tag).ToHashSet();
        Past.Children.Clear();
        foreach (var a in past)
        {
            var header = new StackPanel { Margin = new Thickness(0, 10, 0, 10) };
            header.Children.Add(new TextBlock { Text = string.Join(", ", a.References), TextWrapping = TextWrapping.Wrap });
            header.Children.Add(new TextBlock
            {
                Text = $"{Utc.ShowDay(a.From)}, {Contacts.Count(Now.Contacts.Count(x => x.Activation == a.Id))}",
                Style = (Style)Application.Current.Resources["Small"],
            });
            var actions = new StackPanel { Spacing = 8 };
            // A file for each park, as they are uploaded one by one.
            foreach (var reference in a.References)
                actions.Children.Add(Action(a.References.Count > 1 ? $"Export {reference}" : "Export", () => Save(Adif.FileName(a, reference), Adif.Write(a, reference, Now.Contacts))));
            var row = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
            if (Now.Active == null) row.Children.Add(Action("Continue", () => App.Log.Put(a with { To = null })));
            row.Children.Add(Action("Delete", async () =>
            {
                var text = $"Its contacts stay in the log, but are no longer linked to {string.Join(", ", a.References)}.";
                if (await Dialogs.Ask(this, "Delete activation?", text, "Delete")) App.Log.Delete(a);
            }));
            actions.Children.Add(row);
            Past.Children.Add(new Expander
            {
                Header = header, Content = actions, Tag = a.Id, IsExpanded = open.Contains(a.Id),
                HorizontalAlignment = HorizontalAlignment.Stretch, HorizontalContentAlignment = HorizontalAlignment.Left,
            });
        }
    }

    private static Button Action(string text, Action action)
    {
        var button = new Button { Content = text };
        button.Click += (_, _) => action();
        return button;
    }

    private void Say(string text, InfoBarSeverity severity = InfoBarSeverity.Success, Contact? undo = null)
    {
        deleted = undo;
        Undo.Visibility = If(undo != null);
        (Said.Message, Said.Severity, Said.IsOpen) = (text, severity, true);
        saying.Stop();
        saying.Start();
    }

    private void Hide()
    {
        saying.Stop();
        Said.IsOpen = false;
    }

    private void OnUndo(object sender, RoutedEventArgs e)
    {
        Hide();
        if (deleted != null) App.Log.Put(deleted);
    }

    private void OnSize(object sender, SizeChangedEventArgs e)
    {
        var wide = e.NewSize.Width >= 860;
        FormColumn.Width = new GridLength(wide ? 340 : 0);
        Side.Visibility = If(wide);
        New.Visibility = If(!wide);
    }

    private void OnSearch(AutoSuggestBox sender, AutoSuggestBoxTextChangedEventArgs e) => ShowList();

    private void OnLog(object sender, RoutedEventArgs e) => LogContact();

    private void LogContact()
    {
        if (Form.Save() is not { } contact) return;
        Say($"{contact.Call} logged");
        // The next one follows with a new id.
        var parent = (StackPanel)Form.Parent;
        var at = parent.Children.IndexOf(Form);
        var more = Form.More;
        parent.Children.RemoveAt(at);
        Form = new Controls.ContactForm();
        Form.Entered += LogContact;
        Form.Fill(new Draft());
        Form.More = more;
        parent.Children.Insert(at, Form);
        Form.Loaded += (sender, _) => ((Controls.ContactForm)sender).FocusCall();
    }

    private void OnMore(object sender, RoutedEventArgs e)
    {
        Form.More = !Form.More;
        More.Content = Form.More ? "Fewer details" : "More details";
    }

    private async void OnNew(object sender, RoutedEventArgs e) => await ContactDialog.Show(this, new Draft());

    private async void OnOpen(object sender, ItemClickEventArgs e)
    {
        var contact = ((ContactRow)e.ClickedItem).Contact;
        if (await ContactDialog.Show(this, new Draft { Existing = contact }) is { } gone) Say($"{gone.Call} deleted", InfoBarSeverity.Informational, gone);
    }

    private async void OnOwn(object sender, RoutedEventArgs e)
    {
        var box = new TextBox { Header = "Callsign", Text = App.Store.Current.Log.Call, CharacterCasing = CharacterCasing.Upper, IsSpellCheckEnabled = false };
        var dialog = Dialogs.Make(this, "Your callsign", box);
        (dialog.PrimaryButtonText, dialog.CloseButtonText, dialog.DefaultButton) = ("Save", "Cancel", ContentDialogButton.Primary);
        box.TextChanged += (_, _) => dialog.IsPrimaryButtonEnabled = Contacts.IsCallsign(box.Text.Trim());
        dialog.IsPrimaryButtonEnabled = box.Text.Length > 0;
        if (await dialog.ShowAsync() == ContentDialogResult.Primary) App.Store.Change(x => x with { Log = x.Log with { Call = box.Text.Trim() } });
    }

    private async void OnImport(object sender, RoutedEventArgs e)
    {
        if (await Dialogs.Open(".adi", ".adif") is not { } path) return;
        Added? added = null;
        try
        {
            added = App.Log.Import(await File.ReadAllTextAsync(path));
        }
        catch (Exception x) when (x is IOException or UnauthorizedAccessException)
        {
            // Told as a file without contacts.
        }
        if (added == null) Say("No contacts found. Choose an ADIF file (.adi).", InfoBarSeverity.Warning);
        else Say(added.ToString());
    }

    private void OnExport(object sender, RoutedEventArgs e) => Save($"fieldcopy-{Utc.Day(Utc.Now)}.adi", Adif.Write(Now.Contacts, Now.Activations));

    private async void Save(string name, string text)
    {
        var saved = await Dialogs.Save(name, text, "ADIF");
        if (saved == true) Say("File saved.");
        else if (saved == false) Say("The file couldn't be saved.", InfoBarSeverity.Error);
    }

    private void OnFinish(object sender, RoutedEventArgs e)
    {
        if (Now.Active is { } active) App.Log.Put(active with { To = Utc.Now });
    }

    private void OnStart(object sender, RoutedEventArgs e) => EditActivation(null);

    private void OnEditActive(object sender, RoutedEventArgs e) => EditActivation(Now.Active);

    private async void EditActivation(Activation? activation)
    {
        var form = new Controls.ActivationForm(activation) { Width = 400 };
        var dialog = Dialogs.Make(this, activation == null ? "Start an activation" : "Edit activation", form);
        (dialog.PrimaryButtonText, dialog.CloseButtonText, dialog.DefaultButton) = (activation == null ? "Start" : "Save", "Cancel", ContentDialogButton.Primary);
        dialog.PrimaryButtonClick += (_, e) => e.Cancel = !form.Save();
        await dialog.ShowAsync();
    }
}

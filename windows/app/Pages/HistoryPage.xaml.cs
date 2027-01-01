using System.Collections.ObjectModel;
using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Pages;

/// <summary>What was decoded between starting and stopping, as it is shown in the list.</summary>
public sealed class EntryRow(Entry entry)
{
    public Entry Entry => entry;
    public string Time => $"{Utc.ShowDay(entry.Id)}, {Utc.Clock(entry.Id)} UTC";
    public string Text => entry.Text;

    public void Copy() => Dialogs.Copy(entry.Text);

    public void Delete() => App.History.Delete(entry.Id);

    /// <summary>What a screen reader says.</summary>
    public override string ToString() => $"{Time}: {Text}";
}

/// <summary>What was decoded before, with a search.</summary>
public sealed partial class HistoryPage : Page
{
    private readonly ObservableCollection<EntryRow> rows = [];
    private readonly Controls.RecordingsView recordings = new();

    public HistoryPage()
    {
        InitializeComponent();
        List.ItemsSource = rows;
        Recorded.Content = recordings;
        App.History.Changed += new Refresh(DispatcherQueue, Show).Ask;
        App.Store.Changed += _ => Show();
        Show();
    }

    private void OnPart(SelectorBar sender, SelectorBarSelectionChangedEventArgs e)
    {
        var text = Parts.SelectedItem == Parts.Items[0];
        List.Visibility = Empty.Visibility = Search.Visibility = text ? Visibility.Visible : Visibility.Collapsed;
        Recorded.Visibility = text ? Visibility.Collapsed : Visibility.Visible;
        recordings.Pause();
    }

    private void OnUnloaded(object sender, RoutedEventArgs e) => recordings.Pause();

    private void OnSearch(AutoSuggestBox sender, AutoSuggestBoxTextChangedEventArgs e) => Show();

    private void Show()
    {
        var all = App.History.Entries;
        var words = Search.Text.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var found = (all ?? []).Where(x => words.All(w => x.Text.Contains(w, StringComparison.OrdinalIgnoreCase))).ToList();
        // Changes only what is different, so that the list stays where it was scrolled to.
        for (var i = rows.Count - 1; i >= 0; i--)
            if (!found.Contains(rows[i].Entry)) rows.RemoveAt(i);
        for (var i = 0; i < found.Count; i++)
            if (i >= rows.Count || rows[i].Entry != found[i]) rows.Insert(i, new EntryRow(found[i]));
        Empty.Text = all == null || found.Count > 0 ? ""
            : words.Length > 0 ? "Nothing found."
            : App.Store.Current.History == true ? "Nothing decoded yet."
            : "Decoded text is not kept. You can change this in Settings.";
    }
}

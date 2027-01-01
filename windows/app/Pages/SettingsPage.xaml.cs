using Fieldcopy.Core;
using Fieldcopy.Practice;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Pages;

public sealed partial class SettingsPage : Page
{
    public SettingsPage()
    {
        InitializeComponent();
        Writers.ItemsSource = Assistant.Models;
        Writers.SelectedItem = Assistant.Chosen ?? Assistant.Models[0];
        ShowWriter();
        Theme.ItemsSource = Enum.GetValues<Look>();
        Sounds.Content = new SoundOptions();
        Keys.Content = new KeyOptions();
        Licenses.Visibility = File.Exists(LicenseFile) ? Visibility.Visible : Visibility.Collapsed;
        ShowUpdate($"Version {Own}");
        App.Updated += () => ShowUpdate($"Version {Own}. No newer version has been released.");
        App.Store.Changed += _ => Show();
        App.Study.Changed += Show;
        Show();
    }

    private void Show()
    {
        Keep.IsOn = App.Store.Current.History == true;
        Theme.SelectedItem = App.Store.Current.Theme;
        Knows.SelectedIndex = App.Study.Current.Experience switch { Experience.New => 0, Experience.Alphabet => 1, _ => -1 };
    }

    /// <summary>Set while a model is downloaded.</summary>
    private CancellationTokenSource? downloading;

    private void ShowWriter(string? problem = null)
    {
        Writer.Hint = problem ?? "Runs on this computer, also offline, and needs 3 to 5 GB of memory. The larger one is better and slower. Both can make mistakes.";
        Writers.IsEnabled = Assistant.Chosen == null && downloading == null;
        Download.Content = downloading != null ? "Cancel" : Assistant.Chosen != null ? "Delete" : "Download";
        AutomationProperties.SetName(Download, $"{Download.Content} model");
    }

    private async void OnDownload(object sender, RoutedEventArgs e)
    {
        if (downloading != null)
        {
            downloading.Cancel();
            return;
        }
        if (Writers.SelectedItem is not Model model) return;
        string? problem = null;
        if (Assistant.Chosen != null)
        {
            Download.IsEnabled = false;
            App.Store.Change(x => x with { Model = "" });
            try
            {
                await App.Assistant.Delete(model);
            }
            catch (Exception)
            {
                problem = "The files of the model couldn't be deleted. Delete everything removes them too.";
            }
            Download.IsEnabled = true;
            ShowWriter(problem);
            return;
        }
        using var stop = downloading = new CancellationTokenSource();
        ShowWriter("Downloading");
        try
        {
            await App.Assistant.Download(model, x => DispatcherQueue.TryEnqueue(() =>
            {
                if (downloading == stop) Writer.Hint = $"Downloading, {x:0} %";
            }), stop.Token);
            App.Store.Change(x => x with { Model = model.Id });
        }
        catch (OperationCanceledException)
        {
            // By the user.
        }
        // The library has errors of its own.
        catch (Exception)
        {
            problem = stop.IsCancellationRequested ? null : "The model couldn't be downloaded. Check the connection and the free space.";
        }
        downloading = null;
        ShowWriter(problem);
    }

    private void OnKnows(object sender, SelectionChangedEventArgs e)
    {
        if (Knows.SelectedIndex >= 0) App.Study.Change(x => x with { Experience = Knows.SelectedIndex == 0 ? Experience.New : Experience.Alphabet });
    }

    private async void OnReset(object sender, RoutedEventArgs e)
    {
        if (await Dialogs.Ask(this, "Reset progress?", "This deletes your levels, mastery and scores. Your settings are kept. You can't undo this.", "Reset"))
            App.Study.Change(x => new Progress { Experience = x.Experience, Mode = x.Mode });
    }

    private static string Count(int n, string one) => n == 1 ? $"1 {one}" : $"{n} {one}s";

    /// <summary>Asks which parts to take. `parts` has those there are, each with how much there is of it.</summary>
    private async Task<HashSet<BackupPart>?> Choose(IReadOnlyList<(BackupPart Part, string? About)> parts, bool importing)
    {
        var list = new StackPanel { Spacing = 8 };
        var note = new TextBlock { Margin = new(0, 8, 0, 0), TextWrapping = TextWrapping.Wrap };
        var dialog = Dialogs.Make(this, importing ? "Import backup" : "Export backup", new ScrollViewer { Content = list });
        (dialog.PrimaryButtonText, dialog.CloseButtonText, dialog.DefaultButton) = (importing ? "Import" : "Export", "Cancel", ContentDialogButton.Primary);
        var chosen = new HashSet<BackupPart>();
        void Show()
        {
            dialog.IsPrimaryButtonEnabled = chosen.Count > 0;
            note.Text = (chosen.Contains(BackupPart.Progress), chosen.Contains(BackupPart.Settings)) switch
            {
                (true, true) => "Your progress and settings here are replaced.",
                (true, false) => "Your progress here is replaced.",
                (false, true) => "Your settings here are replaced.",
                _ => "",
            };
        }
        foreach (var (part, about) in parts)
        {
            var name = part switch
            {
                BackupPart.Progress => "Progress and scores",
                BackupPart.Log => "Logbook",
                BackupPart.Settings => "Settings and station",
                BackupPart.Texts => "Decoded text",
                _ => "Recordings",
            };
            var box = new CheckBox { Content = about == null ? name : $"{name} ({about})" };
            box.Checked += (_, _) => { chosen.Add(part); Show(); };
            box.Unchecked += (_, _) => { chosen.Remove(part); Show(); };
            box.IsChecked = importing || part != BackupPart.Recordings;
            list.Children.Add(box);
        }
        if (importing) list.Children.Add(note);
        Show();
        return await dialog.Open() == ContentDialogResult.Primary ? chosen : null;
    }

    private async void OnExport(object sender, RoutedEventArgs e)
    {
        var (log, texts, recordings) = (App.Log.Current, App.History.Entries ?? [], App.Recordings.All ?? []);
        var parts = new List<(BackupPart, string?)> { (BackupPart.Progress, null) };
        if (log.Contacts.Count > 0) parts.Add((BackupPart.Log, Count(log.Contacts.Count, "contact")));
        parts.Add((BackupPart.Settings, null));
        if (texts.Count > 0) parts.Add((BackupPart.Texts, Count(texts.Count, "session")));
        if (recordings.Count > 0) parts.Add((BackupPart.Recordings, $"{Count(recordings.Count, "recording")}, {Math.Ceiling(recordings.Sum(x => x.Size) / 1e6)} MB"));
        if (await Choose(parts, false) is not { } chosen) return;
        var text = Backup.Write(
            chosen.Contains(BackupPart.Settings) ? App.Store.Current : null,
            chosen.Contains(BackupPart.Progress) ? App.Study.Current : null,
            chosen.Contains(BackupPart.Log) ? log : null,
            chosen.Contains(BackupPart.Texts) ? texts : null);
        var sounds = chosen.Contains(BackupPart.Recordings) ? recordings : null;
        var name = $"fieldcopy-{DateTime.Now:yyyy-MM-dd}.{(sounds == null ? "json" : "zip")}";
        var saved = await Dialogs.Save(name, "Backup", path => Backup.Write(path, text, sounds));
        if (saved != null) Copies.Hint = saved.Value ? "Backup exported." : "The file couldn't be saved.";
    }

    private async void OnImport(object sender, RoutedEventArgs e)
    {
        if (await Dialogs.Open(".json", ".zip") is not { } path) return;
        if (await Task.Run(() => Backup.Open(path)) is not { } opened)
        {
            Copies.Hint = "Not a valid backup file.";
            return;
        }
        var found = opened.Restored;
        var parts = opened.Parts.Select(x => (x, x switch
        {
            BackupPart.Log => Count(found.Log!.Contacts.Count, "contact"),
            BackupPart.Texts => Count(found.Texts!.Count, "session"),
            BackupPart.Recordings => Count(opened.Recordings.Count, "recording"),
            _ => null,
        })).ToList();
        if (await Choose(parts, true) is not { } chosen) return;
        if (chosen.Contains(BackupPart.Settings)) App.Store.Change(found.Settings!);
        if (chosen.Contains(BackupPart.Progress)) App.Study.Change(x => found.Progress! with { Experience = found.Progress.Experience ?? x.Experience });
        if (chosen.Contains(BackupPart.Log)) App.Log.Put(found.Log!.Contacts, found.Log.Activations);
        if (chosen.Contains(BackupPart.Texts)) App.History.Add(found.Texts!);
        var done = !chosen.Contains(BackupPart.Recordings) || await Task.Run(() => Backup.AddRecordings(opened, App.Recordings));
        Copies.Hint = done ? "Backup imported." : "Not every recording could be imported. The disk may be full.";
    }

    private async void OnDeleteAll(object sender, RoutedEventArgs e)
    {
        if (await Dialogs.Ask(this, "Delete everything?",
                "This deletes your log, progress, scores, settings, decoded text and recordings from this computer, and closes Fieldcopy. You can't undo this. To keep a copy, first export a backup.",
                "Delete everything"))
            App.DeleteEverything();
    }

    private static string LicenseFile => Path.Combine(AppContext.BaseDirectory, "Assets", "licenses.txt");

    private async void OnLicenses(object sender, RoutedEventArgs e)
    {
        // The text is long, so it is only drawn where it is looked at.
        var parts = Spaces().Split(await File.ReadAllTextAsync(LicenseFile)).Where(x => x.Length > 0).ToList();
        var list = new ItemsRepeater { ItemsSource = parts, Margin = new Thickness(0, 0, 16, 0) };
        list.ItemTemplate = (DataTemplate)Microsoft.UI.Xaml.Markup.XamlReader.Load(
            """
            <DataTemplate xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation">
                <TextBlock Margin="0,4" FontSize="12" Text="{Binding}" TextWrapping="Wrap" />
            </DataTemplate>
            """);
        var dialog = Dialogs.Make(this, "Licenses", new ScrollViewer { Content = list, Width = 640, Height = 480 });
        dialog.Resources["ContentDialogMaxWidth"] = 720.0;
        dialog.CloseButtonText = "Close";
        await dialog.Open();
    }

    [System.Text.RegularExpressions.GeneratedRegex(@"\r?\n\s*\r?\n")]
    private static partial System.Text.RegularExpressions.Regex Spaces();

    private static string Own => App.Version.ToString(3);

    /// <summary>Shows a new version if there is one, or else a text.</summary>
    private void ShowUpdate(string otherwise)
    {
        Newer.Hint = App.Update is { } update ? $"Version {update.Version} is available. You have {Own}. Your data stays when you install it." : otherwise;
        Check.Content = App.Update == null ? "Check for updates" : "Download";
        Check.IsEnabled = true;
    }

    private async void OnCheck(object sender, RoutedEventArgs e)
    {
        if (App.Update is { } update)
        {
            await Windows.System.Launcher.LaunchUriAsync(new Uri(update.Url));
            return;
        }
        Check.IsEnabled = false;
        try
        {
            await App.CheckForUpdate();
        }
        catch (Exception x) when (x is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException)
        {
            ShowUpdate("No connection. Try again later.");
        }
    }

    private void OnKeep(object sender, RoutedEventArgs e)
    {
        if (Keep.IsOn == (App.Store.Current.History == true)) return;
        App.Store.Change(x => x with { History = Keep.IsOn });
        App.Talker.Keep(Keep.IsOn);
    }

    private async void OnDelete(object sender, RoutedEventArgs e)
    {
        if (!await Dialogs.Ask(this, "Delete history?", "This deletes the text of everything you decoded. You can't undo this.", "Delete")) return;
        App.History.DeleteAll();
        App.Talker.DeleteKept();
    }

    private void OnTheme(object sender, SelectionChangedEventArgs e)
    {
        if (Theme.SelectedItem is Look look) App.Store.Change(x => x with { Theme = look });
    }
}

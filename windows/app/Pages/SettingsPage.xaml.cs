using Fieldcopy.Core;
using Fieldcopy.Practice;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Pages;

public sealed partial class SettingsPage : Page
{
    public SettingsPage()
    {
        InitializeComponent();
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

    private void OnKnows(object sender, SelectionChangedEventArgs e)
    {
        if (Knows.SelectedIndex >= 0) App.Study.Change(x => x with { Experience = Knows.SelectedIndex == 0 ? Experience.New : Experience.Alphabet });
    }

    private async void OnReset(object sender, RoutedEventArgs e)
    {
        if (await Dialogs.Ask(this, "Reset progress?", "This deletes your levels, mastery and scores. Your settings are kept. You can't undo this.", "Reset"))
            App.Study.Change(x => new Progress { Experience = x.Experience, Mode = x.Mode });
    }

    private async void OnExport(object sender, RoutedEventArgs e)
    {
        var text = Backup.Write(App.Store.Current, App.Study.Current, App.Log.Current);
        var saved = await Dialogs.Save($"fieldcopy-{DateTime.Now:yyyy-MM-dd}.json", text, "Backup");
        if (saved != null) Copies.Hint = saved.Value ? "Backup exported." : "The file couldn't be saved.";
    }

    private async void OnImport(object sender, RoutedEventArgs e)
    {
        if (await Dialogs.Open(".json") is not { } path) return;
        string text;
        try
        {
            text = await File.ReadAllTextAsync(path);
        }
        catch (Exception x) when (x is IOException or UnauthorizedAccessException)
        {
            text = "";
        }
        if (Backup.Read(text) is not { } found)
        {
            Copies.Hint = "Not a valid backup file.";
            return;
        }
        App.Store.Change(found.Settings);
        App.Study.Change(x => found.Progress with { Experience = found.Progress.Experience ?? x.Experience });
        App.Log.Put(found.Contacts, found.Activations);
        Copies.Hint = "Backup imported.";
    }

    private async void OnDeleteAll(object sender, RoutedEventArgs e)
    {
        if (await Dialogs.Ask(this, "Delete everything?",
                "This deletes your log, progress, scores, settings, decoded text and recordings from this computer, and closes Fieldcopy. You can't undo this. To keep a copy, first export a backup and save your recordings.",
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
        await dialog.ShowAsync();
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

using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Pages;

public sealed partial class SettingsPage : Page
{
    public SettingsPage()
    {
        InitializeComponent();
        Theme.ItemsSource = Enum.GetValues<Look>();
        ShowUpdate($"Version {Own}");
        App.Updated += () => ShowUpdate($"Version {Own}. No newer version has been released.");
        App.Store.Changed += _ => Show();
        Show();
    }

    private void Show()
    {
        Keep.IsOn = App.Store.Current.History == true;
        Theme.SelectedItem = App.Store.Current.Theme;
    }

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

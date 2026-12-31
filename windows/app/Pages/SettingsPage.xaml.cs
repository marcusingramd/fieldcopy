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
        About.Hint = $"Version {typeof(App).Assembly.GetName().Version!.ToString(3)}";
        App.Store.Changed += _ => Show();
        Show();
    }

    private void Show()
    {
        Keep.IsOn = App.Store.Current.History == true;
        Theme.SelectedItem = App.Store.Current.Theme;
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

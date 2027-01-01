using Fieldcopy.Core;
using Fieldcopy.Pages;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media.Animation;
using Windows.Graphics;

namespace Fieldcopy;

public sealed partial class MainWindow : Window
{
    public MainWindow()
    {
        InitializeComponent();
        ExtendsContentIntoTitleBar = true;
        SetTitleBar(Bar);
        AppWindow.SetIcon(Path.Combine(AppContext.BaseDirectory, "Assets", "icon.ico"));
        ShowTheme();
        App.Store.Changed += before =>
        {
            if (before.Theme != App.Store.Current.Theme) ShowTheme();
        };
        App.Listener.Changed += new Refresh(DispatcherQueue, ShowBack).Ask;
        App.Updated += () =>
        {
            if (App.Update != null && Navigation.SettingsItem is NavigationViewItem settings) settings.InfoBadge = new InfoBadge();
        };
        Navigation.SelectedItem = Navigation.MenuItems[0];
    }

    private void ShowTheme()
    {
        var look = App.Store.Current.Theme;
        Root.RequestedTheme = look switch { Look.Light => ElementTheme.Light, Look.Dark => ElementTheme.Dark, _ => ElementTheme.Default };
        AppWindow.TitleBar.PreferredTheme = look switch
        {
            Look.Light => TitleBarTheme.Light,
            Look.Dark => TitleBarTheme.Dark,
            _ => TitleBarTheme.UseDefaultAppMode,
        };
    }

    /// <summary>Gives the page the whole screen.</summary>
    public void Fill(bool on)
    {
        AppWindow.SetPresenter(on ? AppWindowPresenterKind.FullScreen : AppWindowPresenterKind.Default);
        Bar.Visibility = on ? Visibility.Collapsed : Visibility.Visible;
        Navigation.IsPaneVisible = !on;
        filled = on;
        ShowBack();
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        var scale = Root.XamlRoot.RasterizationScale;
        var area = DisplayArea.GetFromWindowId(AppWindow.Id, DisplayAreaFallback.Nearest).WorkArea;
        AppWindow.Resize(new SizeInt32(Math.Min((int)(1240 * scale), area.Width), Math.Min((int)(800 * scale), area.Height)));
        if (AppWindow.Presenter is OverlappedPresenter window)
        {
            window.PreferredMinimumWidth = (int)(480 * scale);
            window.PreferredMinimumHeight = (int)(480 * scale);
        }
        if (App.Store.Current.History != null) return;
        var keep = await Dialogs.Ask(Root, "Keep decoded text?", "Fieldcopy can keep what you decode on this computer. You can change this in Settings.", "Keep", "Don't keep");
        App.Store.Change(x => x with { History = keep });
        App.Talker.Keep(keep);
    }

    private bool filled;

    /// <summary>While the decoder listens, the other pages have a button to go back to it.</summary>
    private void ShowBack() =>
        Back.Visibility = App.Listener.Current.Status == Status.Listening && !filled && Navigation.SelectedItem != Navigation.MenuItems[0]
            ? Visibility.Visible
            : Visibility.Collapsed;

    private void OnBack(object sender, RoutedEventArgs e) => Navigation.SelectedItem = Navigation.MenuItems[0];

    private void OnSelected(NavigationView sender, NavigationViewSelectionChangedEventArgs e)
    {
        var page = e.IsSettingsSelected ? typeof(SettingsPage) : ((NavigationViewItem)e.SelectedItem).Tag switch
        {
            "Logbook" => typeof(LogbookPage),
            "Shack" => typeof(ShackPage),
            "Keyer" => typeof(KeyerPage),
            "Practice" => typeof(PracticePage),
            "History" => typeof(HistoryPage),
            _ => typeof(DecoderPage),
        };
        Pages.Navigate(page, null, new EntranceNavigationTransitionInfo());
        ShowBack();
    }
}

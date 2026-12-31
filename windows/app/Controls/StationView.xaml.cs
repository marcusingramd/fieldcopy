using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Controls;

/// <summary>What is known of a station that was heard.</summary>
public sealed partial class StationView : UserControl
{
    private Station? station;

    public StationView() => InitializeComponent();

    public event Action<Station>? Logged;

    public void Show(Station next, string own)
    {
        if (station == next) return;
        station = next;
        Sign.Show(next);
        Call.Text = next.Label;
        About.Text = string.Join(", ", new[] { next.Name, next.Place }.OfType<string>().Select(Conversation.Title));
        About.Visibility = About.Text.Length == 0 ? Visibility.Collapsed : Visibility.Visible;
        var report = next.Report == null ? "" : $"Report\u00a0{next.Report}, ";
        Numbers.Text = (report + Conversation.Numbers(next.Wpm, next.Hz)).TrimEnd(',', ' ');
        Log.Visibility = next.Call != null && next.Call != own ? Visibility.Visible : Visibility.Collapsed;
        AutomationProperties.SetName(Log, $"Log {next.Label}");
    }

    private void OnLog(object sender, RoutedEventArgs e) => Logged?.Invoke(station!);
}

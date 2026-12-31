using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Controls;

/// <summary>A sign to tell a station by.</summary>
public sealed partial class Avatar : UserControl
{
    public Avatar() => InitializeComponent();

    public void Show(Station station)
    {
        Text.Text = station.Initials;
        UIElement[] all = [First, Second, Third];
        for (var i = 0; i < all.Length; i++) all[i].Visibility = station.Id % all.Length == i ? Visibility.Visible : Visibility.Collapsed;
    }
}

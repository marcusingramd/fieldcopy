using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Markup;

namespace Fieldcopy.Controls;

/// <summary>A setting with its name at the left, as in the settings of Windows.</summary>
[ContentProperty(Name = nameof(Control))]
public sealed partial class SettingRow : UserControl
{
    private readonly TextBlock header = new() { TextWrapping = TextWrapping.Wrap };
    private readonly TextBlock hint = new() { Style = (Style)Application.Current.Resources["Small"], TextWrapping = TextWrapping.Wrap, Visibility = Visibility.Collapsed };
    private readonly Grid grid = new() { Style = (Style)Application.Current.Resources["Card"], Padding = new Thickness(16, 12, 16, 12), ColumnSpacing = 16, MinHeight = 64 };
    private UIElement? control;

    public SettingRow()
    {
        grid.ColumnDefinitions.Add(new ColumnDefinition());
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var text = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        text.Children.Add(header);
        text.Children.Add(hint);
        grid.Children.Add(text);
        Content = grid;
    }

    public string Header { get => header.Text; set => header.Text = value; }

    public string Hint
    {
        get => hint.Text;
        set
        {
            hint.Text = value;
            hint.Visibility = value.Length == 0 ? Visibility.Collapsed : Visibility.Visible;
        }
    }

    public UIElement? Control
    {
        get => control;
        set
        {
            if (control != null) grid.Children.Remove(control);
            control = value;
            if (value == null) return;
            Grid.SetColumn((FrameworkElement)value, 1);
            ((FrameworkElement)value).VerticalAlignment = VerticalAlignment.Center;
            grid.Children.Add(value);
        }
    }
}

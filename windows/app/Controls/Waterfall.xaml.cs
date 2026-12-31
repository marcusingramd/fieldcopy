using System.Runtime.InteropServices.WindowsRuntime;
using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Windows.Foundation;
using Windows.UI.ViewManagement;

namespace Fieldcopy.Controls;

/// <summary>Sound over time, low pitches at the bottom. Morse shows as a broken line. Clicking it picks a pitch.</summary>
public sealed partial class Waterfall : UserControl
{
    private const int MarkHz = 90;
    private static readonly (int Low, int High) All = (Spectrum.MinHz, Spectrum.MaxHz);

    private readonly WriteableBitmap bitmap = new(Spectrum.Columns, Spectrum.Height);
    private readonly byte[] pixels = new byte[Spectrum.Columns * Spectrum.Height * 4];
    private readonly UISettings colors = new();
    private bool listening;
    private bool zoomed = true;
    private int? hz;
    private (int Low, int High) near = All;

    public Waterfall()
    {
        InitializeComponent();
        Picture.Source = bitmap;
        Place();
    }

    public Spectrum Sound { get; } = new();

    /// <summary>Called with the pitch that was clicked.</summary>
    public event Action<int>? Picked;

    /// <summary>Called when there was new sound.</summary>
    public event Action? Heard;

    private (int Low, int High) View => zoomed ? near : All;

    public void Show(bool on, int? pitch)
    {
        if (listening != on)
        {
            listening = on;
            Sound.Clear();
            Draw();
            Heard?.Invoke();
        }
        hz = pitch;
        near = !on ? All : pitch is { } at ? Spectrum.Around(at, near) : near;
        Place();
    }

    private void OnLoaded(object sender, RoutedEventArgs e) => CompositionTarget.Rendering += OnFrame;

    private void OnUnloaded(object sender, RoutedEventArgs e) => CompositionTarget.Rendering -= OnFrame;

    private void OnFrame(object? sender, object e)
    {
        if (!listening || !Sound.Read(App.Listener)) return;
        Draw();
        Heard?.Invoke();
    }

    private void Draw()
    {
        var color = colors.GetColorValue(ActualTheme == ElementTheme.Dark ? UIColorType.AccentLight2 : UIColorType.AccentDark1);
        Sound.Draw(pixels, color.R, color.G, color.B);
        pixels.CopyTo(0, bitmap.PixelBuffer, 0, pixels.Length);
        bitmap.Invalidate();
    }

    private void OnSize(object sender, SizeChangedEventArgs e)
    {
        Sheet.Clip = new RectangleGeometry { Rect = new Rect(0, 0, e.NewSize.Width, e.NewSize.Height) };
        Place();
    }

    /// <summary>Puts everything where the pitches are that are shown.</summary>
    private void Place()
    {
        var (width, height) = (Area.ActualWidth, Area.ActualHeight);
        var (low, high) = View;
        var row = height / (Spectrum.RowOf(low) - Spectrum.RowOf(high));
        (Picture.Width, Picture.Height) = (width, row * Spectrum.Height);
        Canvas.SetTop(Picture, -row * Spectrum.RowOf(high));
        var marked = listening && hz != null ? Visibility.Visible : Visibility.Collapsed;
        foreach (var (line, pitch) in new[] { (Above, hz + MarkHz), (Below, hz - MarkHz) })
        {
            line.Visibility = marked;
            line.Width = width;
            Canvas.SetTop(line, (high - (pitch ?? 0)) / (double)(high - low) * height);
        }
        High.Text = $"{high} Hz";
        Low.Text = $"{low} Hz";
        High.Visibility = Low.Visibility = listening ? Visibility.Visible : Visibility.Collapsed;
        Zoom.Visibility = near == All ? Visibility.Collapsed : Visibility.Visible;
        Zoom.Content = zoomed ? "Show all" : "Zoom in";
    }

    private void OnZoom(object sender, RoutedEventArgs e)
    {
        zoomed = !zoomed;
        Place();
    }

    private void OnTapped(object sender, TappedRoutedEventArgs e)
    {
        var (low, high) = View;
        var pitch = high - e.GetPosition(Sheet).Y / Sheet.ActualHeight * (high - low);
        Picked?.Invoke((int)Math.Round(pitch / 10) * 10);
    }
}

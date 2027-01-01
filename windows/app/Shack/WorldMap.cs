using System.Runtime.InteropServices.WindowsRuntime;
using Fieldcopy.Core;
using Microsoft.UI.Input;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Microsoft.UI.Xaml.Shapes;
using Point = Fieldcopy.Core.Point;

namespace Fieldcopy.Shack;

/// <summary>What is on the map.</summary>
internal sealed record MapContent
{
    public required long Time { get; init; }
    public Point? Station { get; init; }
    public Point? Target { get; init; }

    /// <summary>Where the reach is from.</summary>
    public Point? Pin { get; init; }
    public Reach? Reach { get; init; }

    /// <summary>Where spots are, and whether every station there is in the log.</summary>
    public IReadOnlyDictionary<Point, bool> Spots { get; init; } = new Dictionary<Point, bool>();
}

/// <summary>The world with day and night. Drags once it is zoomed in, and zooms with the wheel or two fingers.</summary>
internal sealed partial class WorldMap : Grid
{
    public const double Shape = 360 / Place.Tall;

    /// <summary>How close the pointer must be to a spot, and the size of the pin.</summary>
    private const double Near = 14, PinSize = 30;

    public static readonly Windows.UI.Color SunColor = Windows.UI.Color.FromArgb(255, 0xFF, 0xC5, 0x3D);

    private readonly Image picture = new() { Stretch = Stretch.Fill };
    private readonly Canvas marks = new();
    private MapContent content = new() { Time = Utc.Now };
    private Place place = Place.Start;
    private bool drawing, again;

    /// <summary>Where a drag of the pin started, and where the pin is now.</summary>
    private Windows.Foundation.Point? held;
    private Point? moving;

    public event Action<Point>? SpotChosen, PointChosen, PinMoved;

    /// <summary>Called when the zoom changes.</summary>
    public event Action? Zoomed;

    public WorldMap()
    {
        Background = new SolidColorBrush(Microsoft.UI.Colors.Transparent);
        Children.Add(picture);
        Children.Add(marks);
        AutomationProperties.SetName(this, "World map");
        ManipulationMode = ManipulationModes.TranslateX | ManipulationModes.TranslateY | ManipulationModes.Scale;
        SizeChanged += (_, e) =>
        {
            Clip = new RectangleGeometry { Rect = new(0, 0, e.NewSize.Width, e.NewSize.Height) };
            Draw();
        };
        Loaded += (_, _) => Draw();
        ActualThemeChanged += (_, _) => Draw();
        Tapped += OnTap;
        PointerWheelChanged += OnWheel;
        ManipulationStarted += (_, e) => held = Pin is { } pin && Inside(e.Position, On(pin)) ? On(pin) : null;
        ManipulationDelta += OnDrag;
        ManipulationCompleted += (_, _) =>
        {
            if (held != null && moving is { } to) PinMoved?.Invoke(to);
            (held, moving) = (null, null);
            Mark();
        };
    }

    private Point? Pin => moving ?? content.Pin;

    public MapContent Shown
    {
        get => content;
        set
        {
            var same = content.Reach == value.Reach && content.Time == value.Time;
            content = value;
            AutomationProperties.SetName(this, $"World map with day and night and {value.Spots.Count} places with stations");
            if (same) Mark();
            else Draw();
        }
    }

    public Place Position
    {
        get => place;
        set
        {
            place = value;
            Draw();
            Zoomed?.Invoke();
        }
    }

    private View Now => place.View(ActualWidth / Math.Max(1, ActualHeight));

    /// <summary>`about` stays where it is, if it can be seen.</summary>
    public void ZoomBy(double by, Point? about)
    {
        var view = Now;
        var at = about is { } p ? On(p) : new(-1, -1);
        var seen = at.X >= 0 && at.X <= ActualWidth && at.Y >= 0 && at.Y <= ActualHeight;
        Position = seen ? view.Zoom(by, view.Left + (at.X / Degree), view.Top + (at.Y / Degree)) : view.Zoom(by);
    }

    /// <summary>Pixels in a degree.</summary>
    private double Degree => ActualWidth / Now.Width;

    private Windows.Foundation.Point On(Point p)
    {
        var view = Now;
        return new((p.Lon + 180 - view.Left) * Degree, (90 - p.Lat - view.Top) * Degree);
    }

    private Point Under(Windows.Foundation.Point at)
    {
        var view = Now;
        return new(Math.Clamp(90 - view.Top - (at.Y / Degree), -79, 84), Geo.Wrap(view.Left + (at.X / Degree) - 180));
    }

    private static bool Inside(Windows.Foundation.Point at, Windows.Foundation.Point tip) =>
        Math.Abs(at.X - tip.X) < PinSize * 0.7 && at.Y < tip.Y + 6 && at.Y > tip.Y - (PinSize * 1.3);

    private void OnTap(object sender, TappedRoutedEventArgs e)
    {
        var at = e.GetPosition(this);
        double Away(Point p) => Math.Sqrt(Math.Pow(On(p).X - at.X, 2) + Math.Pow(On(p).Y - at.Y, 2));
        var reach = e.PointerDeviceType == PointerDeviceType.Touch ? Near * 1.7 : Near;
        if (content.Spots.Count > 0 && content.Spots.Keys.MinBy(Away) is var near && Away(near) <= reach) SpotChosen?.Invoke(near);
        else PointChosen?.Invoke(Under(at));
    }

    private void OnWheel(object sender, PointerRoutedEventArgs e)
    {
        var point = e.GetCurrentPoint(this);
        var by = Math.Pow(1.25, point.Properties.MouseWheelDelta / 120.0);
        // The page scrolls where it can't be smaller.
        if (by < 1 && place.Zoom <= 1) return;
        var view = Now;
        Position = view.Zoom(by, view.Left + (point.Position.X / Degree), view.Top + (point.Position.Y / Degree));
        e.Handled = true;
    }

    private void OnDrag(object sender, ManipulationDeltaRoutedEventArgs e)
    {
        if (held is { } tip)
        {
            var total = e.Cumulative.Translation;
            moving = Under(new(tip.X + total.X, tip.Y + total.Y));
            Mark();
            return;
        }
        var view = Now;
        var next = e.Delta.Scale == 1 ? view.Place : view.Zoom(e.Delta.Scale, view.Left + (e.Position.X / Degree), view.Top + (e.Position.Y / Degree));
        var by = 360 / next.Zoom / ActualWidth;
        Position = next with { X = next.X - (e.Delta.Translation.X * by), Y = next.Y - (e.Delta.Translation.Y * by) };
    }

    /// <summary>The colors of the theme, which are in resources.</summary>
    private Brush Ink(string name) => ActualTheme == ElementTheme.Dark ? Dark(name) : Light(name);

    private static SolidColorBrush Light(string name) => Solid(name switch
    {
        "sea" => 0xFFEFF2F7, "land" => 0xFFC6CCD5, "line" => 0xFF1A1A1A, "accent" => 0xFF005FB8, "base" => 0xFFFFFFFF, "pin" => 0xFFC42B1C, _ => 0xFF1A1A1A,
    });

    private static SolidColorBrush Dark(string name) => Solid(name switch
    {
        "sea" => 0xFF25282D, "land" => 0xFF474D57, "line" => 0xFFFFFFFF, "accent" => 0xFF60CDFF, "base" => 0xFF1C1C1C, "pin" => 0xFFFF99A4, _ => 0xFFFFFFFF,
    });

    private static SolidColorBrush Solid(uint argb) =>
        new(Windows.UI.Color.FromArgb((byte)(argb >> 24), (byte)(argb >> 16), (byte)(argb >> 8), (byte)argb));

    private Shade Shade(string name, double strong = 1)
    {
        var color = ((SolidColorBrush)Ink(name)).Color;
        return new(color.R, color.G, color.B, strong);
    }

    /// <summary>Where nothing gets through, in the chart.</summary>
    public static Brush Empty(ElementTheme theme) => theme == ElementTheme.Dark ? Dark("land") : Light("sea");

    /// <summary>The colors of the reach, for the legend.</summary>
    public static IEnumerable<Brush> Steps(ElementTheme theme)
    {
        var accent = (theme == ElementTheme.Dark ? Dark("accent") : Light("accent")).Color;
        return Forecast.Strengths.Select(x => new SolidColorBrush(Windows.UI.Color.FromArgb((byte)(x * 255), accent.R, accent.G, accent.B)));
    }

    /// <summary>The picture is made on other threads. While one is, the next waits, and only the newest is made.</summary>
    private async void Draw()
    {
        if (XamlRoot == null || ActualWidth < 1 || ActualHeight < 1) return;
        Mark();
        again = true;
        if (drawing) return;
        drawing = true;
        while (again)
        {
            again = false;
            var scale = XamlRoot?.RasterizationScale ?? 1;
            var (width, height) = ((int)Math.Round(ActualWidth * scale), (int)Math.Round(ActualHeight * scale));
            if (width < 1 || height < 1) break;
            var (view, sun, reach) = (Now, Geo.Overhead(content.Time), content.Reach);
            var colors = new MapColors(Shade("sea"), Shade("land"), Shade("line", 0.3), Shade("accent"), new(0xD9, 0x8A, 0x2B, 0.45));
            var dots = await Task.Run(() => MapPicture.Draw(view, width, height, scale, colors, sun, reach));
            if (picture.Source is not WriteableBitmap bitmap || bitmap.PixelWidth != width || bitmap.PixelHeight != height)
                picture.Source = bitmap = new WriteableBitmap(width, height);
            dots.CopyTo(0, bitmap.PixelBuffer, 0, dots.Length);
            bitmap.Invalidate();
        }
        drawing = false;
    }

    private void Put(FrameworkElement mark, Windows.Foundation.Point at)
    {
        Canvas.SetLeft(mark, at.X - (mark.Width / 2));
        Canvas.SetTop(mark, at.Y - (mark.Height / 2));
        marks.Children.Add(mark);
    }

    private static Ellipse Dot(double size, Brush fill, Brush? edge = null, double thick = 0) =>
        new() { Width = size, Height = size, Fill = fill, Stroke = edge, StrokeThickness = thick };

    /// <summary>Puts the sun, the spots and the pin where they are now.</summary>
    private void Mark()
    {
        if (ActualWidth < 1 || ActualHeight < 1) return;
        marks.Children.Clear();
        var none = new SolidColorBrush(Microsoft.UI.Colors.Transparent);
        Put(Dot(17, new SolidColorBrush(SunColor), Solid(0xFF7A4F00), 1.5), On(Geo.Overhead(content.Time)));
        if (Pin is { } from && content.Target is { } to)
            foreach (var part in Geo.ShortestPath(from, to))
            {
                var line = new Polyline { Stroke = Ink("text"), StrokeThickness = 2, StrokeLineJoin = PenLineJoin.Round };
                foreach (var p in part) line.Points.Add(On(p));
                marks.Children.Add(line);
            }
        foreach (var (at, worked) in content.Spots)
        {
            var on = On(at);
            if (on.X < -10 || on.Y < -10 || on.X > ActualWidth + 10 || on.Y > ActualHeight + 10) continue;
            // A ring if every station there was worked.
            Put(worked ? Dot(11, Ink("base"), Ink("accent"), 2.5) : Dot(11, Ink("accent"), Ink("base"), 1.5), on);
        }
        if (content.Target is { } target) Put(Dot(19, none, Ink("text"), 3), On(target));
        if (content.Station is { } station)
            Put(new Rectangle { Width = 12, Height = 12, RadiusX = 2, RadiusY = 2, Fill = Ink("text"), Stroke = Ink("base"), StrokeThickness = 1.5 }, On(station));
        if (Pin is { } pin)
        {
            // Its tip is at the bottom of the sign.
            var sign = new FontIcon { Glyph = "\uE707", FontSize = PinSize, Width = PinSize, Height = PinSize, Foreground = Ink("pin") };
            var tip = On(pin);
            Put(sign, new(tip.X, tip.Y - (PinSize / 2)));
        }
    }
}

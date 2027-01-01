using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Globalization;
using Fieldcopy.Core;
using Fieldcopy.Practice;
using Fieldcopy.Shack;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Controls.Primitives;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Navigation;
using Windows.Devices.Geolocation;
using Point = Fieldcopy.Core.Point;

namespace Fieldcopy.Pages;

/// <summary>A spot in the list.</summary>
public sealed partial class SpotRow(Spot spot) : INotifyPropertyChanged
{
    public Spot Spot { get; private set; } = spot;
    public string Call => Spot.Call;
    public string Khz => Spot.Khz.ToString("0.0", CultureInfo.InvariantCulture);
    public string Where => Spot.Reference != null ? $"{Spot.Reference}, {Spot.Where}" : Spot.Where;
    public string About { get; private set; } = "";
    public string Worked { get; private set; } = "";
    public string Sign => Worked.Length == 0 ? "" : Worked == OnBand ? "\uE930" : "\uE73E";
    public string Way { get; private set; } = "";
    public Visibility Open { get; private set; } = Visibility.Collapsed;

    public const string OnBand = "Worked on this band", Elsewhere = "Worked on another band";

    public event PropertyChangedEventHandler? PropertyChanged;

    public void Show(Spot spot, string about, string worked, string? way, bool open)
    {
        if ((spot, about, worked, way ?? "", open) == (Spot, About, Worked, Way, Open == Visibility.Visible)) return;
        (Spot, About, Worked, Way, Open) = (spot, about, worked, way ?? "", open ? Visibility.Visible : Visibility.Collapsed);
        PropertyChanged?.Invoke(this, new(null));
    }
}

/// <summary>What is on the air and where, as src/pages/Shack.tsx.</summary>
public sealed partial class ShackPage : Page
{
    private const double Wide = 900;

    private static readonly int[] Powers = [5, 10, 25, 50, 100, 200, 400, 1000];
    private static readonly (int Gain, string Name)[] Antennas = [(0, "Vertical or low wire"), (2, "Dipole"), (7, "Beam")];

    private sealed record Chosen(Found Found, string? Spot = null);

    private readonly WorldMap map = new();
    private readonly ObservableCollection<SpotRow> rows = [];
    private readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromSeconds(1) };
    private readonly List<Border> cells = [];
    private readonly (TextBlock Value, TextBlock Name)[] clocks;

    private Chosen? target;

    /// <summary>Where the pin was moved, or null while it is at the station.</summary>
    private Point? moved;

    /// <summary>The hour that the forecast is for, or null for the current one.</summary>
    private int? hour;

    /// <summary>The last forecasts, and what they are for.</summary>
    private Reach? reach;
    private IReadOnlyList<float[]>? chart;
    private object? reachFor, chartFor;
    private CancellationTokenSource reaching = new(), charting = new(), following = new();
    private Feed<List<Spot>>? spots;
    private bool filling, wide = true;
    private long minute;

    public ShackPage()
    {
        InitializeComponent();
        clocks = [.. Enumerable.Range(0, 4).Select(i => (Practice.Ui.Text("", i == 0 ? "Title" : "Subtitle"), Practice.Ui.Hint("")))];
        foreach (var (value, name) in clocks)
        {
            value.FontFamily = (FontFamily)Application.Current.Resources["CopyFont"];
            value.TextWrapping = name.TextWrapping = TextWrapping.NoWrap;
            var clock = Practice.Ui.Stack(0, value, name);
            clock.VerticalAlignment = VerticalAlignment.Bottom;
            Clocks.Children.Add(clock);
        }
        MapHolder.Child = map;
        MapHolder.SizeChanged += (_, _) => FitMap();
        map.SpotChosen += at => Choose(Listed().First(x => x.Place == at));
        map.PointChosen += at => Aim(new(new(Geo.ToLocator(at), at)));
        map.PinMoved += at =>
        {
            moved = at;
            Show();
        };
        map.Zoomed += ShowZoom;
        filling = true;
        ReachBand.ItemsSource = Forecast.Bands.Select(x => x.Band).ToList();
        Kind.ItemsSource = new[] { "Morse", "Voice", "FT8" };
        Watts.ItemsSource = Powers.Select(x => $"{x} W").ToList();
        Antenna.ItemsSource = Antennas.Select(x => x.Name).ToList();
        Band.ItemsSource = Spots.Bands.Prepend("All bands").ToList();
        filling = false;
        List.ItemsSource = rows;
        MakeChart();
        timer.Tick += (_, _) => Tick();
        ActualThemeChanged += (_, _) => Show();
        App.Feeds.Weather.Changed += Show;
        App.Feeds.Sunspots.Changed += Show;
        var log = new Refresh(DispatcherQueue, Show);
        App.Log.Changed += log.Ask;
        App.Store.Changed += before =>
        {
            if (before.Shack != App.Store.Current.Shack) Show();
        };
        var leave = new KeyboardAccelerator { Key = Windows.System.VirtualKey.Escape };
        leave.Invoked += (_, e) =>
        {
            if (Full.Visibility != Visibility.Visible) return;
            Fill(false);
            e.Handled = true;
        };
        KeyboardAccelerators.Add(leave);
        KeyboardAcceleratorPlacementMode = KeyboardAcceleratorPlacementMode.Hidden;
    }

    private static ShackSettings Settings => App.Store.Current.Shack;

    private static void Change(Func<ShackSettings, ShackSettings> patch) => App.Store.Change(x => x with { Shack = patch(x.Shack) });

    private static Visibility If(bool shown) => shown ? Visibility.Visible : Visibility.Collapsed;

    private Found? Station => Places.Find(Settings.Station);

    private Point? Pin => moved ?? Station?.At;

    protected override void OnNavigatedTo(NavigationEventArgs e)
    {
        following = new();
        _ = App.Feeds.Weather.Follow(following.Token);
        _ = App.Feeds.Sunspots.Follow(following.Token);
        spots = null;
        timer.Start();
        Show();
    }

    protected override void OnNavigatedFrom(NavigationEventArgs e)
    {
        if (Full.Visibility == Visibility.Visible) Fill(false);
        timer.Stop();
        following.Cancel();
        if (spots != null) spots.Changed -= Show;
        spots = null;
    }

    private void Tick()
    {
        ShowClocks();
        if (Utc.Now / 60_000 != minute) Show();
    }

    private void ShowClocks()
    {
        var now = DateTimeOffset.Now;
        (clocks[0].Value.Text, clocks[0].Name.Text) = ($"{now.UtcDateTime:HH:mm:ss}", $"UTC, {now.UtcDateTime.ToString("ddd d MMM", CultureInfo.CurrentCulture)}");
        (clocks[1].Value.Text, clocks[1].Name.Text) = (now.ToString("t", CultureInfo.CurrentCulture), "Local");
    }

    /// <summary>Shows the spots that the settings ask for.</summary>
    private void Follow()
    {
        var feed = App.Feeds.Of(Settings.Source, Settings.Band);
        if (feed == spots) return;
        if (spots != null) spots.Changed -= Show;
        spots = feed;
        spots.Changed += Show;
        _ = FollowWhile(feed);
    }

    private async Task FollowWhile(Feed<List<Spot>> feed)
    {
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(following.Token);
        void Look()
        {
            if (spots != feed) stop.Cancel();
        }
        switched?.Invoke();
        switched += Look;
        await feed.Follow(stop.Token);
        switched -= Look;
    }

    /// <summary>Called when other spots are asked for.</summary>
    private event Action? switched;

    private List<Spot> Listed() =>
        [.. (spots?.Data ?? []).Where(x => (!Settings.Morse || x.Mode == "CW") && (Settings.Band.Length == 0 || Contacts.BandFor(x.Khz) == Settings.Band))];

    private static string Ago(long time)
    {
        var minutes = Math.Max(0, (Utc.Now - time) / 60_000);
        return minutes < 60 ? $"{minutes} min" : minutes < 48 * 60 ? $"{minutes / 60} h" : $"{minutes / 60 / 24} days";
    }

    /// <summary>When something was fetched, or that it can't be.</summary>
    private static string Updated(DateTime? at, bool failed)
    {
        if (at is not { } time) return failed ? "No connection" : "Loading…";
        var ms = new DateTimeOffset(time).ToUnixTimeMilliseconds();
        return failed ? $"No connection, last updated {Ago(ms)} ago" : $"Updated at {Utc.Clock(ms)} UTC";
    }

    private static string Length(double km)
    {
        var miles = Settings.Units == Units.Miles;
        return $"{(miles ? km / 1.609344 : km):N0} {(miles ? "mi" : "km")}";
    }

    private static string Degrees(double x) => $"{(int)Math.Round(x) % 360:000}°";

    private static DateTime HourOf(DateTime now, int? hour) => hour is { } h ? now.Date.AddHours(h) : now;

    /// <summary>Shows everything as it is now.</summary>
    private void Show()
    {
        if (!timer.IsEnabled) return;
        filling = true;
        minute = Utc.Now / 60_000;
        Follow();
        var (now, station, pin, settings) = (DateTime.UtcNow, Station, Pin, Settings);
        Own.Label = settings.Station.Length > 0 ? settings.Station : "Your station";
        EnterStation.Visibility = If(station == null);

        ShowClocks();
        foreach (var (i, name, rising) in new[] { (2, "Sunrise", true), (3, "Sunset", false) })
        {
            var time = station == null ? null : Geo.NextSun(station.At, Utc.Now, rising);
            (clocks[i].Value.Text, clocks[i].Name.Text) = (time is { } at ? Utc.Clock(at) : "–", name);
            ((FrameworkElement)Clocks.Children[i]).Visibility = If(station != null);
        }

        // How far away the target is, and in which direction.
        string? way = null;
        if (pin is { } from && target is { } aimed)
        {
            var rough = aimed.Found.Rough || (moved == null && station?.Rough == true);
            way = $"{(rough ? "About " : "")}{Length(Geo.DistanceKm(from, aimed.Found.At))} at {Degrees(Geo.Bearing(from, aimed.Found.At))}";
        }
        TargetCard.Visibility = If(target != null);
        if (target is { } shown)
        {
            var sun = Geo.Height(shown.Found.At, Geo.Overhead(Utc.Now));
            TargetName.Text = shown.Found.Name;
            (TargetWhere.Text, TargetWhere.Visibility) = (shown.Found.Where ?? "", If(shown.Found.Where != null));
            (TargetWay.Text, TargetWay.Visibility) = (way ?? "", If(way != null));
            TargetLong.Visibility = If(way != null);
            if (pin is { } p) TargetLong.Text = $"Long path: {Length(Geo.AroundKm - Geo.DistanceKm(p, shown.Found.At))} at {Degrees(Geo.Bearing(p, shown.Found.At) + 180)}";
            TargetLight.Text = $"{Geo.ToLocator(shown.Found.At)[..(shown.Found.Rough ? 4 : 6)]}, {(sun > Geo.Horizon ? "day" : sun > -6 ? "gray line" : "night")}";
        }

        var worked = Contacts.WorkedBands(App.Log.Current.Contacts);
        var listed = Listed();
        ShowSpots(listed, worked, way);
        ShowForecast(now, pin);
        ShowWeather();
        map.Shown = new()
        {
            Time = new DateTimeOffset(HourOf(now, hour)).ToUnixTimeMilliseconds() / 60_000 * 60_000,
            Station = station?.At,
            Target = target?.Found.At,
            Pin = pin,
            Reach = settings.Reach ? reach : null,
            Spots = listed.Where(x => x.Place != null).GroupBy(x => x.Place!.Value)
                .ToDictionary(x => x.Key, x => x.All(y => worked.ContainsKey(Contacts.BaseCall(y.Call)))),
        };
        ShowMarks(listed.Any(x => worked.ContainsKey(Contacts.BaseCall(x.Call))), station != null);
        ShowZoom();
        filling = false;
    }

    private void ShowSpots(List<Spot> listed, Dictionary<string, HashSet<string>> worked, string? way)
    {
        From.SelectedIndex = (int)Settings.Source;
        Band.SelectedItem = Settings.Band.Length == 0 ? "All bands" : Settings.Band;
        Morse.IsChecked = Settings.Morse;
        var updated = Updated(spots?.At, spots?.Failed == true);
        SpotsSay.Text = listed.Count == 0 && spots is { Data: not null, Failed: false } ? $"No spots right now. {updated}" : updated;

        // Rows that stay are kept, so that the list doesn't jump.
        for (var i = 0; i < listed.Count; i++)
        {
            var at = i;
            while (at < rows.Count && rows[at].Spot.Id != listed[i].Id) at++;
            if (at == rows.Count) rows.Insert(i, new(listed[i]));
            else if (at != i) rows.Move(at, i);
        }
        while (rows.Count > listed.Count) rows.RemoveAt(rows.Count - 1);
        foreach (var (row, spot) in rows.Zip(listed))
        {
            var known = worked.TryGetValue(Contacts.BaseCall(spot.Call), out var bands);
            var open = target?.Spot == spot.Id;
            row.Show(
                spot, spot.Mode.Length > 0 ? $"{spot.Mode}, {Ago(spot.Time)}" : Ago(spot.Time),
                !known ? "" : bands!.Contains(Contacts.BandFor(spot.Khz)) ? SpotRow.OnBand : SpotRow.Elsewhere, open ? way : null, open);
        }
        List.SelectedItem = target?.Spot is { } id ? rows.FirstOrDefault(x => x.Spot.Id == id) : null;
    }

    private string ForecastBand => Forecast.Bands.Any(x => x.Band == Settings.ReachBand) ? Settings.ReachBand : "20 m";

    private void ShowForecast(DateTime now, Point? pin)
    {
        var (settings, band, at) = (Settings, ForecastBand, hour ?? now.Hour);
        var month = now.ToString("MMMM", CultureInfo.CurrentCulture);
        var from = moved is { } there ? Geo.ToLocator(there) : settings.Station;
        ForecastFor.Text = pin == null ? "Enter your station, or choose a place on the map."
            : target == null ? $"{month}, from {from}" : $"{month}, from {from} to {target.Found.Name}";
        Disturbed.IsOpen = App.Feeds.Weather.Data?.Disturbed == true;
        (Hour.Value, Hour.Header) = (at, $"Hour: {at:00}:00 UTC");
        ThisHour.IsEnabled = hour != null;
        ReachBand.SelectedItem = band;
        Kind.SelectedIndex = (int)settings.Mode;
        Watts.SelectedItem = $"{settings.Watts} W";
        Antenna.SelectedIndex = Array.FindIndex(Antennas, x => x.Gain == settings.Gain);
        ShowReach.IsOn = settings.Reach;
        PinToTarget.Visibility = If(pin != null && target != null && moved != target.Found.At);
        if (target != null) PinToTarget.Content = $"Move pin to {target.Found.Name}";
        PinHome.Visibility = If(moved != null && Station != null);

        var conditions = Conditions.Of(settings, now, App.Feeds.Sunspots.Data);
        if (pin is { } start && settings.Reach) Work(ref reachFor, ref reaching, (conditions, start, band, at), stop => FindReach(conditions, start, band, at, stop));
        else if (reachFor != null) (reachFor, reach) = (null, null);
        if (pin is { } begin && target is { } end) Work(ref chartFor, ref charting, (conditions, begin, end.Found.At), stop => FindChart(conditions, begin, end.Found.At, stop));
        else if (chartFor != null) (chartFor, chart) = (null, null);
        ShowChart(now.Hour, at, band);
    }

    /// <summary>Starts a forecast, unless the last one was for the same.</summary>
    private static void Work(ref object? last, ref CancellationTokenSource running, object wanted, Func<CancellationToken, Task> start)
    {
        if (wanted.Equals(last)) return;
        last = wanted;
        running.Cancel();
        running = new();
        _ = start(running.Token);
    }

    private async Task FindReach(Conditions conditions, Point from, string band, int at, CancellationToken stop)
    {
        try
        {
            await Forecast.Reach(conditions, from, band, at, found =>
            {
                reach = found;
                Show();
            }, stop);
        }
        catch (OperationCanceledException)
        {
            // Another one is wanted.
        }
    }

    private async Task FindChart(Conditions conditions, Point from, Point to, CancellationToken stop)
    {
        try
        {
            chart = await Forecast.Chart(conditions, from, to, stop);
            if (!stop.IsCancellationRequested) Show();
        }
        catch (OperationCanceledException)
        {
            // Another one is wanted.
        }
    }

    /// <summary>Bands from top to bottom, and hours from left to right.</summary>
    private void MakeChart()
    {
        Chart.ColumnDefinitions.Add(new() { Width = new(44) });
        for (var i = 0; i < 24; i++) Chart.ColumnDefinitions.Add(new());
        Chart.RowDefinitions.Add(new() { Height = GridLength.Auto });
        for (var h = 0; h < 24; h += 6)
        {
            var label = Practice.Ui.Hint($"{h:00}");
            Grid.SetColumn(label, h + 1);
            Grid.SetColumnSpan(label, 3);
            Chart.Children.Add(label);
        }
        for (var i = 0; i < Forecast.Bands.Count; i++)
        {
            Chart.RowDefinitions.Add(new() { Height = new(24) });
            var label = Practice.Ui.Hint(Forecast.Bands[i].Band);
            label.VerticalAlignment = VerticalAlignment.Center;
            Grid.SetRow(label, i + 1);
            Chart.Children.Add(label);
            for (var h = 0; h < 24; h++)
            {
                var cell = new Border { CornerRadius = new(3) };
                Grid.SetRow(cell, i + 1);
                Grid.SetColumn(cell, h + 1);
                cells.Add(cell);
                Chart.Children.Add(cell);
            }
        }
    }

    private void ShowChart(int now, int at, string band)
    {
        ChartPart.Visibility = If(chart != null);
        ChartHint.Visibility = If(Pin != null && target == null);
        FillLegend(ReachLegend, $"Days {band} should reach:", Settings.Reach && Pin != null);
        FillLegend(ChartLegend, "Days it should work:", true);
        if (chart == null) return;
        var steps = WorldMap.Steps(ActualTheme).ToList();
        var empty = WorldMap.Empty(ActualTheme);
        var ink = ChartSays.Foreground;
        for (var i = 0; i < cells.Count; i++)
        {
            var (row, h) = (i / 24, i % 24);
            var level = Forecast.LevelOf(chart[row][h]);
            var marked = h == at && Forecast.Bands[row].Band == band;
            cells[i].Background = level < 0 ? empty : steps[level];
            (cells[i].BorderBrush, cells[i].BorderThickness) = (ink, new(marked ? 2 : 0));
            ToolTipService.SetToolTip(cells[i], $"{Forecast.Bands[row].Band} at {h:00}:00 UTC: {chart[row][h]:0}%");
        }
        var chosen = Forecast.Bands.ToList().FindIndex(x => x.Band == band);
        ChartSays.Text = $"{band} at {at:00}:00 UTC: {chart[chosen][at]:0}% of days";
        AutomationProperties.SetName(Chart, "Days that each band should work, by hour. " + string.Join(". ", Forecast.Bands.Select((x, i) =>
        {
            var best = Array.IndexOf(chart[i], chart[i].Max());
            return $"{x.Band}, best at {best:00}:00 UTC with {chart[i][best]:0}%";
        })));
    }

    private void FillLegend(Practice.Wrap legend, string text, bool shown)
    {
        legend.Children.Clear();
        if (!shown) return;
        legend.Children.Add(Practice.Ui.Hint(text));
        var row = Practice.Ui.Row(2, Practice.Ui.Hint($"{Forecast.Levels[0]}%  "));
        foreach (var step in WorldMap.Steps(ActualTheme)) row.Children.Add(new Border { Width = 16, Height = 12, CornerRadius = new(2), Background = step });
        row.Children.Add(Practice.Ui.Hint($"  {Forecast.Levels[^1]}%"));
        legend.Children.Add(row);
    }

    /// <summary>What the marks on the map mean.</summary>
    private void ShowMarks(bool worked, bool station)
    {
        Marks.Children.Clear();
        void Mark(string name, Border sign)
        {
            (sign.Width, sign.Height, sign.VerticalAlignment) = (12, 12, VerticalAlignment.Center);
            Marks.Children.Add(Practice.Ui.Row(6, sign, Practice.Ui.Hint(name)));
        }
        static Border Filled(Ink ink, double round)
        {
            var sign = Practice.Ui.Fill(ink);
            sign.CornerRadius = new(round);
            return sign;
        }
        Mark("Spots", Filled(Ink.Accent, 6));
        if (worked) Mark("Worked", new() { BorderBrush = Filled(Ink.Accent, 6).Background, BorderThickness = new(3), CornerRadius = new(6) });
        if (station) Mark("Your station", Filled(Ink.Normal, 2));
        Mark("Sun overhead", new() { Background = new SolidColorBrush(WorldMap.SunColor), CornerRadius = new(6) });
        Mark("Gray line", new() { Background = new SolidColorBrush(Windows.UI.Color.FromArgb(0xA0, 0xD9, 0x8A, 0x2B)), CornerRadius = new(2) });
    }

    private void ShowWeather()
    {
        var feed = App.Feeds.Weather;
        var x = feed.Data;
        Figures.Children.Clear();
        void Figure(string name, string? value, bool high = false)
        {
            var text = Practice.Ui.Text(value ?? "–", "Subtitle");
            var sign = new FontIcon { Glyph = "\uE7BA", FontSize = 16, Visibility = If(high) };
            AutomationProperties.SetName(sign, "High");
            Figures.Children.Add(Practice.Ui.Stack(0, Practice.Ui.Row(8, text, sign), Practice.Ui.Hint(name)));
        }
        Figure("Solar flux", x?.Flux?.ToString(CultureInfo.CurrentCulture));
        Figure("Sunspots", x?.Sunspots?.ToString(CultureInfo.CurrentCulture));
        Figure("K index", x?.K?.ToString("0.#", CultureInfo.CurrentCulture), x?.K >= 5);
        Figure("A index", x?.A?.ToString(CultureInfo.CurrentCulture));
        Figure("X-rays", x?.Xray, x?.Xray is ['M' or 'X', ..]);
        Figure("Solar wind", x?.Wind is { } wind ? $"{wind} km/s" : null);
        Figure("Radio blackout", x?.Blackout is { } blackout ? $"R{blackout}" : null, x?.Blackout > 0);
        Figure("Magnetic storm", x?.Storm is { } storm ? $"G{storm}" : null, x?.Storm > 0);
        WeatherSays.Text = Updated(feed.At, feed.Failed);
    }

    private void Choose(Spot spot)
    {
        if (spot.Place is not { } at) return;
        var where = spot.Reference != null ? $"{spot.Where} ({spot.Reference})" : spot.Where;
        Aim(new(new(spot.Call, at, where) { Rough = spot.Reference == null }, spot.Id));
        if (rows.FirstOrDefault(x => x.Spot.Id == spot.Id) is { } row) List.ScrollIntoView(row);
    }

    private void Aim(Chosen? to)
    {
        target = to;
        (chartFor, chart) = (null, null);
        Show();
    }

    private void OnSpot(object sender, SelectionChangedEventArgs e)
    {
        if (!filling && List.SelectedItem is SpotRow row) Choose(row.Spot);
    }

    private async void OnLog(object sender, RoutedEventArgs e)
    {
        var spot = ((SpotRow)((FrameworkElement)sender).Tag).Spot;
        await ContactDialog.Show(this, new Draft
        {
            Call = spot.Call, Khz = spot.Khz, Mode = Contacts.Modes.Contains(spot.Mode) ? spot.Mode : null, Reference = spot.Reference ?? "",
        });
    }

    private void OnCloseTarget(object sender, RoutedEventArgs e) => Aim(null);

    private void OnFilter(object sender, SelectionChangedEventArgs e)
    {
        if (filling || From.SelectedIndex < 0 || Band.SelectedIndex < 0) return;
        Change(x => x with { Source = (Source)From.SelectedIndex, Band = Band.SelectedIndex == 0 ? "" : (string)Band.SelectedItem });
    }

    private void OnMorse(object sender, RoutedEventArgs e) => Change(x => x with { Morse = Morse.IsChecked == true });

    private void OnForecast(object sender, SelectionChangedEventArgs e)
    {
        if (filling) return;
        Change(x => x with
        {
            ReachBand = ReachBand.SelectedItem as string ?? x.ReachBand,
            Mode = Kind.SelectedIndex >= 0 ? (ForecastMode)Kind.SelectedIndex : x.Mode,
            Watts = Watts.SelectedIndex >= 0 ? Powers[Watts.SelectedIndex] : x.Watts,
            Gain = Antenna.SelectedIndex >= 0 ? Antennas[Antenna.SelectedIndex].Gain : x.Gain,
        });
    }

    private void OnReach(object sender, RoutedEventArgs e)
    {
        if (!filling) Change(x => x with { Reach = ShowReach.IsOn });
    }

    private void SetHour(int to)
    {
        hour = to == DateTime.UtcNow.Hour ? null : to;
        Show();
    }

    private void OnHour(object sender, RangeBaseValueChangedEventArgs e)
    {
        if (!filling) SetHour((int)Math.Round(e.NewValue));
    }

    private void OnThisHour(object sender, RoutedEventArgs e) => SetHour(DateTime.UtcNow.Hour);

    private void OnChart(object sender, TappedRoutedEventArgs e)
    {
        if (e.OriginalSource is not Border cell || cells.IndexOf(cell) is not (>= 0 and var i)) return;
        hour = i % 24 == DateTime.UtcNow.Hour ? null : i % 24;
        Change(x => x with { ReachBand = Forecast.Bands[i / 24].Band });
        Show();
    }

    private void OnPinToTarget(object sender, RoutedEventArgs e)
    {
        moved = target?.Found.At;
        Show();
    }

    private void OnPinHome(object sender, RoutedEventArgs e)
    {
        moved = null;
        Show();
    }

    /// <summary>Keeps the shape of the map, except where it has the whole screen.</summary>
    private void FitMap()
    {
        var height = Full.Visibility == Visibility.Visible ? double.NaN : MapHolder.ActualWidth / WorldMap.Shape;
        if (!height.Equals(map.Height)) map.Height = height;
    }

    private void OnLess(object sender, RoutedEventArgs e) => map.ZoomBy(1 / 1.6, target?.Found.At);

    private void OnGreater(object sender, RoutedEventArgs e) => map.ZoomBy(1.6, target?.Found.At);

    private void ShowZoom()
    {
        Less.IsEnabled = map.Position.Zoom > 1;
        Greater.IsEnabled = map.Position.Zoom < Place.Most;
    }

    private void OnFull(object sender, RoutedEventArgs e) => Fill(Full.Visibility != Visibility.Visible);

    private void Fill(bool on)
    {
        if (on)
        {
            MapPlace.Child = null;
            Full.Children.Add(MapPart);
        }
        else
        {
            Full.Children.Clear();
            MapPlace.Child = MapPart;
        }
        (Full.Visibility, Whole.Visibility) = (If(on), If(!on));
        FullSign.Glyph = on ? "\uE73F" : "\uE740";
        AutomationProperties.SetName(FullButton, on ? "Exit full screen" : "Full screen");
        ToolTipService.SetToolTip(FullButton, on ? "Exit full screen" : "Full screen");
        App.Window.Fill(on);
        FitMap();
    }

    private void OnPart(SelectorBar sender, SelectorBarSelectionChangedEventArgs e)
    {
        var part = Parts.Items.IndexOf(Parts.SelectedItem);
        SpotPart.Visibility = If(part == 0);
        ForecastPlace.Visibility = If(part == 1);
        WeatherPart.Visibility = If(part == 2);
    }

    /// <summary>In a narrow window, what is beside the map goes under it.</summary>
    private void OnSize(object sender, SizeChangedEventArgs e)
    {
        if (Full.Visibility == Visibility.Visible || e.NewSize.Width >= Wide == wide) return;
        wide = !wide;
        SideColumn.Width = new(wide ? 360 : 0);
        if (wide)
        {
            Main.Children.Remove(Side);
            SidePlace.Child = Side;
            ForecastPlace.Child = null;
            Main.Children.Add(ForecastPart);
            if (Parts.SelectedItem == ForecastTab) Parts.SelectedItem = Parts.Items[0];
        }
        else
        {
            SidePlace.Child = null;
            Main.Children.Remove(ForecastPart);
            ForecastPlace.Child = ForecastPart;
            Main.Children.Add(Side);
        }
        ForecastTab.Visibility = If(!wide);
        List.MaxHeight = wide ? double.PositiveInfinity : 480;
    }

    private async void OnFind(object sender, RoutedEventArgs e)
    {
        if (await PlaceDialog.Ask(this, "Find a place", "Find") is var (_, found)) Aim(new(found));
    }

    private async void OnOwn(object sender, RoutedEventArgs e)
    {
        var units = new ComboBox { Header = "Distances in", ItemsSource = new[] { "Kilometers", "Miles" }, SelectedIndex = (int)Settings.Units };
        units.SelectionChanged += (_, _) => Change(x => x with { Units = (Units)units.SelectedIndex });
        if (await PlaceDialog.Ask(this, "Your station", "Save", Settings.Station, units, Locate) is not var (typed, found)) return;
        // A callsign or a rough locator stays as it was typed.
        Change(x => x with { Station = Places.Find(typed) != null && !found.City ? Places.Tidy(typed) : Geo.ToLocator(found.At) });
    }

    /// <summary>Finds where the computer is, or null.</summary>
    private static async Task<Point?> Locate()
    {
        try
        {
            if (await Geolocator.RequestAccessAsync() != GeolocationAccessStatus.Allowed) return null;
            var at = (await new Geolocator().GetGeopositionAsync(TimeSpan.FromHours(1), TimeSpan.FromSeconds(20))).Coordinate.Point.Position;
            return new(at.Latitude, at.Longitude);
        }
        catch (Exception)
        {
            // Windows says in many ways that it can't.
            return null;
        }
    }
}

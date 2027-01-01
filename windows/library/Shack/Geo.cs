using System.Globalization;
using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

// The same as src/shack/geo.ts, sun.ts and view.ts.

/// <summary>Degrees north and east.</summary>
public readonly record struct Point(double Lat, double Lon);

public static partial class Geo
{
    private const double Radians = Math.PI / 180;
    private const double EarthKm = 6371;
    public const double AroundKm = 2 * Math.PI * EarthKm;

    internal static double Sin(double degrees) => Math.Sin(degrees * Radians);
    internal static double Cos(double degrees) => Math.Cos(degrees * Radians);
    private static double Asin(double x) => Math.Asin(Math.Clamp(x, -1, 1)) / Radians;
    private static double Acos(double x) => Math.Acos(Math.Clamp(x, -1, 1)) / Radians;
    private static double Atan2(double y, double x) => Math.Atan2(y, x) / Radians;

    private static double Mod(double x, double by) => ((x % by) + by) % by;

    public static double Wrap(double lon) => Mod(lon + 180, 360) - 180;

    private static double Angle(Point a, Point b) => 2 * Asin(Math.Sqrt(
        Math.Pow(Sin((b.Lat - a.Lat) / 2), 2) + (Cos(a.Lat) * Cos(b.Lat) * Math.Pow(Sin((b.Lon - a.Lon) / 2), 2))));

    public static double DistanceKm(Point a, Point b) => Angle(a, b) * Radians * EarthKm;

    /// <summary>Degrees clockwise from north.</summary>
    public static double Bearing(Point a, Point b)
    {
        var turn = b.Lon - a.Lon;
        return Mod(Atan2(Sin(turn) * Cos(b.Lat), (Cos(a.Lat) * Sin(b.Lat)) - (Sin(a.Lat) * Cos(b.Lat) * Cos(turn))), 360);
    }

    /// <summary>Points along the shortest way, in parts that do not cross the edge of the map.</summary>
    public static List<List<Point>> ShortestPath(Point a, Point b, int steps = 90)
    {
        var whole = Angle(a, b);
        if (whole < 0.01 || whole > 179.9) return [];
        List<List<Point>> parts = [[]];
        for (var i = 0; i <= steps; i++)
        {
            var p = Sin(whole * (1 - ((double)i / steps))) / Sin(whole);
            var q = Sin(whole * i / steps) / Sin(whole);
            var x = (p * Cos(a.Lat) * Cos(a.Lon)) + (q * Cos(b.Lat) * Cos(b.Lon));
            var y = (p * Cos(a.Lat) * Sin(a.Lon)) + (q * Cos(b.Lat) * Sin(b.Lon));
            var point = new Point(Atan2((p * Sin(a.Lat)) + (q * Sin(b.Lat)), Math.Sqrt((x * x) + (y * y))), Atan2(y, x));
            if (parts[^1].Count > 0 && Math.Abs(parts[^1][^1].Lon - point.Lon) > 180)
            {
                // Drawn up to the edge on both sides.
                var last = parts[^1][^1];
                var side = last.Lon > 0 ? 180.0 : -180.0;
                var lat = last.Lat + ((point.Lat - last.Lat) * (side - last.Lon) / (point.Lon + (2 * side) - last.Lon));
                parts[^1].Add(new(lat, side));
                parts.Add([new(lat, -side)]);
            }
            parts[^1].Add(point);
        }
        return parts;
    }

    [GeneratedRegex("^[A-R]{2}[0-9]{2}(?:[A-X]{2})?$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex Locator();

    public static bool IsLocator(string text) => Locator().IsMatch(text);

    /// <summary>The Maidenhead locator of a point, in six characters.</summary>
    public static string ToLocator(Point at)
    {
        var x = Math.Min(Wrap(at.Lon) + 180, 359.999);
        var y = Math.Clamp(at.Lat + 90, 0, 179.999);
        return new string(
        [
            (char)('A' + (int)(x / 20)), (char)('A' + (int)(y / 10)),
            (char)('0' + (int)(x % 20 / 2)), (char)('0' + (int)(y % 10)),
            (char)('a' + (int)(x % 2 * 12)), (char)('a' + (int)(y % 1 * 24)),
        ]);
    }

    /// <summary>The middle of a locator's square.</summary>
    public static Point FromLocator(string text)
    {
        var n = text.ToUpperInvariant().Select(x => x - (char.IsDigit(x) ? '0' : 'A')).ToArray();
        var fine = n.Length == 6;
        return new(
            (n[1] * 10) + n[3] + (fine ? (n[5] + 0.5) / 24 : 0.5) - 90,
            (n[0] * 20) + (n[2] * 2) + (fine ? (n[4] + 0.5) / 12 : 1) - 180);
    }

    [GeneratedRegex("[°'′\"″\\s]+")]
    private static partial Regex Marks();

    [GeneratedRegex("^[+-]?[0-9]+(\\.[0-9]+)?$")]
    private static partial Regex Signed();

    [GeneratedRegex("^[0-9]+(\\.[0-9]+)?$")]
    private static partial Regex Plain();

    /// <summary>Degrees, with minutes and seconds if they are given.</summary>
    private static double? Degrees(string text, int most)
    {
        var parts = Marks().Replace(text, " ").Trim().Split(' ');
        if (parts.Length > 3 || !Signed().IsMatch(parts[0]) || !parts.Skip(1).All(x => Plain().IsMatch(x))) return null;
        double At(int i) => i < parts.Length ? double.Parse(parts[i], CultureInfo.InvariantCulture) : 0;
        if (At(1) >= 60 || At(2) >= 60) return null;
        var size = Math.Abs(At(0)) + (At(1) / 60) + (At(2) / 3600);
        return size > most ? null : parts[0][0] == '-' ? -size : size;
    }

    [GeneratedRegex("^([^NSEW]+)([NS])[\\s,;]*([^NSEW]+)([EW])$")]
    private static partial Regex Lettered();

    [GeneratedRegex("^([^,;]+)[,;]([^,;]+)$|^(\\S+)\\s+(\\S+)$")]
    private static partial Regex Two();

    /// <summary>Reads latitude and longitude, such as 51.5, -0.12 or 51°30'N 0°7'W.</summary>
    public static Point? ReadPoint(string text)
    {
        var clean = text.Trim().ToUpperInvariant();
        var (lettered, two) = (Lettered().Match(clean), Two().Match(clean));
        var (north, east) = lettered.Success ? (lettered.Groups[1].Value, lettered.Groups[3].Value)
            : two.Success ? (two.Groups[1].Value + two.Groups[3].Value, two.Groups[2].Value + two.Groups[4].Value) : ("", "");
        if (Degrees(north, 90) is not { } lat || Degrees(east, 180) is not { } lon) return null;
        return new(lettered.Groups[2].Value == "S" ? -lat : lat, lettered.Groups[4].Value == "W" ? -lon : lon);
    }

    private const double Day = 24 * 60 * 60 * 1000;
    private static readonly long Epoch = new DateTimeOffset(2000, 1, 1, 12, 0, 0, TimeSpan.Zero).ToUnixTimeMilliseconds();

    /// <summary>Where the sun is overhead, to within a few hundredths of a degree.</summary>
    public static Point Overhead(double time)
    {
        var days = (time - Epoch) / Day;
        var mean = 357.529 + (0.98560028 * days);
        var lon = 280.459 + (0.98564736 * days) + (1.915 * Sin(mean)) + (0.02 * Sin(2 * mean));
        var tilt = 23.439 - (0.00000036 * days);
        var ascension = Atan2(Cos(tilt) * Sin(lon), Cos(lon));
        var sidereal = 15 * (18.697374558 + (24.06570982441908 * days));
        return new(Asin(Sin(tilt) * Sin(lon)), Wrap(ascension - sidereal));
    }

    /// <summary>Degrees of the sun above the horizon.</summary>
    public static double Height(Point at, Point sun) =>
        Asin((Sin(at.Lat) * Sin(sun.Lat)) + (Cos(at.Lat) * Cos(sun.Lat) * Cos(at.Lon - sun.Lon)));

    /// <summary>The upper edge of the sun touches the horizon here, as the air bends its light.</summary>
    public const double Horizon = -0.833;

    /// <summary>The next sunrise, or sunset, or null when there is none within a day.</summary>
    public static long? NextSun(Point at, long now, bool rising)
    {
        var side = rising ? -1 : 1;
        // Towards the time at which the sun is where it rises or sets, which moves a little by then.
        double? time = null;
        for (var i = 0; i < 6; i++)
        {
            var sun = Overhead(time ?? now);
            var x = (Sin(Horizon) - (Sin(at.Lat) * Sin(sun.Lat))) / (Cos(at.Lat) * Cos(sun.Lat));
            if (Math.Abs(x) > 1) return null;
            var turn = Wrap(sun.Lon - (at.Lon - (side * Acos(x))));
            time = time is { } last ? last + (turn / 360 * Day) : now + (Mod(turn, 360) / 360 * Day);
        }
        return (long)(time!.Value < now ? time.Value + Day : time.Value);
    }
}

/// <summary>The part of the map that is shown, in degrees from its top left corner.</summary>
public readonly record struct View(double Left, double Top, double Width, double Height)
{
    /// <summary>The middle of what is shown, which can differ from the place that was asked for near the sides.</summary>
    public Place Place => new(360 / Width, Left + (Width / 2), Top + (Height / 2));

    /// <summary>Larger or smaller, with one point staying where it is.</summary>
    public Place Zoom(double by, double x, double y)
    {
        var now = Place;
        var zoom = Math.Clamp(now.Zoom * by, 1, Place.Most);
        var scale = now.Zoom / zoom;
        return new(zoom, x + ((now.X - x) * scale), y + ((now.Y - y) * scale));
    }

    public Place Zoom(double by) => Zoom(by, Place.X, Place.Y);
}

/// <summary>The middle of the view, and how many times larger it is than the whole width.</summary>
public readonly record struct Place(double Zoom, double X, double Y)
{
    /// <summary>The map is without the ends of the Arctic and Antarctic.</summary>
    public const double Top = 5;
    public const double Tall = 165;
    public const double Most = 16;

    public static readonly Place Start = new(1, 180, 87.5);

    /// <summary>The view for a map of this shape, which is its width over its height, kept on the map.</summary>
    public View View(double shape)
    {
        var width = 360 / Zoom;
        var height = width / shape;
        return new(
            Math.Clamp(X - (width / 2), 0, 360 - width),
            height >= Tall ? Top + ((Tall - height) / 2) : Math.Clamp(Y - (height / 2), Top, Top + Tall - height),
            width,
            height);
    }
}

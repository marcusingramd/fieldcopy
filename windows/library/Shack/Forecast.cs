using System.IO.Compression;

namespace Fieldcopy.Core;

/// <summary>What the forecasts depend on.</summary>
/// <param name="Month">From 1.</param>
/// <param name="Sunspots">Smoothed over a year.</param>
/// <param name="Power">In dB over 1 kW, with the antenna's gain.</param>
/// <param name="Needed">The signal needed, in dB over the noise in 1 Hz.</param>
public sealed record Conditions(int Month, int Sunspots, double Power, double Needed)
{
    /// <summary>P.533 is based on the older sunspot number, which is about 0.7 of the one in use since 2015.</summary>
    private const double Older = 0.7;

    /// <summary>About the middle of the solar cycle, for when NOAA's forecast can't be had.</summary>
    private const double Typical = 80;

    /// <summary>For the month of a time.</summary>
    public static Conditions Of(ShackSettings settings, DateTime utc, IReadOnlyDictionary<string, double>? sunspots)
    {
        var number = sunspots?.GetValueOrDefault($"{utc:yyyy-MM}", Typical) ?? Typical;
        var needed = settings.Mode switch { ForecastMode.Voice => 38, ForecastMode.Ft8 => 13, _ => 24 };
        return new(utc.Month, Math.Max(1, (int)Math.Round(number * Older)), (10 * Math.Log10(settings.Watts / 1000.0)) + settings.Gain, needed);
    }
}

/// <summary>The percent of days on which a signal gets through to each place on the map, a step in degrees apart.</summary>
public sealed class Reach(int step, float[] values)
{
    private const int North = 85, South = -80;

    public int Step => step;

    internal static int Across(int step) => (360 + step - 1) / step;
    internal static int Down(int step) => ((North - South) / step) + 1;

    /// <summary>The places of a row, as latitudes and longitudes in turn.</summary>
    internal static float[] Row(int step, int row) =>
        [.. Enumerable.Range(0, Across(step)).SelectMany(i => new float[] { North - (row * step), (i * step) - 180 })];

    private float At(int i, int j) => values[(j * Across(step)) + (((i % Across(step)) + Across(step)) % Across(step))];

    /// <summary>The value anywhere, between the four places around it.</summary>
    public float At(double lat, double lon)
    {
        var x = (lon + 180) / step;
        var y = Math.Clamp((North - lat) / step, 0, Down(step) - 1.0);
        var i = (int)Math.Floor(x);
        var j = Math.Min((int)y, Down(step) - 2);
        var (fx, fy) = ((float)(x - i), (float)(y - j));
        return (((At(i, j) * (1 - fx)) + (At(i + 1, j) * fx)) * (1 - fy))
            + (((At(i, j + 1) * (1 - fx)) + (At(i + 1, j + 1) * fx)) * fy);
    }
}

/// <summary>The band forecast by the ITU's P.533, worked out on the computer.</summary>
public static class Forecast
{
    /// <summary>The bands that P.533 covers, from 2 to 30 MHz, by the frequency that is used for each.</summary>
    public static readonly IReadOnlyList<(string Band, double Mhz)> Bands =
    [
        ("80 m", 3.55), ("60 m", 5.355), ("40 m", 7.03), ("30 m", 10.12), ("20 m", 14.05),
        ("17 m", 18.09), ("15 m", 21.05), ("12 m", 24.9), ("10 m", 28.05),
    ];

    /// <summary>From this many percent of days, the next color, and how strong each one is.</summary>
    public static readonly IReadOnlyList<int> Levels = [10, 30, 50, 70, 90];
    public static readonly IReadOnlyList<double> Strengths = [0.2, 0.36, 0.52, 0.7, 0.9];

    /// <summary>The place in Levels, or -1 below the first.</summary>
    public static int LevelOf(float percent)
    {
        var level = -1;
        while (level + 1 < Levels.Count && percent >= Levels[level + 1]) level++;
        return level;
    }

    private const int Step = 5;

    /// <summary>Held for one short part of the work at a time, so that a newer request doesn't wait for all of an older one.</summary>
    private static readonly Lock Turn = new();
    private static int loaded;

    private static float[] Chances(Conditions c, Point from, float[] places, int hour, double mhz)
    {
        lock (Turn)
        {
            if (loaded != c.Month)
            {
                using var packed = typeof(Forecast).Assembly.GetManifestResourceStream($"month{c.Month:00}")!;
                using var unpacked = new GZipStream(packed, CompressionMode.Decompress);
                using var data = new MemoryStream();
                unpacked.CopyTo(data);
                loaded = Native.LoadForecast(c.Month, data.ToArray()) ? c.Month : 0;
            }
            return Native.Forecast(
                new() { Sunspots = c.Sunspots, Hour = hour, Power = c.Power, Needed = c.Needed, Lat = from.Lat, Lon = from.Lon, Mhz = mhz },
                places);
        }
    }

    /// <summary>For each band, the percent of days for each hour.</summary>
    public static Task<IReadOnlyList<float[]>> Chart(Conditions c, Point from, Point to, CancellationToken stop) => Task.Run<IReadOnlyList<float[]>>(
        () =>
        {
            float[] place = [(float)to.Lat, (float)to.Lon];
            return [.. Bands.Select(band => Enumerable.Range(0, 24).Select(hour =>
            {
                stop.ThrowIfCancellationRequested();
                return Chances(c, from, place, hour, band.Mhz)[0];
            }).ToArray())];
        },
        stop);

    /// <summary>The whole map, a rough one first.</summary>
    public static async Task Reach(Conditions c, Point from, string band, int hour, Action<Reach> ready, CancellationToken stop)
    {
        var mhz = Bands.First(x => x.Band == band).Mhz;
        foreach (var step in new[] { Step * 3, Step })
        {
            var reach = await Task.Run(
                () => new Reach(step, [.. Enumerable.Range(0, Core.Reach.Down(step)).SelectMany(row =>
                {
                    stop.ThrowIfCancellationRequested();
                    return Chances(c, from, Core.Reach.Row(step, row), hour, mhz);
                })]),
                stop);
            if (stop.IsCancellationRequested) return;
            ready(reach);
        }
    }
}

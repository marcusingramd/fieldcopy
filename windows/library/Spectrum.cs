namespace Fieldcopy.Core;

/// <summary>The picture of the sound over time, and how loud it is.</summary>
public sealed class Spectrum
{
    public const int Columns = 480;
    public const int MinHz = 200, MaxHz = 2800;

    /// <summary>These must match src-tauri/decoder/src/picture.rs.</summary>
    private const double Step = 9600.0 / 512, Lowest = 10 * Step;
    private const int ZoomHz = 250;
    private const float RangeDb = 45, SilentDb = -75;

    /// <summary>The first value of a column is the loudness.</summary>
    private static readonly int Rows = Listener.Rows - 1;
    private readonly float[] values = new float[60 * (Rows + 1)];

    /// <summary>How strong each pitch was, from 0 to 255. Written around in a circle, with the highest pitches first.</summary>
    private readonly byte[] strengths = new byte[Columns * Rows];
    private int at;
    private float top = -60;
    private int quiet;

    /// <summary>From 0 to 1.</summary>
    public double Level { get; private set; }

    /// <summary>Whether there has been no sound at all for a while.</summary>
    public bool Silent => quiet > 180;

    /// <summary>The height of the picture.</summary>
    public static int Height => Rows;

    /// <summary>Takes what is new. Returns whether there was any.</summary>
    public bool Read(Listener listener)
    {
        var count = listener.Picture(values);
        for (var column = 0; column < count; column++)
        {
            var all = values.AsSpan(column * (Rows + 1), Rows + 1);
            var loudness = all[0];
            quiet = loudness > SilentDb ? 0 : quiet + 1;
            top = Math.Max(top - 0.05f, -90);
            foreach (var value in all[1..]) top = Math.Max(top, value);
            for (var i = 0; i < Rows; i++)
            {
                var strength = Math.Max(0, 1 - (top - all[1 + i]) / RangeDb);
                strengths[(Rows - 1 - i) * Columns + at] = (byte)(strength * strength * 255);
            }
            at = (at + 1) % Columns;
            Level = Math.Max(Level - 0.02, Math.Clamp((loudness - SilentDb) / 65, 0, 1));
        }
        return count > 0;
    }

    public void Clear()
    {
        Array.Clear(strengths);
        (Level, quiet) = (0, 0);
    }

    /// <summary>Draws it with the oldest at the left, as pixels of blue, green, red and opacity.</summary>
    public void Draw(Span<byte> pixels, byte red, byte green, byte blue)
    {
        for (var row = 0; row < Rows; row++)
        {
            for (var column = 0; column < Columns; column++)
            {
                int strength = strengths[row * Columns + (at + column) % Columns];
                var to = (row * Columns + column) * 4;
                pixels[to] = (byte)(blue * strength / 255);
                pixels[to + 1] = (byte)(green * strength / 255);
                pixels[to + 2] = (byte)(red * strength / 255);
                pixels[to + 3] = (byte)strength;
            }
        }
    }

    /// <summary>The row of a pitch, from the top.</summary>
    public static double RowOf(double hz) => Rows - (hz - Lowest) / Step;

    /// <summary>The pitches to show around a signal. Stays where it is until the signal nears the edge.</summary>
    public static (int Low, int High) Around(int hz, (int Low, int High) now)
    {
        if (now.High - now.Low == ZoomHz * 2 && Math.Abs(hz - (now.Low + now.High) / 2) < ZoomHz * 0.6) return now;
        var low = Math.Clamp(hz - ZoomHz, MinHz, MaxHz - ZoomHz * 2);
        return (low, low + ZoomHz * 2);
    }
}

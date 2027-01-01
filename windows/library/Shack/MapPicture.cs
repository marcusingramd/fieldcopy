using System.Globalization;

namespace Fieldcopy.Core;

/// <summary>A shape of the map, as points in degrees from the top left corner.</summary>
internal sealed class Outline
{
    /// <summary>Across and down in turn.</summary>
    public required float[] Points { get; init; }
    public required bool Closed { get; init; }
    public float Left { get; private init; }
    public float Top { get; private init; }
    public float Right { get; private init; }
    public float Bottom { get; private init; }

    private static Outline Of(List<float> points, bool closed)
    {
        var (across, down) = (points.Where((_, i) => i % 2 == 0), points.Where((_, i) => i % 2 == 1));
        return new() { Points = [.. points], Closed = closed, Left = across.Min(), Right = across.Max(), Top = down.Min(), Bottom = down.Max() };
    }

    /// <summary>Reads the paths that the site draws, which only have straight lines.</summary>
    public static List<Outline> Read(string path)
    {
        var all = new List<Outline>();
        var points = new List<float>();
        var (i, x, y) = (0, 0f, 0f);
        float Number()
        {
            while (path[i] is ' ' or ',') i++;
            var start = i++;
            while (i < path.Length && path[i] is (>= '0' and <= '9') or '.') i++;
            return float.Parse(path.AsSpan(start, i - start), CultureInfo.InvariantCulture);
        }
        void End(bool closed)
        {
            if (points.Count >= 4) all.Add(Of(points, closed));
            points.Clear();
        }
        var command = ' ';
        while (i < path.Length)
        {
            if (char.IsLetter(path[i]))
            {
                command = path[i++];
                if (command is not ('M' or 'L' or 'l' or 'z')) throw new FormatException($"Unknown: {command}");
                if (command == 'M') End(false);
                if (command == 'z') End(true);
                continue;
            }
            if (path[i] == ' ')
            {
                i++;
                continue;
            }
            var (a, b) = (Number(), Number());
            (x, y) = command == 'l' ? (x + a, y + b) : (a, b);
            points.Add(x);
            points.Add(y);
        }
        End(false);
        return all;
    }
}

/// <summary>The land and the borders of countries.</summary>
internal sealed record Outlines(IReadOnlyList<Outline> Land, IReadOnlyList<Outline> Borders)
{
    private static Outlines Read(string name)
    {
        // Each is in quotes.
        var paths = Tables.Text(name).Split('\'').Where(x => x.StartsWith('M')).Select(Outline.Read).ToList();
        return new(paths[0], paths[1]);
    }

    public static readonly Lazy<Outlines> Rough = new(() => Read("land"));
    public static readonly Lazy<Outlines> Fine = new(() => Read("land-fine"));
}

/// <summary>A color, with how strong it is from 0 to 1.</summary>
public readonly record struct Shade(byte R, byte G, byte B, double A = 1);

/// <summary>What the map is drawn in.</summary>
public sealed record MapColors(Shade Sea, Shade Land, Shade Line, Shade Reach, Shade Gray);

/// <summary>Draws the world with day and night, and how far a band reaches.</summary>
public static class MapPicture
{
    /// <summary>Drawn with more detail from this zoom on.</summary>
    private const double Fine = 1.8;

    /// <summary>
    /// Returns rows of blue, green, red and alpha. `thick` is how many pixels wide lines are. The sun is null without day and night.
    /// </summary>
    public static byte[] Draw(View view, int width, int height, double thick, MapColors colors, Point? sun, Reach? reach)
    {
        var scale = width / view.Width;
        var outlines = (360 / view.Width >= Fine ? Outlines.Fine : Outlines.Rough).Value;
        bool Shown(Outline x) => x.Right >= view.Left && x.Left <= view.Left + view.Width && x.Bottom >= view.Top && x.Top <= view.Top + view.Height;
        var land = outlines.Land.Where(Shown).ToList();
        // One more, as each pixel also changes the one after it.
        var cover = new float[(width + 2) * height];
        var lines = new byte[width * height];
        var at = new Spread(view, scale, width, height);
        Parallel.Invoke(
            () =>
            {
                foreach (var x in land) at.Fill(x, cover);
            },
            () =>
            {
                foreach (var x in land.Concat(outlines.Borders.Where(Shown))) at.Line(x, lines, thick);
            });

        var (horizon, civil, end) = (Geo.Sin(Geo.Horizon), Geo.Sin(-6), Geo.Sin(-18));
        var across = new double[width];
        if (sun is { } there)
            for (var x = 0; x < width; x++) across[x] = Geo.Cos(view.Left + ((x + 0.5) / scale) - 180 - there.Lon) * Geo.Cos(there.Lat);
        var steps = Forecast.Strengths.Select(x => colors.Reach with { A = x }).ToArray();
        var dots = new byte[width * height * 4];
        Parallel.For(0, height, y =>
        {
            var down = view.Top + ((y + 0.5) / scale);
            // A full window can be taller than the map.
            if (down < Place.Top || down > Place.Top + Place.Tall) return;
            var lat = 90 - down;
            var (up, out_) = sun is { } s ? (Geo.Sin(lat) * Geo.Sin(s.Lat), Geo.Cos(lat)) : (0, 0);
            var inside = 0f;
            for (var x = 0; x < width; x++)
            {
                inside += cover[(y * (width + 2)) + x];
                var (r, g, b) = ((double)colors.Sea.R, (double)colors.Sea.G, (double)colors.Sea.B);
                void Over(Shade with, double by)
                {
                    var a = with.A * by;
                    (r, g, b) = (r + ((with.R - r) * a), g + ((with.G - g) * a), b + ((with.B - b) * a));
                }
                Over(colors.Land, Math.Min(1, Math.Abs(inside)));
                if (sun != null)
                {
                    // Darker as the sun is lower, to the end of twilight, with the gray line in color.
                    var low = up + (out_ * across[x]);
                    if (low <= horizon)
                        Over(low > civil ? colors.Gray : new(0, 0, 0, (80 + (50 * Math.Min(1, (civil - low) / (civil - end)))) / 255), 1);
                }
                if (reach != null && Forecast.LevelOf(reach.At(lat, view.Left + ((x + 0.5) / scale) - 180)) is >= 0 and var level) Over(steps[level], 1);
                Over(colors.Line, lines[(y * width) + x] / 255.0);
                var i = ((y * width) + x) * 4;
                (dots[i], dots[i + 1], dots[i + 2], dots[i + 3]) = ((byte)(b + 0.5), (byte)(g + 0.5), (byte)(r + 0.5), 255);
            }
        });
        return dots;
    }

    /// <summary>Puts shapes on a grid of pixels.</summary>
    private sealed class Spread(View view, double scale, int width, int height)
    {
        private (float X, float Y) At(Outline shape, int i) =>
            ((float)((shape.Points[2 * i] - view.Left) * scale), (float)((shape.Points[(2 * i) + 1] - view.Top) * scale));

        private void Each(Outline shape, bool closed, Action<float, float, float, float> use)
        {
            var count = shape.Points.Length / 2;
            var last = At(shape, closed ? count - 1 : 0);
            for (var i = closed ? 0 : 1; i < count; i++)
            {
                var next = At(shape, i);
                use(last.X, last.Y, next.X, next.Y);
                last = next;
            }
        }

        /// <summary>
        /// Adds how much the part that is covered grows or shrinks at each pixel, so that the sum from the left is the cover.
        /// </summary>
        public void Fill(Outline shape, float[] cover) => Each(shape, true, (x0, y0, x1, y1) =>
        {
            if (y0 == y1) return;
            var way = 1f;
            if (y0 > y1) (x0, y0, x1, y1, way) = (x1, y1, x0, y0, -1f);
            var slope = (x1 - x0) / (y1 - y0);
            var (from, to) = (Math.Max(y0, 0), Math.Min(y1, height));
            for (var row = (int)from; row < to; row++)
            {
                var (a, b) = (Math.Max(from, row), Math.Min(to, row + 1));
                var tall = (b - a) * way;
                if (tall == 0) continue;
                var left = Math.Clamp(x0 + ((a - y0) * slope), 0, width);
                var right = Math.Clamp(x0 + ((b - y0) * slope), 0, width);
                if (left > right) (left, right) = (right, left);
                var at = row * (width + 2);
                var (first, last) = ((int)left, (int)right);
                if (first == last)
                {
                    var share = tall * (1 - ((left + right) / 2 - first));
                    cover[at + first] += share;
                    cover[at + first + 1] += tall - share;
                    continue;
                }
                // The line crosses several pixels: what is right of it in each.
                var each = tall / (right - left);
                var before = 0f;
                for (var x = first; x <= last; x++)
                {
                    var (l, r) = (Math.Max(left, x), Math.Min(right, x + 1));
                    var passed = (l - left) * each;
                    var now = passed + ((r - l) * each * (x + 1 - ((l + r) / 2)));
                    cover[at + x] += now - before;
                    before = now;
                }
                cover[at + last + 1] += tall - before;
            }
        });

        /// <summary>Keeps the strongest at each pixel, so that lines that are drawn twice are not stronger.</summary>
        public void Line(Outline shape, byte[] lines, double thick) => Each(shape, shape.Closed, (x0, y0, x1, y1) =>
        {
            var half = (float)(thick / 2) + 0.5f;
            var (left, right) = (Math.Max((int)(Math.Min(x0, x1) - half), 0), Math.Min((int)(Math.Max(x0, x1) + half), width - 1));
            var (top, bottom) = (Math.Max((int)(Math.Min(y0, y1) - half), 0), Math.Min((int)(Math.Max(y0, y1) + half), height - 1));
            var (dx, dy) = (x1 - x0, y1 - y0);
            var length = (dx * dx) + (dy * dy);
            for (var y = top; y <= bottom; y++)
                for (var x = left; x <= right; x++)
                {
                    var (px, py) = (x + 0.5f - x0, y + 0.5f - y0);
                    var along = length == 0 ? 0 : Math.Clamp(((px * dx) + (py * dy)) / length, 0, 1);
                    var (ox, oy) = (px - (along * dx), py - (along * dy));
                    var away = half - MathF.Sqrt((ox * ox) + (oy * oy));
                    if (away <= 0) continue;
                    var strong = (byte)(255 * Math.Min(Math.Min(1, thick), away));
                    ref var dot = ref lines[(y * width) + x];
                    if (strong > dot) dot = strong;
                }
        });
    }
}

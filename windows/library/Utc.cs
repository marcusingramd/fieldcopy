using System.Globalization;

namespace Fieldcopy.Core;

/// <summary>Times in milliseconds since 1970, shown in UTC.</summary>
public static class Utc
{
    public static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public static string Show(long time, string format) =>
        DateTimeOffset.FromUnixTimeMilliseconds(time).ToString(format, CultureInfo.InvariantCulture);

    /// <summary>The same date all over the world.</summary>
    public static string Day(long time) => Show(time, "yyyy-MM-dd");

    public static string Clock(long time) => Show(time, "HH:mm");

    /// <summary>A date as it is written here.</summary>
    public static string ShowDay(long time) =>
        DateTimeOffset.FromUnixTimeMilliseconds(time).ToString("d MMM yyyy", CultureInfo.CurrentCulture);

    public static long? Read(string date, string time) =>
        DateTimeOffset.TryParseExact(
            $"{date.Trim()} {time.Trim()}", ["yyyy-MM-dd HH:mm", "yyyyMMdd HHmm", "yyyyMMdd HHmmss"], CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal, out var found)
            ? found.ToUnixTimeMilliseconds()
            : null;
}

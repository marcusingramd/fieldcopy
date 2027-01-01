using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Fieldcopy.Core;

/// <summary>What a backup held.</summary>
public sealed record Restored(Progress Progress, Func<Settings, Settings> Settings, IReadOnlyList<Contact> Contacts, IReadOnlyList<Activation> Activations);

/// <summary>Progress, settings and the log in one file, in the shape of the website's, so that each can read the other's.</summary>
public static class Backup
{
    private static readonly JsonSerializerOptions Indented = new() { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    private static string Id<T>(T option) where T : struct, Enum => option.ToString().ToLowerInvariant();

    private static JsonNode? Node<T>(T value) => JsonNode.Parse(Json.Write(value));

    public static string Write(Settings s, Progress progress, Logbook log) => new JsonObject
    {
        ["version"] = 1,
        ["name"] = "",
        ["settings"] = new JsonObject
        {
            ["wpm"] = s.Sound.Wpm,
            ["effectiveWpm"] = s.Sound.EffectiveWpm,
            ["pitch"] = s.Sound.Pitch,
            ["volume"] = s.Sound.Volume,
            ["tone"] = Id(s.Sound.Tone),
            ["silent"] = s.Sound.Silent,
            // Keyboards name their keys in another way here.
            ["keying"] = new JsonObject
            {
                ["configured"] = false,
                ["type"] = Id(s.Keying.Type),
                ["wpm"] = s.Keying.Wpm,
                ["dahLength"] = s.Keying.DahLength,
            },
            ["decoder"] = new JsonObject
            {
                ["mode"] = Id(s.Mode),
                ["sensitivity"] = s.Decoder.Sensitivity,
                ["noise"] = Id(s.Decoder.Noise),
                ["hz"] = s.Decoder.Hz,
                ["within"] = s.Decoder.Within,
                ["plain"] = s.Plain,
            },
            ["shack"] = Node(s.Shack),
            ["log"] = Node(s.Log),
            ["theme"] = Id(s.Theme),
        },
        ["progress"] = Node(progress),
        ["log"] = new JsonObject { ["contacts"] = Node(log.Contacts), ["activations"] = Node(log.Activations) },
    }.ToJsonString(Indented);

    private static JsonNode? At(JsonNode? from, string key) => (from as JsonObject)?[key];

    private static string? Text(JsonNode? x) => x is JsonValue v && v.TryGetValue(out string? text) ? text : null;

    private static string Text(JsonNode? x, int most, string otherwise) => Text(x) is { } text ? text[..Math.Min(text.Length, most)] : otherwise;

    private static bool On(JsonNode? x, bool otherwise) => x is JsonValue v && v.TryGetValue(out bool on) ? on : otherwise;

    private static double? Number(JsonNode? x) => x is JsonValue v && v.TryGetValue(out double number) && double.IsFinite(number) ? number : null;

    private static int Whole(JsonNode? x, int least, int most, int otherwise) =>
        Number(x) is { } number ? (int)Math.Floor(Math.Clamp(number, least, most) + 0.5) : otherwise;

    private static T Option<T>(JsonNode? x, T otherwise) where T : struct, Enum =>
        Text(x) is { } id ? Enum.GetValues<T>().Where(y => Id(y) == id).Append(otherwise).First() : otherwise;

    private static IEnumerable<T> All<T>(JsonNode? x) where T : class =>
        (x as JsonArray ?? []).Select(y => y == null ? null : Json.Try<T>(y.ToJsonString())).OfType<T>();

    /// <summary>Returns null if the file is not a backup. A damaged one can't break the app.</summary>
    public static Restored? Read(string source)
    {
        try
        {
            var file = JsonNode.Parse(source);
            if (Number(At(file, "version")) != 1 || At(file, "progress") is not JsonObject raw) return null;
            // A part that can't be read is left out.
            var parts = raw.Where(x => Json.Try<Progress>(new JsonObject { [x.Key] = x.Value?.DeepClone() }.ToJsonString()) != null);
            var progress = Json.Read<Progress>(new JsonObject(parts.Select(x => KeyValuePair.Create(x.Key, x.Value?.DeepClone()))).ToJsonString()).Cleaned();
            // Saved before the question was added.
            if (!raw.ContainsKey("experience") && progress.Chars.Count + progress.Codes.Count > 0) progress = progress with { Experience = Experience.New };
            var log = At(file, "log");
            return new Restored(
                progress,
                Settings(At(file, "settings")),
                [.. All<Contact>(At(log, "contacts")).Where(x => !string.IsNullOrEmpty(x.Id) && !string.IsNullOrWhiteSpace(x.Call))],
                [.. All<Activation>(At(log, "activations")).Where(x => !string.IsNullOrEmpty(x.Id) && x.References is { Count: > 0 })]);
        }
        catch (Exception e) when (e is JsonException or ArgumentException or InvalidOperationException)
        {
            return null;
        }
    }

    /// <summary>Puts its settings in place of those here. What only this app has stays.</summary>
    private static Func<Settings, Settings> Settings(JsonNode? s) => now =>
    {
        var (sound, keying, decoder, shack, log) = (now.Sound, At(s, "keying"), At(s, "decoder"), At(s, "shack"), At(s, "log"));
        return now with
        {
            Mode = Option(At(decoder, "mode"), now.Mode),
            Decoder = new DecoderSettings
            {
                Sensitivity = Whole(At(decoder, "sensitivity"), 1, 10, now.Decoder.Sensitivity),
                Noise = Option(At(decoder, "noise"), now.Decoder.Noise),
                Hz = At(decoder, "mode") == null ? now.Decoder.Hz : Number(At(decoder, "hz")) == null ? null : Whole(At(decoder, "hz"), 200, 2800, 600),
                Within = Whole(At(decoder, "within"), 50, 1500, now.Decoder.Within),
            },
            Plain = On(At(decoder, "plain"), now.Plain),
            Log = new LogSettings
            {
                Call = Text(At(log, "call"), 20, now.Log.Call),
                Frequency = Text(At(log, "frequency"), 20, now.Log.Frequency),
                Mode = Text(At(log, "mode"), 20, now.Log.Mode),
            },
            Shack = new ShackSettings
            {
                Station = Text(At(shack, "station"), 20, now.Shack.Station),
                Units = Option(At(shack, "units"), now.Shack.Units),
                Source = Option(At(shack, "source"), now.Shack.Source),
                Band = Text(At(shack, "band"), 8, now.Shack.Band),
                Morse = On(At(shack, "morse"), now.Shack.Morse),
                Reach = On(At(shack, "reach"), now.Shack.Reach),
                ReachBand = Text(At(shack, "reachBand"), 8, now.Shack.ReachBand),
                Mode = Option(At(shack, "mode"), now.Shack.Mode),
                Watts = Whole(At(shack, "watts"), 1, 2000, now.Shack.Watts),
                Gain = Whole(At(shack, "gain"), -10, 20, now.Shack.Gain),
            },
            Sound = new SoundSettings
            {
                Wpm = Whole(At(s, "wpm"), 10, 40, sound.Wpm),
                EffectiveWpm = Whole(At(s, "effectiveWpm"), 5, 40, sound.EffectiveWpm),
                Pitch = Whole(At(s, "pitch"), 300, 1000, sound.Pitch),
                Volume = Whole(At(s, "volume"), 0, 100, sound.Volume),
                Tone = Option(At(s, "tone"), sound.Tone),
                Silent = On(At(s, "silent"), sound.Silent),
            },
            Keying = now.Keying with
            {
                Type = Option(At(keying, "type"), now.Keying.Type),
                Wpm = Whole(At(keying, "wpm"), 5, 40, now.Keying.Wpm),
                DahLength = Number(At(keying, "dahLength")) is { } dah ? Math.Clamp(dah, 2, 4) : now.Keying.DahLength,
            },
            Theme = Option(At(s, "theme"), now.Theme),
        };
    };
}

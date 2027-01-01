using System.IO.Compression;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Fieldcopy.Core;

/// <summary>What a backup can have.</summary>
public enum BackupPart { Progress, Log, Settings, Texts, Recordings }

/// <summary>What a backup held. What was left out of it is null.</summary>
public sealed record Restored(Progress? Progress, Func<Settings, Settings>? Settings, Logbook? Log, IReadOnlyList<Entry>? Texts);

/// <summary>A file that was opened, and not taken over yet.</summary>
public sealed record Opened(string Path, Restored Restored, IReadOnlyList<long> Recordings)
{
    public IReadOnlyList<BackupPart> Parts => [.. Enum.GetValues<BackupPart>().Where(x => x switch
    {
        BackupPart.Progress => Restored.Progress != null,
        BackupPart.Log => Restored.Log != null,
        BackupPart.Settings => Restored.Settings != null,
        BackupPart.Texts => Restored.Texts != null,
        _ => Recordings.Count > 0,
    })];
}

/// <summary>
/// Progress, settings and the log in one file, in the shape of the website's, so that each can read the other's. With
/// recordings it is a ZIP file, which has that file and the sound and corrections of each recording.
/// </summary>
public static class Backup
{
    private const string Data = "fieldcopy.json";

    private static string Sound(long id) => $"recordings/{id}.wav";

    private static string Passages(long id) => $"recordings/{id}.json";

    /// <summary>Returns whether it was written.</summary>
    public static bool Write(string path, string text, IReadOnlyList<Recording>? recordings)
    {
        try
        {
            if (recordings == null)
            {
                File.WriteAllText(path, text);
                return true;
            }
            using var zip = new ZipArchive(File.Create(path), ZipArchiveMode.Create);
            // Sound hardly gets smaller.
            void Add(string name, Action<Stream> write)
            {
                using var entry = zip.CreateEntry(name, CompressionLevel.NoCompression).Open();
                write(entry);
            }
            Add(Data, x => x.Write(Encoding.UTF8.GetBytes(text)));
            foreach (var recording in recordings)
            {
                Add(Sound(recording.Id), x => Recordings.Write(recording, x));
                if (recording.Passages is { } passages) Add(Passages(recording.Id), x => x.Write(Encoding.UTF8.GetBytes(Json.Write(passages))));
            }
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException)
        {
            return false;
        }
    }

    /// <summary>Returns null if it is not a backup.</summary>
    public static Opened? Open(string path)
    {
        try
        {
            using var file = File.OpenRead(path);
            if (file.ReadByte() != 'P' || file.ReadByte() != 'K') return Read(File.ReadAllText(path)) is { } read ? new(path, read, []) : null;
            file.Position = 0;
            using var zip = new ZipArchive(file);
            if (zip.GetEntry(Data) is not { } data) return null;
            using var text = new StreamReader(data.Open());
            var ids = zip.Entries
                .Select(x => x.Name.EndsWith(".wav") && long.TryParse(x.Name[..^4], out var id) && x.FullName == Sound(id) ? id : 0)
                .Where(x => x > 0).ToList();
            var restored = Read(text.ReadToEnd()) ?? (ids.Count > 0 ? new(null, null, null, null) : null);
            return restored == null ? null : new(path, restored, ids);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidDataException)
        {
            return null;
        }
    }

    /// <summary>Adds the recordings that are not here yet. Returns whether that worked.</summary>
    public static bool AddRecordings(Opened from, Recordings recordings)
    {
        try
        {
            using var zip = ZipFile.OpenRead(from.Path);
            var all = true;
            foreach (var id in from.Recordings)
            {
                using var sound = zip.GetEntry(Sound(id))!.Open();
                string? passages = null;
                if (zip.GetEntry(Passages(id)) is { } entry)
                {
                    using var reader = new StreamReader(entry.Open());
                    passages = reader.ReadToEnd();
                }
                all &= recordings.Add(id, sound, passages);
            }
            return all;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidDataException)
        {
            return false;
        }
    }

    private static readonly JsonSerializerOptions Indented = new() { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    private static string Id<T>(T option) where T : struct, Enum => option.ToString().ToLowerInvariant();

    private static JsonNode? Node<T>(T value) => JsonNode.Parse(Json.Write(value));

    /// <summary>What is null is left out.</summary>
    public static string Write(Settings? settings, Progress? progress, Logbook? log, IReadOnlyList<Entry>? texts)
    {
        var all = new JsonObject { ["version"] = 1, ["name"] = "" };
        if (settings != null) all["settings"] = Node(settings);
        if (progress != null) all["progress"] = Node(progress);
        if (log != null) all["log"] = new JsonObject { ["contacts"] = Node(log.Contacts), ["activations"] = Node(log.Activations) };
        if (texts != null) all["texts"] = Node(texts);
        return all.ToJsonString(Indented);
    }

    private static JsonObject Node(Settings s) => new()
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
    };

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
            if (Number(At(file, "version")) != 1) return null;
            var (progress, settings, log, texts) = (At(file, "progress") as JsonObject, At(file, "settings") as JsonObject, At(file, "log") as JsonObject, At(file, "texts") as JsonArray);
            if (progress == null && settings == null && log == null && texts == null) return null;
            return new Restored(
                progress == null ? null : ReadProgress(progress),
                settings == null ? null : Settings(settings),
                log == null ? null : new Logbook
                {
                    Contacts = [.. All<Contact>(At(log, "contacts")).Where(x => !string.IsNullOrEmpty(x.Id) && !string.IsNullOrWhiteSpace(x.Call))],
                    Activations = [.. All<Activation>(At(log, "activations")).Where(x => !string.IsNullOrEmpty(x.Id) && x.References is { Count: > 0 })],
                },
                texts == null ? null : [.. All<Entry>(texts).Where(x => x.Id > 0 && !string.IsNullOrWhiteSpace(x.Text))]);
        }
        catch (Exception e) when (e is JsonException or ArgumentException or InvalidOperationException)
        {
            return null;
        }
    }

    private static Progress ReadProgress(JsonObject raw)
    {
        // A part that can't be read is left out.
        var parts = raw.Where(x => Json.Try<Progress>(new JsonObject { [x.Key] = x.Value?.DeepClone() }.ToJsonString()) != null);
        var progress = Json.Read<Progress>(new JsonObject(parts.Select(x => KeyValuePair.Create(x.Key, x.Value?.DeepClone()))).ToJsonString()).Cleaned();
        // Saved before the question was added.
        return !raw.ContainsKey("experience") && progress.Chars.Count + progress.Codes.Count > 0 ? progress with { Experience = Experience.New } : progress;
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

using System.Buffers.Binary;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

// The files are the same as those of the website, as src/decoder/recording.ts.

/// <summary>Final text as it came.</summary>
/// <param name="At">Seconds from the start of the recording.</param>
/// <param name="Ago">Seconds since its last letter was sent. Older recordings don't have it.</param>
internal sealed record Heard(double At, string Text, double? Hz = null, double? Wpm = null, double? Ago = null);

internal sealed record RecordedSettings
{
    public Mode Mode { get; init; }
    public string Source { get; init; } = "microphone";
    public double Sensitivity { get; init; } = 5;
    public Noise Noise { get; init; }
    public double? Hz { get; init; }
    public double Within { get; init; } = 300;
}

internal sealed record Correction(double From, double To, string Decoded, string Text);

/// <summary>What the end of the file holds.</summary>
internal sealed record RecordedText
{
    public required string From { get; init; }
    public RecordedSettings Settings { get; init; } = new();
    public IReadOnlyList<Heard> Heard { get; init; } = [];
    public string Pending { get; init; } = "";
    public JsonElement? Conversation { get; init; }
    public IReadOnlyList<Correction>? Corrected { get; init; }
}

/// <summary>A short stretch of a recording, to be listened to and corrected.</summary>
/// <param name="Checked">Whether someone listened and says the text is right.</param>
public sealed record Passage(double From, double To, string Decoded, string Text, bool Checked = false);

/// <param name="Id">When it started, in milliseconds since 1970.</param>
/// <param name="Passages">Null until it was opened for correcting.</param>
public sealed record Recording(long Id, double Seconds, string File, long Size, IReadOnlyList<Passage>? Passages = null)
{
    public string Name => $"Fieldcopy {Utc.Show(Id, "yyyy-MM-dd HHmmss")}.wav";
    public int Checked => Passages?.Count(x => x.Checked) ?? 0;
}

/// <summary>A WAV file with a part of its own for what was decoded, which players skip.</summary>
internal static class RecordingFile
{
    /// <summary>Samples a second, as the decoder gets them.</summary>
    public const int Rate = 9600;
    public const int Header = 44;
    private const string Details = "fcpy";

    public static double Hundredths(double x) => Math.Round(x * 100) / 100;

    public static byte[] Head(int sound, int after)
    {
        using var bytes = new MemoryStream();
        using var head = new BinaryWriter(bytes, Encoding.ASCII);
        head.Write("RIFF"u8);
        head.Write(Header - 8 + sound + after);
        head.Write("WAVEfmt "u8);
        head.Write(16);
        head.Write((short)1);
        head.Write((short)1);
        head.Write(Rate);
        head.Write(Rate * 2);
        head.Write((short)2);
        head.Write((short)16);
        head.Write("data"u8);
        head.Write(sound);
        return bytes.ToArray();
    }

    public static byte[] Part(RecordedText text)
    {
        var bytes = Encoding.UTF8.GetBytes(Json.Write(text));
        // Parts of the file start at even positions.
        var part = new byte[8 + bytes.Length + (bytes.Length % 2)];
        Encoding.ASCII.GetBytes(Details, part);
        BinaryPrimitives.WriteInt32LittleEndian(part.AsSpan(4), bytes.Length);
        bytes.CopyTo(part, 8);
        return part;
    }

    /// <summary>Reads how many bytes of sound there are, and the text after them.</summary>
    public static (int Sound, RecordedText Text) Read(string path)
    {
        using var file = new BinaryReader(File.OpenRead(path));
        file.BaseStream.Position = Header - 4;
        var sound = file.ReadInt32();
        file.BaseStream.Position = Header + sound + 4L;
        var length = file.ReadInt32();
        if (length < 0 || length > file.BaseStream.Length) throw new InvalidDataException("No text");
        return (sound, Json.Read<RecordedText>(Encoding.UTF8.GetString(file.ReadBytes(length))));
    }
}

/// <summary>
/// A recording as it is made. The sound and the text are written as they come, so that little is lost if the app closes.
/// </summary>
internal sealed class Recorder
{
    private readonly string folder;
    private readonly FileStream sound;
    private int count;
    private Heard? last;

    public long Id { get; } = Utc.Now;
    public double Seconds => count / (double)RecordingFile.Rate;
    private string Notes => Path.Combine(folder, $"{Id}.notes");

    public Recorder(string folder, RecordedSettings settings)
    {
        this.folder = folder;
        sound = File.Create(Path.Combine(folder, $"{Id}.wav"));
        sound.Write(RecordingFile.Head(0, 0));
        File.WriteAllText(Notes, Json.Write(settings) + "\n");
    }

    public void Add(ReadOnlySpan<short> samples)
    {
        sound.Write(System.Runtime.InteropServices.MemoryMarshal.AsBytes(samples));
        count += samples.Length;
    }

    public void Note(Message.Result message)
    {
        if (message.Copy.Text.Length == 0 && last?.Hz == message.Hz) return;
        last = new(RecordingFile.Hundredths(Seconds), message.Copy.Text, message.Hz, message.Wpm, RecordingFile.Hundredths(message.Ago));
        File.AppendAllText(Notes, Json.Write(last) + "\n");
        sound.Flush();
    }

    public void Finish(string pending, Conversation? conversation)
    {
        sound.Dispose();
        Complete(folder, Id, pending, conversation);
    }

    /// <summary>Puts the text at the end of the sound.</summary>
    public static void Complete(string folder, long id, string pending, Conversation? conversation)
    {
        var notes = Path.Combine(folder, $"{id}.notes");
        var lines = File.ReadAllLines(notes);
        using (var file = File.Open(Path.Combine(folder, $"{id}.wav"), FileMode.Open, FileAccess.ReadWrite))
        {
            var count = (int)(Math.Max(0, file.Length - RecordingFile.Header) / 2 * 2);
            var end = RecordingFile.Part(new()
            {
                From = Utc.Show(id, "yyyy-MM-dd'T'HH:mm:ss.fff'Z'"),
                Settings = (lines.Length > 0 ? Json.Try<RecordedSettings>(lines[0]) : null) ?? new(),
                // The last line may have been cut off.
                Heard = [.. lines.Skip(1).Select(Json.Try<Heard>).OfType<Heard>()],
                Pending = pending,
                Conversation = conversation == null ? null : JsonSerializer.Deserialize<JsonElement>(Json.Write(conversation)),
            });
            file.SetLength(RecordingFile.Header + count);
            file.Position = RecordingFile.Header + count;
            file.Write(end);
            file.Position = 0;
            file.Write(RecordingFile.Head(count, end.Length));
        }
        File.Delete(notes);
    }
}

/// <summary>Recordings of what the decoder hears, kept on this computer.</summary>
public sealed partial class Recordings : IDisposable
{
    /// <summary>Longest recording, which takes about 70 MB.</summary>
    private const int Most = 60 * 60;

    private readonly Worker worker = new("recordings");
    private readonly string folder;

    /// <summary>Only the decoder's thread uses it.</summary>
    private Recorder? recorder;
    private int? seconds;

    public Recordings(string folder)
    {
        this.folder = folder;
        worker.Run(() => Try(() =>
        {
            Directory.CreateDirectory(folder);
            // Cut off when the app closed.
            foreach (var notes in Directory.GetFiles(folder, "*.notes"))
                if (long.TryParse(Path.GetFileNameWithoutExtension(notes), out var id) && id != making) Try(() => Recorder.Complete(folder, id, "", null));
            Load();
        }));
    }

    /// <summary>The latest first, or null until they are loaded.</summary>
    public IReadOnlyList<Recording>? All { get; private set; }

    /// <summary>Seconds recorded so far, or null while nothing is.</summary>
    public int? Seconds => seconds;

    /// <summary>Whether the last one ended because it couldn't be saved.</summary>
    public bool Failed { get; private set; }

    /// <summary>Whether it is as long as it can be, or couldn't go on.</summary>
    internal bool Full => seconds >= Most || (seconds != null && Failed);

    /// <summary>Called on any thread.</summary>
    public event Action? Changed;

    /// <summary>The one that is being made, which is not in the list yet.</summary>
    private long? making;

    private static bool Try(Action action)
    {
        try
        {
            action();
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException)
        {
            return false;
        }
    }

    private string Corrections(long id) => Path.Combine(folder, $"{id}.json");

    private void Load()
    {
        var all = new List<Recording>();
        foreach (var file in new DirectoryInfo(folder).GetFiles("*.wav"))
        {
            if (!long.TryParse(Path.GetFileNameWithoutExtension(file.Name), out var id) || id == making) continue;
            Try(() =>
            {
                var kept = File.Exists(Corrections(id)) ? Json.Try<List<Passage>>(File.ReadAllText(Corrections(id))) : null;
                all.Add(new(id, RecordingFile.Read(file.FullName).Sound / 2.0 / RecordingFile.Rate, file.FullName, file.Length, kept));
            });
        }
        All = [.. all.OrderByDescending(x => x.Id)];
        Changed?.Invoke();
    }

    /// <summary>Returns whether it started.</summary>
    internal bool Start(Mode mode, bool shared, DecoderSettings x)
    {
        if (recorder != null) return true;
        Failed = !Try(() => recorder = new(folder, new()
        {
            Mode = mode, Source = shared ? "shared" : "microphone", Sensitivity = x.Sensitivity, Noise = x.Noise, Hz = x.Hz, Within = x.Within,
        }));
        making = recorder?.Id;
        seconds = recorder == null ? null : 0;
        Changed?.Invoke();
        return recorder != null;
    }

    internal void Hear(ReadOnlySpan<short> samples)
    {
        if (recorder == null || Failed) return;
        try
        {
            recorder.Add(samples);
        }
        catch (IOException)
        {
            Failed = true;
        }
        if (seconds == (int)recorder.Seconds) return;
        seconds = (int)recorder.Seconds;
        Changed?.Invoke();
    }

    internal void Note(Message.Result message)
    {
        if (recorder != null && !Failed) Failed = !Try(() => recorder.Note(message));
    }

    /// <summary>What was still being worked out and who said what are kept too.</summary>
    internal void Stop(string pending, Conversation? conversation)
    {
        if (recorder is not { } made) return;
        (recorder, seconds) = (null, null);
        Changed?.Invoke();
        worker.Run(() =>
        {
            if (!Try(() => made.Finish(pending, conversation))) Failed = true;
            if (making == made.Id) making = null;
            Try(Load);
        });
    }

    private void Change(long id, Func<Recording, Recording> patch)
    {
        All = All?.Select(x => x.Id == id ? patch(x) : x).ToList();
        Changed?.Invoke();
    }

    /// <summary>Splits a recording into passages, if that was not done yet.</summary>
    public void Split(Recording recording) => worker.Run(() =>
    {
        if (All?.FirstOrDefault(x => x.Id == recording.Id) is not { Passages: null }) return;
        IReadOnlyList<Passage> passages = [];
        Try(() =>
        {
            var text = RecordingFile.Read(recording.File).Text;
            passages = Passages(text.Heard, text.Pending, text.Settings.Mode, recording.Seconds);
        });
        Change(recording.Id, x => x with { Passages = passages });
    });

    /// <summary>Changes one passage.</summary>
    public void Correct(long id, int at, Passage passage) => worker.Run(() => Change(id, x =>
    {
        if (x.Passages is not { } all || at >= all.Count) return x;
        List<Passage> passages = [.. all];
        passages[at] = passage;
        Try(() => File.WriteAllText(Corrections(id), Json.Write(passages)));
        return x with { Passages = passages };
    }));

    public void Delete(long id) => worker.Run(() =>
    {
        foreach (var end in new[] { "wav", "json", "notes" }) Try(() => File.Delete(Path.Combine(folder, $"{id}.{end}")));
        All = All?.Where(x => x.Id != id).ToList();
        Changed?.Invoke();
    });

    /// <summary>Writes the file with the text that was checked. Returns whether that worked.</summary>
    public static bool Write(Recording recording, string path) => Try(() =>
    {
        using var file = File.Create(path);
        Write(recording, file);
    });

    internal static void Write(Recording recording, Stream to)
    {
        var (sound, text) = RecordingFile.Read(recording.File);
        var right = (recording.Passages ?? []).Where(x => x.Checked).Select(x => new Correction(x.From, x.To, x.Decoded, x.Text.Trim())).ToList();
        var end = RecordingFile.Part(right.Count == 0 ? text : text with { Corrected = right });
        var all = File.ReadAllBytes(recording.File).AsSpan(RecordingFile.Header, sound);
        to.Write(RecordingFile.Head(sound, end.Length));
        to.Write(all);
        to.Write(end);
    }

    /// <summary>Adds one from a backup, unless it is here already. Waits until it is saved, and returns whether it is.</summary>
    internal bool Add(long id, Stream content, string? passages)
    {
        var done = false;
        worker.Run(() => done = Try(() =>
        {
            var (file, part) = (Path.Combine(folder, $"{id}.wav"), Path.Combine(folder, $"{id}.part"));
            if (File.Exists(file)) return;
            try
            {
                using (var to = File.Create(part)) content.CopyTo(to);
                // Fails if it is not a recording.
                RecordingFile.Read(part);
                // Damaged corrections are left out.
                if (passages != null && Json.Try<List<Passage>>(passages) is { } all) File.WriteAllText(Corrections(id), Json.Write(all));
                File.Move(part, file);
            }
            finally
            {
                File.Delete(part);
            }
            Load();
        }));
        worker.Flush();
        return done;
    }

    /// <summary>Waits until all is saved.</summary>
    public void Dispose() => worker.Dispose();

    [GeneratedRegex(" +")]
    private static partial Regex Spaces();

    /// <summary>A silence that ends a passage.</summary>
    private const double Pause = 2.5;

    /// <summary>Seconds after which a passage ends at the next space, or anywhere.</summary>
    private const int Long = 7, Longest = 12;

    /// <summary>A letter's time is near its end, so its sound begins up to this much earlier.</summary>
    private const double Letter = 1.2, After = 0.4;

    /// <summary>Splits a recording where words end.</summary>
    internal static List<Passage> Passages(IReadOnlyList<Heard> heard, string pending, Mode mode, double seconds)
    {
        // How long a letter usually took to become final, for recordings that don't say.
        var usual = mode switch { Mode.Fast => 1.6, Mode.Conversation => 2.7, _ => 6.7 };
        var groups = new List<List<(char Letter, double Time)>>();
        var spaced = false;
        foreach (var x in heard.Append(new(seconds, pending, Ago: 0)))
            foreach (var letter in x.Text)
            {
                var time = x.At - (x.Ago ?? usual);
                // Sent before the recording began.
                if (time < 0) continue;
                var group = groups.LastOrDefault();
                if (letter == ' ')
                {
                    group?.Add((letter, time));
                    spaced = true;
                    continue;
                }
                if (group != null && time - group.Last(y => y.Letter != ' ').Time < Pause && time - group[0].Time < (spaced ? Long : Longest)) group.Add((letter, time));
                else groups.Add([(letter, time)]);
                spaced = false;
            }
        var before = 0.0;
        return [.. groups.Select(group =>
        {
            var end = group.Last(y => y.Letter != ' ').Time;
            var decoded = Spaces().Replace(string.Concat(group.Select(y => y.Letter)), " ").Trim();
            var from = Math.Max(before, group[0].Time - Letter);
            before = end;
            return new Passage(RecordingFile.Hundredths(from), RecordingFile.Hundredths(Math.Min(seconds, end + After)), decoded, decoded);
        })];
    }
}

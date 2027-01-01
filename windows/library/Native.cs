using System.Runtime.InteropServices;

namespace Fieldcopy.Core;

/// <summary>The functions of windows/core.</summary>
internal static partial class Native
{
    private const string Library = "fieldcopy_core";

    [LibraryImport(Library)] private static partial void fc_free(IntPtr text);
    [LibraryImport(Library, StringMarshalling = StringMarshalling.Utf8)] private static partial IntPtr fc_open(string mode);
    [LibraryImport(Library)] private static partial void fc_close(IntPtr handle);
    [LibraryImport(Library)] private static partial IntPtr fc_details(IntPtr handle);
    [LibraryImport(Library, StringMarshalling = StringMarshalling.Utf8)] private static partial IntPtr fc_set(IntPtr handle, string settings);
    [LibraryImport(Library)] private static partial IntPtr fc_inputs();
    [LibraryImport(Library, StringMarshalling = StringMarshalling.Utf8)] private static partial IntPtr fc_start(IntPtr handle, string input);
    [LibraryImport(Library)] private static partial IntPtr fc_stop(IntPtr handle, double now);
    [LibraryImport(Library)] private static partial int fc_lost(IntPtr handle);
    [LibraryImport(Library)] private static partial IntPtr fc_tick(IntPtr handle, double now);
    [LibraryImport(Library)] private static partial int fc_rows();
    [LibraryImport(Library)] private static partial void fc_keep(IntPtr handle, int on);
    [LibraryImport(Library)] private static unsafe partial int fc_kept(IntPtr handle, short* values, int size);
    [LibraryImport(Library)] private static unsafe partial int fc_picture(IntPtr handle, float* values, int size);
    [LibraryImport(Library, StringMarshalling = StringMarshalling.Utf8)] private static partial IntPtr fc_talk_open(string memory);
    [LibraryImport(Library, StringMarshalling = StringMarshalling.Utf8)] private static partial IntPtr fc_talk_hear(IntPtr handle, string letters);
    [LibraryImport(Library)] private static partial IntPtr fc_talk_memory(IntPtr handle);
    [LibraryImport(Library)] private static partial void fc_talk_forget(IntPtr handle);

    [LibraryImport(Library, StringMarshalling = StringMarshalling.Utf8)] private static partial ulong fc_play(string plans);
    [LibraryImport(Library)] private static partial void fc_tone_down(ulong id, int on);
    [LibraryImport(Library)] private static partial void fc_tone_pulse(ulong id, double seconds);
    [LibraryImport(Library)] private static partial void fc_tone_cut(ulong id);
    [LibraryImport(Library)] private static partial int fc_tone_playing(ulong id);

    [LibraryImport(Library)] private static unsafe partial int fc_forecast_load(int month, byte* data, int size);
    [LibraryImport(Library)] private static unsafe partial int fc_forecast(in Conditions c, float* places, int count, float* percents);

    [StructLayout(LayoutKind.Sequential)]
    internal struct Conditions
    {
        public int Sunspots, Hour;
        public double Power, Needed, Lat, Lon, Mhz;
    }

    public static unsafe bool LoadForecast(int month, byte[] data)
    {
        fixed (byte* first = data) return fc_forecast_load(month, first, data.Length) != 0;
    }

    /// <summary>Takes latitudes and longitudes in turn.</summary>
    public static unsafe float[] Forecast(Conditions c, float[] places)
    {
        var found = new float[places.Length / 2];
        // All stay zero if no month is loaded.
        fixed (float* from = places, to = found) fc_forecast(c, from, found.Length, to);
        return found;
    }

    private static string? Take(IntPtr text)
    {
        if (text == IntPtr.Zero) return null;
        var value = Marshal.PtrToStringUTF8(text);
        fc_free(text);
        return value;
    }

    private static T? Take<T>(IntPtr text) where T : class => Take(text) is { } json ? Json.Read<T>(json) : null;

    public static int Rows => fc_rows();

    public static IReadOnlyList<Input> Inputs() => Take<List<Input>>(fc_inputs()) ?? [];

    /// <summary>A mode of the decoder, with the sound it listens to.</summary>
    public sealed class Decoder : IDisposable
    {
        private readonly IntPtr handle;

        public Decoder(Mode mode)
        {
            handle = fc_open(Json.Write(mode));
            if (handle == IntPtr.Zero) throw new InvalidOperationException("The decoder doesn't load.");
        }

        public Details Details => Take<Details>(fc_details(handle))!;

        public List<Message>? Set(DecoderSettings settings) => Take<List<Message>>(fc_set(handle, Json.Write(settings)));

        /// <summary>Returns null, or why it can't.</summary>
        public string? Start(string input) => Take<string>(fc_start(handle, input));

        public List<Message>? Stop() => Take<List<Message>>(fc_stop(handle, Utc.Now));

        public bool Lost => fc_lost(handle) != 0;

        /// <summary>Returns null if it failed.</summary>
        public List<Message>? Tick() => Take<List<Message>>(fc_tick(handle, Utc.Now));

        public unsafe int Picture(float[] values)
        {
            fixed (float* first = values) return fc_picture(handle, first, values.Length);
        }

        /// <summary>Whether the sound is kept, for a recording.</summary>
        public void Keep(bool on) => fc_keep(handle, on ? 1 : 0);

        /// <summary>Takes the sound that was kept since the last time, and returns how many samples there are.</summary>
        public unsafe int Kept(short[] values)
        {
            fixed (short* first = values) return fc_kept(handle, first, values.Length);
        }

        public void Dispose() => fc_close(handle);
    }

    /// <summary>Who said what. Only one thread may use it.</summary>
    public sealed class Talk
    {
        private readonly IntPtr handle;

        public Talk(string memory)
        {
            handle = fc_talk_open(memory);
            if (handle == IntPtr.Zero) throw new InvalidOperationException("The model doesn't load.");
        }

        public Conversation? Hear(string letters) => Take<Conversation>(fc_talk_hear(handle, letters));

        public string Memory => Take(fc_talk_memory(handle))!;

        public void Forget() => fc_talk_forget(handle);
    }

    /// <summary>A tone that sounds. Nothing happens if it has ended.</summary>
    public sealed class Voice(ulong id) : ITone
    {
        /// <summary>Starts them together.</summary>
        public static IReadOnlyList<Voice> Play(params IReadOnlyList<Plan> plans)
        {
            var first = fc_play(Json.Write(plans));
            return first == 0 ? [] : [.. plans.Select((_, i) => new Voice(first + (ulong)i))];
        }

        public bool Playing => fc_tone_playing(id) != 0;

        public void Down(bool on) => fc_tone_down(id, on ? 1 : 0);

        public void Pulse(double seconds) => fc_tone_pulse(id, seconds);

        public void Cut() => fc_tone_cut(id);
    }
}

/// <summary>As Plan in windows/core/src/tone.rs. Without spans it follows a key until it is cut.</summary>
internal sealed record Plan(ToneKind Kind, double Pitch, double Level, IReadOnlyList<Span>? Spans = null);

public sealed record Input(string Id, string Name);

public sealed record Details(double Took, bool Slow);

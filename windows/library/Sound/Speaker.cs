namespace Fieldcopy.Core;

/// <summary>One of several stations: how it differs from the user's own settings.</summary>
public sealed record Part(string Text)
{
    /// <summary>Above the usual pitch.</summary>
    public double Hz { get; init; }
    public double Level { get; init; } = 1;

    /// <summary>Seconds until it starts.</summary>
    public double After { get; init; }

    // Shares of the usual speeds: of a character, and overall.
    public double Pace { get; init; } = 1;
    public double Overall { get; init; } = 1;
}

/// <summary>Plays Morse. Only one thread may use it, which `post` puts an action on.</summary>
public sealed class Speaker(Action<Action> post)
{
    private const int Look = 15;
    private IReadOnlyList<Native.Voice> voices = [];
    private CancellationTokenSource? waiting;

    /// <summary>Plays text as Morse, in place of anything already playing. `onEnd` is not called if it was interrupted.</summary>
    public void Play(string text, SoundSettings settings, Action? onEnd = null) => Play([new Part(text)], settings, onEnd);

    /// <summary>Several stations at once, in place of anything already playing.</summary>
    public void Play(IReadOnlyList<Part> parts, SoundSettings settings, Action? onEnd = null)
    {
        Stop();
        if (settings.Silent) return;
        voices = Native.Voice.Play([.. parts.Select(x => new Plan(settings.Tone, Math.Max(300, settings.Pitch + x.Hz), settings.Loudness * x.Level,
            settings.Spans(x.Text, SoundSettings.Lead + x.After, x.Pace, x.Overall))).Where(x => x.Spans!.Count > 0)]);
        if (voices.Count > 0 && onEnd != null) _ = Wait(voices, onEnd, (waiting = new()).Token);
    }

    private async Task Wait(IReadOnlyList<Native.Voice> all, Action onEnd, CancellationToken stopped)
    {
        while (all.Any(x => x.Playing)) await Task.Delay(Look, CancellationToken.None).ConfigureAwait(false);
        post(() =>
        {
            if (!stopped.IsCancellationRequested) onEnd();
        });
    }

    public void Stop()
    {
        foreach (var voice in voices) voice.Cut();
        voices = [];
        waiting?.Cancel();
        waiting = null;
    }

    /// <summary>One signal, after so many seconds, beside anything already playing. Returns a way to cut it short.</summary>
    public static Action Signal(string code, double dit, double after, SoundSettings settings)
    {
        if (settings.Silent) return () => { };
        var voices = Native.Voice.Play(new Plan(settings.Tone, settings.Pitch, settings.Loudness, SoundSettings.Spans(code, dit, after)));
        return () =>
        {
            foreach (var voice in voices) voice.Cut();
        };
    }

    /// <summary>A tone that follows a key. The speaker stays on until it is closed, so that keying is heard at once.</summary>
    public sealed class Tone : ITone, IDisposable
    {
        private readonly Native.Voice? voice;

        public Tone(SoundSettings settings) =>
            voice = Native.Voice.Play(new Plan(settings.Tone, settings.Pitch, settings.Silent ? 0 : settings.Loudness)).FirstOrDefault();

        public void Down(bool on) => voice?.Down(on);

        public void Pulse(double seconds) => voice?.Pulse(seconds);

        public void Dispose() => voice?.Cut();
    }
}

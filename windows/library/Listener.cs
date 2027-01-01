namespace Fieldcopy.Core;

public enum Status { Loading, Ready, Starting, Listening }

public sealed record Decoding
{
    public Status Status { get; init; }

    /// <summary>What went wrong, for the user to read.</summary>
    public string? Problem { get; init; }

    /// <summary>Final text.</summary>
    public Copy Copy { get; init; } = Copy.Empty;

    /// <summary>What follows it, which may still change.</summary>
    public Copy Pending { get; init; } = Copy.Empty;
    public double? Hz { get; init; }
    public double? Wpm { get; init; }

    /// <summary>Whether this computer can't keep up with the mode.</summary>
    public bool Slow { get; init; }

    public string Text => (Copy.Text + Pending.Text).Trim();
}

/// <summary>Decodes for as long as the app runs, whatever is on the screen.</summary>
public sealed class Listener : IDisposable
{
    private const int TickEvery = 40;
    private const int MostFailures = 5;
    private const int MostText = 100_000;

    private static readonly Dictionary<string, string> Problems = new()
    {
        ["denied"] = "The microphone is blocked. Turn on microphone access for desktop apps in the privacy settings of Windows.",
        ["missing"] = "No microphone found.",
        ["noSound"] = "This computer has no sound output.",
        ["unsupported"] = "This input couldn't be used.",
        ["failed"] = "The decoder stopped working. Try again.",
    };

    private readonly Worker worker = new("decoder");
    private readonly Store store;
    private readonly History history;
    private readonly Talker talker;
    private readonly Recordings recordings;

    /// <summary>Guards the decoder, so that it isn't closed while the picture is taken.</summary>
    private readonly Lock gate = new();
    private Native.Decoder? decoder;
    private Mode mode;
    private int failures;
    private History.Session? session;

    public Listener(Store store, History history, Talker talker, Recordings recordings)
    {
        (this.store, this.history, this.talker, this.recordings) = (store, history, talker, recordings);
        store.Changed += before =>
        {
            var now = store.Current;
            if (now.Mode != before.Mode) Load(now.Mode);
            else if (now.Decoder != before.Decoder) worker.Run(() => Take(decoder?.Set(now.Decoder)));
        };
    }

    public static int Rows => Native.Rows;

    /// <summary>The microphones and sound cards. This can take a moment.</summary>
    public static IReadOnlyList<Input> Inputs() => Native.Inputs();

    public Decoding Current { get; private set; } = new();

    /// <summary>Called on a thread of its own.</summary>
    public event Action? Changed;

    private void Update(Decoding next)
    {
        Current = next;
        Changed?.Invoke();
    }

    /// <summary>Loads a mode, and goes on listening if it did before.</summary>
    public void Load(Mode wanted) => worker.Run(() =>
    {
        if (decoder != null && mode == wanted) return;
        var listening = Current.Status == Status.Listening;
        if (listening) Finish(null);
        if (wanted == Mode.Conversation) talker.Open(store.Current.History == true);
        Update(Current with { Status = Status.Loading, Problem = null });
        lock (gate)
        {
            decoder?.Dispose();
            decoder = null;
        }
        try
        {
            var opened = new Native.Decoder(wanted);
            lock (gate) decoder = opened;
            mode = wanted;
            Take(opened.Set(store.Current.Decoder));
            Update(Current with { Status = Status.Ready, Slow = opened.Details.Slow });
        }
        catch (Exception e) when (e is InvalidOperationException or DllNotFoundException or BadImageFormatException)
        {
            Update(Current with { Status = Status.Ready, Problem = Problems["failed"] });
            return;
        }
        if (listening) Begin();
    });

    public void Start() => worker.Run(Begin);

    private void Begin()
    {
        if (Current.Status != Status.Ready || decoder == null) return;
        Update(Current with { Status = Status.Starting, Problem = null });
        if (decoder.Start(store.Current.Input) is { } why)
        {
            Update(Current with { Status = Status.Ready, Problem = Problems.GetValueOrDefault(why, Problems["unsupported"]) });
            return;
        }
        failures = 0;
        session = store.Current.History == true ? new History.Session(history) : null;
        Update(Current with { Status = Status.Listening });
        worker.Repeat(TickEvery, Tick);
    }

    public void Stop() => worker.Run(() => Finish(null));

    /// <summary>Changes what it listens to.</summary>
    public void Restart() => worker.Run(() =>
    {
        if (Current.Status != Status.Listening) return;
        Finish(null);
        Begin();
    });

    public void Clear() => worker.Run(() =>
    {
        if (mode == Mode.Conversation) talker.Clear();
        Update(Current with { Copy = Copy.Empty, Pending = Copy.Empty });
    });

    /// <summary>A second of sound, which is more than comes between two looks at it.</summary>
    private readonly short[] sound = new short[9600];

    /// <summary>Keeps the sound that comes in, until listening ends or `EndRecording`.</summary>
    public void Record() => worker.Run(() =>
    {
        if (Current.Status == Status.Listening) decoder!.Keep(recordings.Start(mode, store.Current.Input == Settings.Shared, store.Current.Decoder));
    });

    public void EndRecording() => worker.Run(StopRecording);

    private void StopRecording()
    {
        if (recordings.Seconds == null) return;
        KeepSound();
        decoder?.Keep(false);
        recordings.Stop(Current.Pending.Text, mode == Mode.Conversation ? talker.Current : null);
    }

    private void KeepSound()
    {
        if (recordings.Seconds == null) return;
        for (var count = sound.Length; count == sound.Length;)
        {
            count = decoder!.Kept(sound);
            recordings.Hear(sound.AsSpan(0, count));
        }
    }

    /// <summary>Fills in the latest columns of the picture of the sound and returns how many there are.</summary>
    public int Picture(float[] values)
    {
        lock (gate) return decoder?.Picture(values) ?? 0;
    }

    private void Finish(string? problem)
    {
        if (Current.Status != Status.Listening) return;
        KeepSound();
        Take(decoder!.Stop());
        StopRecording();
        // What comes after the next start is not part of the same word.
        var all = Current.Copy + Current.Pending;
        Update(Current with
        {
            Status = Status.Ready,
            Problem = problem,
            Copy = string.IsNullOrWhiteSpace(all.Text) ? Copy.Empty : all + new Copy(" ", "9"),
            Pending = Copy.Empty,
            Hz = null,
            Wpm = null,
        });
        session?.End();
        session = null;
        talker.Ended();
    }

    private bool Tick()
    {
        if (Current.Status != Status.Listening) return false;
        KeepSound();
        if (recordings.Full) StopRecording();
        if (decoder!.Lost) Finish(Problems["missing"]);
        else if (decoder.Tick() is { } found)
        {
            failures = 0;
            Take(found);
        }
        else if (++failures >= MostFailures) Finish(Problems["failed"]);
        return Current.Status == Status.Listening;
    }

    private void Take(List<Message>? messages)
    {
        foreach (var message in messages ?? [])
        {
            if (message is Message.Letters letters) talker.Hear(letters.All);
            if (message is not Message.Result x) continue;
            recordings.Note(x);
            session?.Add(x.Copy.Text, x.Pending.Text);
            Update(Current with
            {
                Copy = x.Copy.Text.Length == 0 ? Current.Copy : (Current.Copy + x.Copy).Latest(MostText),
                Pending = x.Pending,
                Hz = x.Hz,
                Wpm = x.Wpm,
            });
        }
    }

    /// <summary>Stops, so that what was decoded is kept.</summary>
    public void Dispose()
    {
        Stop();
        worker.Dispose();
        lock (gate)
        {
            decoder?.Dispose();
            decoder = null;
        }
    }
}

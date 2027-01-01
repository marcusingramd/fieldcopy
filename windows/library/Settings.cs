namespace Fieldcopy.Core;

public enum Mode { Fast, Conversation, Accurate }

public enum Noise { Off, Light, Strong }

public enum Look { System, Light, Dark }

/// <summary>As Settings in src-tauri/decoder/src/engine.rs.</summary>
public sealed record DecoderSettings
{
    public int Sensitivity { get; init; } = 5;
    public Noise Noise { get; init; }

    /// <summary>The pitch to stay on, or null to follow the strongest signal.</summary>
    public int? Hz { get; init; }
    public int Within { get; init; } = 300;
}

/// <summary>What a new contact starts with.</summary>
public sealed record LogSettings
{
    public string Call { get; init; } = "";
    public string Frequency { get; init; } = "";
    public string Mode { get; init; } = "CW";
}

public sealed record Settings
{
    /// <summary>The input that is what the computer plays.</summary>
    public const string Shared = "shared";

    public Mode Mode { get; init; }
    public DecoderSettings Decoder { get; init; } = new();

    /// <summary>Whether to write out abbreviations in conversations.</summary>
    public bool Plain { get; init; } = true;
    public LogSettings Log { get; init; } = new();

    /// <summary>How Morse is played in Practice.</summary>
    public SoundSettings Sound { get; init; } = new();
    public KeyingSettings Keying { get; init; } = new();

    /// <summary>Empty for the default microphone.</summary>
    public string Input { get; init; } = "";

    /// <summary>Whether to keep decoded text, or null until that was asked.</summary>
    public bool? History { get; init; }
    public Look Theme { get; init; }

    /// <summary>When this last looked for a new version.</summary>
    public DateTime CheckedAt { get; init; }
}

/// <summary>The settings, kept on this computer.</summary>
public sealed class Store
{
    private readonly string path;

    public Store(string folder)
    {
        path = Path.Combine(folder, "settings.json");
        Current = File.Exists(path) ? Json.Try<Settings>(File.ReadAllText(path)) ?? new() : new();
    }

    public Settings Current { get; private set; }

    /// <summary>Called with the settings before.</summary>
    public event Action<Settings>? Changed;

    /// <summary>Only to be called on one thread.</summary>
    public void Change(Func<Settings, Settings> patch)
    {
        var before = Current;
        Current = patch(before);
        if (Current == before) return;
        try
        {
            Files.Replace(path, Json.Write(Current));
        }
        catch (IOException)
        {
            // They last until the app closes.
        }
        Changed?.Invoke(before);
    }
}

internal static class Files
{
    /// <summary>The old file stays until the new one is complete.</summary>
    public static void Replace(string path, string text)
    {
        File.WriteAllText(path + ".new", text);
        File.Move(path + ".new", path, true);
    }
}

using System.Globalization;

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

public enum Units { Km, Miles }

/// <summary>Where spots come from: DX clusters, or those who activate parks or summits.</summary>
public enum Source { Dx, Pota, Sota }

public enum ForecastMode { Morse, Voice, Ft8 }

/// <summary>Saved in backups as on the site.</summary>
public sealed record ShackSettings
{
    /// <summary>A locator or callsign, or empty until it is entered.</summary>
    public string Station { get; init; } = "";
    public Units Units { get; init; } = RegionInfo.CurrentRegion.TwoLetterISORegionName is "US" or "GB" or "LR" or "MM" ? Units.Miles : Units.Km;
    public Source Source { get; init; }

    /// <summary>Such as 40 m, or empty for all of them.</summary>
    public string Band { get; init; } = "";

    /// <summary>Leaves out spots in other modes.</summary>
    public bool Morse { get; init; } = true;

    /// <summary>Whether the map shows how far a band reaches, and which.</summary>
    public bool Reach { get; init; } = true;
    public string ReachBand { get; init; } = "20 m";
    public ForecastMode Mode { get; init; }
    public int Watts { get; init; } = 100;

    /// <summary>The antenna's gain in dBi.</summary>
    public int Gain { get; init; } = 2;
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
    public ShackSettings Shack { get; init; } = new();

    /// <summary>Empty for the default microphone.</summary>
    public string Input { get; init; } = "";

    /// <summary>Whether to keep decoded text, or null until that was asked.</summary>
    public bool? History { get; init; }
    public Look Theme { get; init; }

    /// <summary>The language model that was downloaded, or empty.</summary>
    public string Model { get; init; } = "";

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

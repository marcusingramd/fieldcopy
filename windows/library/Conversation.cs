using System.Globalization;
using System.Text.RegularExpressions;

namespace Fieldcopy.Core;

/// <summary>What a word says, as the model sees it.</summary>
public enum Label { Other, From, To, Name, Place, Report }

/// <summary>`Meant` is what it most likely was, going by the other times it was sent.</summary>
public sealed record Word(string Text, string Sure, Label Label = Label.Other, Copy? Meant = null);

/// <summary>`Report` is the latest that it was given.</summary>
public sealed record Station(int Id, string? Call = null, string? Name = null, string? Place = null, string? Report = null, double? Hz = null, double? Wpm = null)
{
    public string Label => Call ?? $"Station {Id + 1}";

    /// <summary>One or two characters to tell it by.</summary>
    public string Initials => Call?.Split('/')[0] is { } call ? call[^Math.Min(2, call.Length)..] : $"{Id + 1}";
}

/// <summary>`From` is in milliseconds since 1970.</summary>
public sealed record Turn(int Id, int Station, double From, IReadOnlyList<Word> Words, double? Hz = null, double? Wpm = null)
{
    public string Details => Conversation.Numbers(Wpm, Hz);
}

/// <summary>Who said what. `Plain` has the words of each message, written out.</summary>
public sealed partial record Conversation(IReadOnlyList<Station> Stations, IReadOnlyList<Turn> Messages, IReadOnlyList<IReadOnlyList<Word>> Plain)
{
    public static readonly Conversation Empty = new([], [], []);

    public static string Numbers(double? wpm, double? hz) => string.Join(", ", new[]
    {
        wpm is { } w ? $"{Math.Round(w)}\u00a0WPM" : null,
        hz is { } h ? $"{Math.Round(h)}\u00a0Hz" : null,
    }.OfType<string>());

    /// <summary>As names are usually written.</summary>
    public static string Title(string text) => Capitals().Replace(text, x => x.Value[0] + x.Value[1..].ToLowerInvariant());

    /// <summary>The conversation as text, for copying.</summary>
    public string AsText() => string.Join(Environment.NewLine, Messages.Select(m =>
    {
        var details = m.Details.Length == 0 ? "" : $" ({m.Details.Replace('\u00a0', ' ')})";
        var words = string.Join(' ', m.Words.Select(x => x.Text));
        return $"{Utc.Show((long)m.From, "yyyy-MM-dd HH:mm:ss")} UTC  {Stations[m.Station].Label}{details}: {words}";
    }));

    /// <summary>A contact with one of the stations, as far as it is known.</summary>
    public Draft DraftOf(Station station, string own)
    {
        var me = own.Length == 0 ? null : Stations.FirstOrDefault(x => x.Call != null && Contacts.BaseCall(x.Call) == Contacts.BaseCall(own));
        // As numbers, where 9 and 0 were cut to N and T.
        static string? Digits(string? report) => report?.Replace('N', '9').Replace('T', '0');
        return new Draft
        {
            Time = Messages.FirstOrDefault(x => x.Station == station.Id) is { } first ? (long)first.From : null,
            Call = station.Call ?? "",
            Name = Title(station.Name ?? ""),
            Place = Title(station.Place ?? ""),
            Mode = "CW",
            Sent = Digits(station.Report),
            Received = Digits(me?.Report),
        };
    }

    [GeneratedRegex("[A-Z]+")]
    private static partial Regex Capitals();
}

/// <summary>What the form for a contact starts with.</summary>
public sealed record Draft
{
    /// <summary>The contact to correct, or null for a new one.</summary>
    public Contact? Existing { get; init; }

    /// <summary>Null for the time at which it is saved.</summary>
    public long? Time { get; init; }
    public string Call { get; init; } = "";
    public string Name { get; init; } = "";
    public string Place { get; init; } = "";
    public double? Khz { get; init; }
    public string Reference { get; init; } = "";
    public string? Mode { get; init; }
    public string? Sent { get; init; }
    public string? Received { get; init; }
}

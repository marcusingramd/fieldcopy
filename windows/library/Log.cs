using Microsoft.Data.Sqlite;

namespace Fieldcopy.Core;

public sealed record Logbook
{
    /// <summary>False until it has been read from storage.</summary>
    public bool Ready { get; init; }

    /// <summary>Whether the last change couldn't be saved.</summary>
    public bool Failed { get; init; }

    /// <summary>Latest first.</summary>
    public IReadOnlyList<Contact> Contacts { get; init; } = [];

    /// <summary>Latest first.</summary>
    public IReadOnlyList<Activation> Activations { get; init; } = [];

    /// <summary>The one that goes on now.</summary>
    public Activation? Active => Activations.FirstOrDefault(x => x.To == null);

    /// <summary>What an imported file has that the log doesn't.</summary>
    public (IReadOnlyList<Contact> Contacts, IReadOnlyList<Activation> Activations) Missing(Imported read)
    {
        // The same station, band and mode in the same minute.
        static object Same(Contact c) => (c.Call, c.Band, c.Mode, Math.Floor(c.Time / 60_000.0));
        var known = Contacts.Select(Same).ToHashSet();
        var fresh = read.Contacts.Where(c => known.Add(Same(c))).ToList();
        // The same place, callsign and day.
        static object About(Activation a) => (a.Programme, a.Station, string.Join(' ', a.References), Utc.Day(a.From));
        var existing = new Dictionary<string, string>();
        foreach (var a in read.Activations)
            if (Activations.FirstOrDefault(x => About(x).Equals(About(a))) is { } same) existing[a.Id] = same.Id;
        var added = read.Activations.Where(a => !existing.ContainsKey(a.Id) && fresh.Any(c => c.Activation == a.Id)).ToList();
        return ([.. fresh.Select(c => c.Activation != null && existing.TryGetValue(c.Activation, out var id) ? c with { Activation = id } : c)], added);
    }
}

/// <summary>What an import did.</summary>
public sealed record Added(int Count, int Known, int Skipped)
{
    public override string ToString() => string.Join(' ', new[]
    {
        $"{Contacts.Count(Count)} added.",
        Known > 0 ? $"{Known} already in the log." : "",
        Skipped > 0 ? $"{Skipped} left out, with no callsign or time." : "",
    }.Where(x => x.Length > 0));
}

/// <summary>The log. A change is shown at once and saved after, in order, on a thread of its own.</summary>
public sealed class Log : IDisposable
{
    private readonly Worker worker = new("log");
    private readonly Lock gate = new();
    private Database? database;

    public Log(string folder) => worker.Run(() =>
    {
        try
        {
            database = new Database(
                Path.Combine(folder, "log.db"),
                "CREATE TABLE IF NOT EXISTS contacts (id TEXT PRIMARY KEY, value TEXT NOT NULL);"
                    + "CREATE TABLE IF NOT EXISTS activations (id TEXT PRIMARY KEY, value TEXT NOT NULL)");
            var contacts = Values<Contact>("contacts");
            var activations = Values<Activation>("activations");
            Update(x => Merge(x, contacts, activations) with { Ready = true });
        }
        catch (SqliteException)
        {
            Update(x => x with { Ready = true, Failed = true });
        }
    });

    public Logbook Current { get; private set; } = new();

    /// <summary>Can be called on any thread.</summary>
    public event Action? Changed;

    private List<T> Values<T>(string table) where T : class =>
        [.. database!.Read($"SELECT value FROM {table}", x => Json.Try<T>(x.GetString(0))).OfType<T>()];

    private void Update(Func<Logbook, Logbook> change)
    {
        lock (gate) Current = change(Current);
        Changed?.Invoke();
    }

    private static Logbook Merge(Logbook log, IReadOnlyList<Contact> contacts, IReadOnlyList<Activation> activations)
    {
        var ids = contacts.Select(x => x.Id).ToHashSet();
        var places = activations.Select(x => x.Id).ToHashSet();
        return log with
        {
            Contacts = [.. contacts.Concat(log.Contacts.Where(x => !ids.Contains(x.Id))).OrderByDescending(x => x.Time)],
            Activations = [.. activations.Concat(log.Activations.Where(x => !places.Contains(x.Id))).OrderByDescending(x => x.From)],
        };
    }

    private void Save(Action<Database> change) => worker.Run(() =>
    {
        var failed = database == null;
        try
        {
            database?.Together(() => change(database));
        }
        catch (SqliteException)
        {
            failed = true;
        }
        if (failed != Current.Failed) Update(x => x with { Failed = failed });
    });

    public void Put(IReadOnlyList<Contact> contacts, IReadOnlyList<Activation> activations)
    {
        Update(x => Merge(x, contacts, activations));
        Save(db =>
        {
            foreach (var c in contacts) db.Run("INSERT OR REPLACE INTO contacts VALUES ($id, $value)", ("$id", c.Id), ("$value", Json.Write(c)));
            foreach (var a in activations) db.Run("INSERT OR REPLACE INTO activations VALUES ($id, $value)", ("$id", a.Id), ("$value", Json.Write(a)));
        });
    }

    public void Put(Contact contact) => Put([contact], []);

    public void Put(Activation activation) => Put([], [activation]);

    public void Delete(Contact contact)
    {
        Update(x => x with { Contacts = [.. x.Contacts.Where(c => c.Id != contact.Id)] });
        Save(db => db.Run("DELETE FROM contacts WHERE id = $id", ("$id", contact.Id)));
    }

    /// <summary>Its contacts stay in the log.</summary>
    public void Delete(Activation activation)
    {
        Put([.. Current.Contacts.Where(c => c.Activation == activation.Id).Select(c => c with { Activation = null })], []);
        Update(x => x with { Activations = [.. x.Activations.Where(a => a.Id != activation.Id)] });
        Save(db => db.Run("DELETE FROM activations WHERE id = $id", ("$id", activation.Id)));
    }

    /// <summary>Adds the contacts of an ADIF file that are not in the log yet, or returns null if it has none.</summary>
    public Added? Import(string source)
    {
        var read = Adif.Read(source, Contacts.NewId);
        if (read.Contacts.Count == 0) return null;
        var (contacts, activations) = Current.Missing(read);
        Put(contacts, activations);
        return new Added(contacts.Count, read.Contacts.Count - contacts.Count, read.Skipped);
    }

    public void Dispose()
    {
        worker.Dispose();
        database?.Dispose();
    }
}

using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

namespace Fieldcopy.Core;

/// <summary>What was decoded between starting and stopping. `Id` is when it started, in milliseconds since 1970.</summary>
public sealed record Entry(long Id, string Text);

/// <summary>The decoded text of earlier sessions.</summary>
public sealed partial class History : IDisposable
{
    private const int SaveAfter = 3000;

    private readonly Worker worker = new("history");
    private Database? database;

    public History(string folder) => worker.Run(() =>
    {
        try
        {
            database = new Database(Path.Combine(folder, "history.db"), "CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY, text TEXT NOT NULL)");
            Show(database.Read("SELECT id, text FROM sessions ORDER BY id DESC", x => new Entry(x.GetInt64(0), x.GetString(1))));
        }
        catch (SqliteException)
        {
            Show([]);
        }
    });

    /// <summary>The latest first, or null until they are loaded.</summary>
    public IReadOnlyList<Entry>? Entries { get; private set; }

    /// <summary>Called on a thread of its own.</summary>
    public event Action? Changed;

    private void Show(IReadOnlyList<Entry> all)
    {
        Entries = all;
        Changed?.Invoke();
    }

    /// <summary>A full disk must not end the decoding.</summary>
    private void Save(Action<Database> change)
    {
        try
        {
            if (database != null) change(database);
        }
        catch (SqliteException)
        {
        }
    }

    private void Put(Entry entry) => worker.Run(() =>
    {
        Save(db => db.Run("INSERT OR REPLACE INTO sessions VALUES ($id, $text)", ("$id", entry.Id), ("$text", entry.Text)));
        Show([entry, .. Entries!.Where(x => x.Id != entry.Id)]);
    });

    /// <summary>Adds those that are not here yet.</summary>
    public void Add(IReadOnlyList<Entry> entries) => worker.Run(() =>
    {
        var known = Entries!.Select(x => x.Id).ToHashSet();
        var fresh = entries.Where(x => known.Add(x.Id)).ToList();
        foreach (var x in fresh) Save(db => db.Run("INSERT INTO sessions VALUES ($id, $text)", ("$id", x.Id), ("$text", x.Text)));
        Show([.. Entries!.Concat(fresh).OrderByDescending(x => x.Id)]);
    });

    public void Delete(long id) => worker.Run(() =>
    {
        Save(db => db.Run("DELETE FROM sessions WHERE id = $id", ("$id", id)));
        Show([.. Entries!.Where(x => x.Id != id)]);
    });

    public void DeleteAll() => worker.Run(() =>
    {
        Save(db => db.Run("DELETE FROM sessions"));
        Show([]);
    });

    public void Dispose()
    {
        worker.Dispose();
        database?.Dispose();
    }

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();

    /// <summary>Keeps the text of a session as it grows.</summary>
    public sealed class Session(History history)
    {
        private readonly long id = Utc.Now;
        private readonly StringBuilder text = new();
        private string pending = "";
        private long savedAt = Utc.Now;

        public void Add(string copy, string next)
        {
            text.Append(copy);
            pending = next;
            if (string.IsNullOrWhiteSpace(copy) || Utc.Now - savedAt < SaveAfter) return;
            savedAt = Utc.Now;
            Save(text.ToString());
        }

        /// <summary>Also keeps what was still being worked out.</summary>
        public void End() => Save(text + pending);

        private void Save(string all)
        {
            var tidy = Spaces().Replace(all, " ").Trim();
            if (tidy.Length > 0) history.Put(new Entry(id, tidy));
        }
    }
}

using Microsoft.Data.Sqlite;

namespace Fieldcopy.Core;

/// <summary>A file with tables of one key and one value each.</summary>
public sealed class Database : IDisposable
{
    private readonly SqliteConnection connection;

    public Database(string path, string create)
    {
        connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path }.ToString());
        connection.Open();
        Run(create);
    }

    /// <summary>Lets go of files that were closed, which are kept open for a while.</summary>
    public static void Release() => SqliteConnection.ClearAllPools();

    public void Run(string sql, params (string, object)[] values)
    {
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in values) command.Parameters.AddWithValue(name, value);
        command.ExecuteNonQuery();
    }

    public List<T> Read<T>(string sql, Func<SqliteDataReader, T> row)
    {
        using var command = connection.CreateCommand();
        command.CommandText = sql;
        using var reader = command.ExecuteReader();
        var all = new List<T>();
        while (reader.Read()) all.Add(row(reader));
        return all;
    }

    /// <summary>All of it, or nothing.</summary>
    public void Together(Action change)
    {
        using var transaction = connection.BeginTransaction();
        change();
        transaction.Commit();
    }

    public void Dispose() => connection.Dispose();
}

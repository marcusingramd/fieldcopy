using System.Collections.Concurrent;

namespace Fieldcopy.Core;

/// <summary>A thread that does one thing after the other.</summary>
internal sealed class Worker : IDisposable
{
    private readonly BlockingCollection<Action> waiting = [];
    private readonly Thread thread;

    /// <summary>`idle` runs at least this often while it returns true.</summary>
    private Func<bool>? idle;
    private int every;

    public Worker(string name)
    {
        thread = new Thread(Work) { Name = name, IsBackground = true };
        thread.Start();
    }

    /// <summary>Only to be called on the thread itself.</summary>
    public void Repeat(int milliseconds, Func<bool> action) => (every, idle) = (milliseconds, action);

    public void Run(Action action)
    {
        if (!waiting.IsAddingCompleted) waiting.Add(action);
    }

    /// <summary>Waits until all that was asked for is done.</summary>
    public void Flush()
    {
        using var done = new ManualResetEventSlim();
        Run(done.Set);
        done.Wait();
    }

    private void Work()
    {
        while (!waiting.IsCompleted)
        {
            if (waiting.TryTake(out var action, idle == null ? Timeout.Infinite : every)) action();
            else if (idle != null && !idle()) idle = null;
        }
    }

    /// <summary>Finishes what was asked for.</summary>
    public void Dispose()
    {
        waiting.CompleteAdding();
        thread.Join();
        waiting.Dispose();
    }
}

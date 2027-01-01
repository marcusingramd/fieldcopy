using System.Diagnostics;

namespace Fieldcopy.Core;

/// <summary>Runs actions at their time to about a millisecond, which the timers of a window can't. `post` puts them on its thread.</summary>
public sealed class Clock : IClock, IDisposable
{
    private sealed class Alarm(Action action)
    {
        public Action Action => action;
        public bool Off { get; set; }
    }

    private readonly PriorityQueue<Alarm, double> alarms = new();
    private readonly Action<Action> post;
    private bool closed;

    public Clock(Action<Action> post)
    {
        this.post = post;
        new Thread(Run) { IsBackground = true, Name = "Clock", Priority = ThreadPriority.AboveNormal }.Start();
    }

    public double Now => Stopwatch.GetTimestamp() / (double)Stopwatch.Frequency;

    public Action After(double seconds, Action action)
    {
        var alarm = new Alarm(action);
        lock (alarms)
        {
            alarms.Enqueue(alarm, Now + seconds);
            Monitor.Pulse(alarms);
        }
        // On the same thread as the action, so one that was called off never runs.
        return () => alarm.Off = true;
    }

    private void Run()
    {
        lock (alarms)
        {
            while (!closed)
            {
                if (!alarms.TryPeek(out var next, out var at))
                {
                    Monitor.Wait(alarms);
                    continue;
                }
                var left = at - Now;
                if (left > 0)
                {
                    Monitor.Wait(alarms, (int)Math.Ceiling(left * 1000));
                    continue;
                }
                alarms.Dequeue();
                post(() =>
                {
                    if (!next.Off) next.Action();
                });
            }
        }
    }

    public void Dispose()
    {
        lock (alarms)
        {
            closed = true;
            Monitor.Pulse(alarms);
        }
    }
}

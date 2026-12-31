using Microsoft.UI.Dispatching;

namespace Fieldcopy;

/// <summary>Shows changes from other threads. Those that come while one waits to be shown are shown with it.</summary>
public sealed class Refresh(DispatcherQueue queue, Action show)
{
    private int waiting;

    public void Ask()
    {
        if (Interlocked.Exchange(ref waiting, 1) == 1) return;
        queue.TryEnqueue(() =>
        {
            Volatile.Write(ref waiting, 0);
            show();
        });
    }
}

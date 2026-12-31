using System.Text.Json;

namespace Fieldcopy.Core;

/// <summary>Follows the conversation on a thread of its own, as each look at it takes longer than decoding may wait.</summary>
public sealed class Talker : IDisposable
{
    private const int SaveAfter = 10_000;

    private readonly Worker worker = new("conversation");
    private readonly string path;
    private readonly List<string> waiting = [];
    private Native.Talk? talk;
    private long savedAt;

    /// <summary>Whether it is kept for when the app opens again.</summary>
    private volatile bool keeps;

    public Talker(string folder) => path = Path.Combine(folder, "conversation.json");

    public Conversation Current { get; private set; } = Conversation.Empty;

    /// <summary>Called on a thread of its own.</summary>
    public event Action? Changed;

    private void Show(Conversation? found)
    {
        if (found == null) return;
        Current = found;
        Changed?.Invoke();
    }

    /// <summary>Loads what was kept, if conversations are used.</summary>
    public void Open(bool keep)
    {
        keeps = keep;
        worker.Run(() =>
        {
            if (talk != null) return;
            var kept = "";
            try
            {
                if (File.Exists(path)) kept = File.ReadAllText(path);
            }
            catch (IOException)
            {
            }
            try
            {
                talk = new Native.Talk(kept);
            }
            catch (Exception e) when (e is InvalidOperationException or DllNotFoundException or BadImageFormatException)
            {
                // The decoder tells if the library is missing.
                return;
            }
            if (kept.Length > 0) Show(talk.Hear("[]"));
        });
    }

    internal void Hear(JsonElement letters)
    {
        lock (waiting) waiting.AddRange(letters.EnumerateArray().Select(x => x.GetRawText()));
        worker.Run(() =>
        {
            // All that arrived in the meantime at once.
            string all;
            lock (waiting)
            {
                if (waiting.Count == 0) return;
                all = $"[{string.Join(',', waiting)}]";
                waiting.Clear();
            }
            Show(talk?.Hear(all));
            if (Utc.Now - savedAt > SaveAfter) Save();
        });
    }

    /// <summary>Called when listening stops.</summary>
    internal void Ended() => worker.Run(Save);

    private void Save()
    {
        savedAt = Utc.Now;
        if (!keeps || talk == null || Current.Messages.Count == 0) return;
        // A full disk must not end the decoding.
        try
        {
            Files.Replace(path, talk.Memory);
        }
        catch (IOException)
        {
        }
    }

    private void Forget()
    {
        try
        {
            File.Delete(path);
        }
        catch (IOException)
        {
        }
    }

    public void Keep(bool on)
    {
        keeps = on;
        worker.Run(on ? Save : Forget);
    }

    /// <summary>Deletes what was kept, but not what is on the screen.</summary>
    public void DeleteKept() => worker.Run(Forget);

    public void Clear() => worker.Run(() =>
    {
        lock (waiting) waiting.Clear();
        talk?.Forget();
        Forget();
        Show(Conversation.Empty);
    });

    public void Dispose() => worker.Dispose();
}

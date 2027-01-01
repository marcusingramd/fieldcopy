using System.Runtime.CompilerServices;
using Betalgo.Ranul.OpenAI.ObjectModels.RequestModels;
using Fieldcopy.Core;
using Microsoft.AI.Foundry.Local;
using Microsoft.Extensions.Logging.Abstractions;

namespace Fieldcopy;

/// <summary>A language model that can be downloaded.</summary>
/// <param name="Size">In gigabytes, about.</param>
internal sealed record Model(string Id, string Name, double Size, string License)
{
    public override string ToString() => $"{Name}, {Size:0.0} GB";
}

/// <summary>
/// Runs a small language model on this computer with Foundry Local. Nothing of it is loaded, and nothing is asked of
/// Microsoft, until the user downloads a model.
/// </summary>
internal sealed class Assistant(string folder) : IDisposable
{
    public static readonly IReadOnlyList<Model> Models =
    [
        new("qwen2.5-1.5b", "Qwen2.5 1.5B", 1.2, "Apache 2.0"),
        new("phi-4-mini", "Phi-4 mini", 3.6, "MIT"),
    ];

    /// <summary>The model takes a lot of memory, so it isn't kept there for longer than this.</summary>
    private static readonly TimeSpan Idle = TimeSpan.FromMinutes(3);

    private readonly SemaphoreSlim one = new(1);
    private readonly string place = Path.Combine(folder, "models");
    private ICatalog? catalog;
    private IModel? loaded;
    private CancellationTokenSource? resting;

    /// <summary>The model that was downloaded, or null.</summary>
    public static Model? Chosen => Models.FirstOrDefault(x => x.Id == App.Store.Current.Model);

    private async Task<IModel> Find(Model model)
    {
        if (catalog == null)
        {
            Directory.CreateDirectory(place);
            if (!FoundryLocalManager.IsInitialized)
                await FoundryLocalManager.CreateAsync(new Configuration
                {
                    AppName = "Fieldcopy",
                    AppDataDir = place,
                    ModelCacheDir = Path.Combine(place, "cache"),
                    LogsDir = Path.Combine(place, "logs"),
                    DisableNonessentialTelemetry = true,
                }, NullLogger.Instance);
            catalog = await FoundryLocalManager.Instance.GetCatalogAsync();
        }
        return await catalog.GetModelAsync(model.Id) ?? throw new IOException("The model is not available.");
    }

    /// <summary>Runs on another thread, as the library works a while before it waits.</summary>
    private async Task<T> Alone<T>(Func<Task<T>> action, CancellationToken cancel = default)
    {
        await one.WaitAsync(cancel);
        try
        {
            return await Task.Run(action, cancel);
        }
        finally
        {
            one.Release();
        }
    }

    /// <summary>`progress` gets percents, on any thread. Fails without a connection.</summary>
    public Task Download(Model model, Action<float> progress, CancellationToken cancel) => Alone(async () =>
    {
        await (await Find(model)).DownloadAsync(progress, cancel);
        return true;
    }, cancel);

    /// <summary>Deletes the model that was downloaded.</summary>
    public Task Delete(Model model) => Alone(async () =>
    {
        var found = await Find(model);
        await Unload();
        await found.RemoveFromCacheAsync();
        return true;
    });

    private async Task Unload()
    {
        if (loaded == null) return;
        await loaded.UnloadAsync();
        loaded = null;
    }

    /// <summary>Gives the answer as it is written, each time all of it so far.</summary>
    public async IAsyncEnumerable<string> Ask(Model model, string prompt, int most, [EnumeratorCancellation] CancellationToken cancel)
    {
        resting?.Cancel();
        await one.WaitAsync(cancel);
        try
        {
            var chat = await Task.Run(async () =>
            {
                if (loaded == null)
                {
                    var found = await Find(model);
                    await found.LoadAsync(cancel);
                    loaded = found;
                }
#pragma warning disable CS0618
                return await loaded.GetChatClientAsync(cancel);
#pragma warning restore CS0618
            }, cancel);
            (chat.Settings.Temperature, chat.Settings.MaxTokens) = (0, most);
            var answer = "";
            await foreach (var part in chat.CompleteChatStreamingAsync([ChatMessage.FromUser(prompt)], cancel))
            {
                answer += part.Choices?.FirstOrDefault()?.Message?.Content;
                yield return answer.Trim();
            }
        }
        finally
        {
            one.Release();
            _ = Rest();
        }
    }

    private async Task Rest()
    {
        var now = resting = new CancellationTokenSource();
        try
        {
            await Task.Delay(Idle, now.Token);
            await Alone(async () =>
            {
                if (!now.IsCancellationRequested) await Unload();
                return true;
            });
        }
        catch (OperationCanceledException)
        {
            // It is used again.
        }
    }

    public void Dispose()
    {
        if (FoundryLocalManager.IsInitialized) FoundryLocalManager.Instance.Dispose();
    }
}

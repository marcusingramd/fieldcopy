using System.Diagnostics;
using Betalgo.Ranul.OpenAI.ObjectModels.RequestModels;
using Microsoft.AI.Foundry.Local;
using Microsoft.Extensions.Logging.Abstractions;

// Lists the models there are, and lets those named try the two tasks.
var folder = Path.Combine(Path.GetTempPath(), "try-models");
await FoundryLocalManager.CreateAsync(new Configuration { AppName = "try", DisableNonessentialTelemetry = true, AppDataDir = folder, ModelCacheDir = Path.Combine(folder, "models"), LogsDir = Path.Combine(folder, "logs") }, NullLogger.Instance);
var manager = FoundryLocalManager.Instance;
foreach (var ep in manager.DiscoverEps()) Console.WriteLine($"provider {ep.Name} {ep.IsRegistered}");
var catalog = await manager.GetCatalogAsync();
if (args is ["list"])
    foreach (var m in await catalog.ListModelsAsync())
        foreach (var v in m.Variants)
            Console.WriteLine($"{m.Alias} | {v.Info.Id} | {v.Info.Task} | {v.Info.FileSizeMb} MB | {v.Info.License} | {v.Info.Runtime?.DeviceType} {v.Info.Runtime?.ExecutionProvider}");
var prompts = new[] { ("correct", File.ReadAllText("correct.txt")), ("summarize", File.ReadAllText("summarize.txt")) };
if (args is not ["list"])
    foreach (var alias in args)
    {
        try
        {
            var model = await catalog.GetModelAsync(alias) ?? throw new("not in the catalog");
            var watch = Stopwatch.StartNew();
            await model.DownloadAsync(_ => { });
            Console.WriteLine($"== {alias}: {model.Id}, downloaded in {watch.Elapsed.TotalSeconds:0} s");
            watch.Restart();
            await model.LoadAsync();
            Console.WriteLine($"loaded in {watch.Elapsed.TotalSeconds:0.0} s");
            var chat = await model.GetChatClientAsync();
            (chat.Settings.Temperature, chat.Settings.MaxTokens) = (0, 500);
            foreach (var (name, prompt) in prompts)
            {
                watch.Restart();
                var text = "";
                await foreach (var part in chat.CompleteChatStreamingAsync([ChatMessage.FromUser(alias.StartsWith("phi") || alias.StartsWith("mini") ? prompt : prompt + " /no_think")], CancellationToken.None))
                    text += part.Choices?.FirstOrDefault()?.Message?.Content;
                Console.WriteLine($"-- {name}, {watch.Elapsed.TotalSeconds:0.0} s, {Process.GetCurrentProcess().WorkingSet64 / 1_000_000} MB\n{text}");
            }
            await model.UnloadAsync();
            await model.RemoveFromCacheAsync();
        }
        catch (Exception e) { Console.WriteLine($"{alias}: {e}"); }
    }
manager.Dispose();

using Fieldcopy.Core;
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
string[] heard =
[
    "CQ POTA CQ POTA DE N0ABC N0A BC K N0ABC DE WB9XYZ WB9XYZ GA UR 559 55 9 IN WI WI BK BK TU JIM UR 579 579 CO CO BK BK QSL TNX FER PAR K 73 DE WB9XYZ EE",
    "G4ABC DE EA5XYZ GE DR OM ES TNX FER CAL L UR RST 539 539 QS B QSB NAME MAR IA MARIA QTH VALENC IA VALENCIA HW? G4ABC DE EA5XYZ KN EA5XYZ DE G4ABC R GE MARI A UR RST 589 589 NAME PETER PETER QTH LEED S LEEDS PWR 100 W ANT DIPOL E WX RA IN 9 C SO HW? EA5XYZ DE G4ABC KN",
    "VK7ABC DE VK7XYZ R R SOLI D COPY MIKE ALL OK HR BE EN PAINTING THE SHED TODAY ES TOO HO T NW 31 C HI HI THE NEW PADD LE WRKS FB BUT MY SPEE D IS SLOW ABT 14 WPM SRI QR M FM THE SOLAR INVERTE R MUST GO DINNER IS RDY 73 73 VK7ABC DE VK7XYZ SK",
    "JA1ABC DE K7XYZ UR 59 9 59 9 OR OR OP SA M SAM HW CPY? KN K7XYZ DE JA1ABC R TU SAM UR 449 44 9 QRN OP KE N KEN TOKYO TOK YO PSE QSL VIA BUR O BURO 73 K7XYZ DE JA1ABC SK",
];
var prompts = heard.Select(x => ("correct", x, Writing.Correcting(x))).Concat(Directory.GetFiles("told").Select(File.ReadAllText).Select(x => ("summarize", x, Writing.Summarizing(x)))).ToArray();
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
            foreach (var (name, source, prompt) in prompts)
            {
                watch.Restart();
                var text = "";
                await foreach (var part in chat.CompleteChatStreamingAsync([ChatMessage.FromUser(alias.StartsWith("phi") || alias.StartsWith("mini") ? prompt : "/no_think\n" + prompt)], CancellationToken.None))
                    text += part.Choices?.FirstOrDefault()?.Message?.Content;
                Console.WriteLine($"-- {name}, {watch.Elapsed.TotalSeconds:0.0} s, {Process.GetCurrentProcess().WorkingSet64 / 1_000_000} MB\n{text.Trim()}{(name == "correct" ? $"\nTAKEN {Writing.Corrected(source, text)}" : "")}");
            }
            await model.UnloadAsync();
            await model.RemoveFromCacheAsync();
        }
        catch (Exception e) { Console.WriteLine($"{alias}: {e}"); }
    }
manager.Dispose();

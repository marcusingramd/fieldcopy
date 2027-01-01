using System.Runtime.InteropServices;
using Fieldcopy.Core;
using Microsoft.UI.Xaml;

namespace Fieldcopy;

public partial class App : Application
{
    private const uint Continuous = 0x80000000, KeepAwake = 0x1;

    /// <summary>Only one copy of the app may use the files.</summary>
    private Mutex? only;

    /// <summary>Where everything is kept. Another folder is for trying things out.</summary>
    private static readonly string Folder = Environment.GetEnvironmentVariable("FIELDCOPY_DATA")
        ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Fieldcopy", "Data");

    public App()
    {
        // The last error is kept, to find out what went wrong.
        UnhandledException += (_, e) => Keep($"{e.Message}{Environment.NewLine}{e.Exception}");
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Keep($"{e.ExceptionObject}");
        InitializeComponent();
    }

    private static void Keep(string error)
    {
        try
        {
            Directory.CreateDirectory(Folder);
            File.WriteAllText(Path.Combine(Folder, "error.txt"), $"{DateTime.UtcNow:u} {Version}{Environment.NewLine}{error}");
        }
        catch (IOException)
        {
            // It closes in any case.
        }
    }

    public static Store Store { get; private set; } = null!;
    public static History History { get; private set; } = null!;
    public static Log Log { get; private set; } = null!;
    public static Talker Talker { get; private set; } = null!;
    public static Recordings Recordings { get; private set; } = null!;
    public static Listener Listener { get; private set; } = null!;
    internal static Assistant Assistant { get; private set; } = null!;

    /// <summary>What the user has learned.</summary>
    public static Study Study { get; private set; } = null!;
    public static Speaker Speaker { get; private set; } = null!;
    public static Feeds Feeds { get; private set; } = null!;
    public static Clock Clock { get; private set; } = null!;

    /// <summary>A new version, once one was found.</summary>
    public static Update? Update { get; private set; }

    /// <summary>Called on the window's thread.</summary>
    public static event Action? Updated;

    public static Version Version { get; } = typeof(App).Assembly.GetName().Version!;

    public static MainWindow Window { get; private set; } = null!;

    /// <summary>Looks for a new version. Fails without a connection.</summary>
    public static async Task CheckForUpdate()
    {
        var own = new Version(Version.ToString(3));
        var arm = RuntimeInformation.ProcessArchitecture == Architecture.Arm64;
        Update = await Updates.Check(own, arm ? "_windows_arm64.exe" : "_windows_x64.exe");
        Store.Change(x => x with { CheckedAt = DateTime.UtcNow });
        Updated?.Invoke();
    }

    /// <summary>Looks once a day, when the app opens.</summary>
    private static async Task CheckDaily()
    {
        if (DateTime.UtcNow - Store.Current.CheckedAt < TimeSpan.FromDays(1)) return;
        try
        {
            await CheckForUpdate();
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException)
        {
            // It wasn't asked for, so there is nothing to say.
        }
    }

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        only = new Mutex(true, "Fieldcopy", out var first);
        if (!first)
        {
            var window = FindWindow(null, "Fieldcopy");
            if (window != 0)
            {
                ShowWindow(window, 9);
                SetForegroundWindow(window);
            }
            Exit();
            return;
        }
        Directory.CreateDirectory(Folder);
        Store = new Store(Folder);
        History = new History(Folder);
        Log = new Log(Folder);
        Talker = new Talker(Folder);
        Recordings = new Recordings(Path.Combine(Folder, "recordings"));
        Listener = new Listener(Store, History, Talker, Recordings);
        Listener.Load(Store.Current.Mode);

        Assistant = new Assistant(Folder);
        Study = new Study(Folder);
        Feeds = new Feeds(Folder);
        var queue = Microsoft.UI.Dispatching.DispatcherQueue.GetForCurrentThread();
        Speaker = new Speaker(x => queue.TryEnqueue(() => x()));
        Clock = new Clock(x => queue.TryEnqueue(Microsoft.UI.Dispatching.DispatcherQueuePriority.High, () => x()));

        Window = new MainWindow();
        // The computer stays awake while it listens.
        var awake = new Refresh(Window.DispatcherQueue, () =>
            SetThreadExecutionState(Listener.Current.Status == Status.Listening ? Continuous | KeepAwake : Continuous));
        Listener.Changed += awake.Ask;
        Window.Closed += (_, _) => End();
        Window.Activate();
        _ = CheckDaily();
    }

    /// <summary>Waits until all is saved.</summary>
    private static void End()
    {
        Clock.Dispose();
        Assistant.Dispose();
        Listener.Dispose();
        Talker.Dispose();
        Recordings.Dispose();
        History.Dispose();
        Log.Dispose();
    }

    /// <summary>Deletes all that the app keeps, and closes it.</summary>
    public static void DeleteEverything()
    {
        End();
        Database.Release();
        foreach (var file in Directory.GetFiles(Folder, "*", SearchOption.AllDirectories))
        {
            try
            {
                File.Delete(file);
            }
            catch (IOException)
            {
                // Something else has it open.
            }
        }
        Environment.Exit(0);
    }

    [LibraryImport("kernel32.dll")]
    private static partial uint SetThreadExecutionState(uint flags);

    [LibraryImport("user32.dll", EntryPoint = "FindWindowW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial nint FindWindow(string? kind, string title);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool ShowWindow(nint window, int how);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetForegroundWindow(nint window);
}

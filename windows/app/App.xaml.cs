using System.Runtime.InteropServices;
using Fieldcopy.Core;
using Microsoft.UI.Xaml;

namespace Fieldcopy;

public partial class App : Application
{
    private const uint Continuous = 0x80000000, KeepAwake = 0x1;

    /// <summary>Only one copy of the app may use the files.</summary>
    private Mutex? only;

    public App() => InitializeComponent();

    public static Store Store { get; private set; } = null!;
    public static History History { get; private set; } = null!;
    public static Log Log { get; private set; } = null!;
    public static Talker Talker { get; private set; } = null!;
    public static Listener Listener { get; private set; } = null!;
    public static MainWindow Window { get; private set; } = null!;

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        // Another folder is for trying things out.
        var other = Environment.GetEnvironmentVariable("FIELDCOPY_DATA");
        var folder = other ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Fieldcopy", "Data");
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
        Directory.CreateDirectory(folder);
        Store = new Store(folder);
        History = new History(folder);
        Log = new Log(folder);
        Talker = new Talker(folder);
        Listener = new Listener(Store, History, Talker);
        Listener.Load(Store.Current.Mode);

        Window = new MainWindow();
        // The computer stays awake while it listens.
        var awake = new Refresh(Window.DispatcherQueue, () =>
            SetThreadExecutionState(Listener.Current.Status == Status.Listening ? Continuous | KeepAwake : Continuous));
        Listener.Changed += awake.Ask;
        Window.Closed += (_, _) =>
        {
            Listener.Dispose();
            Talker.Dispose();
            History.Dispose();
            Log.Dispose();
        };
        Window.Activate();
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

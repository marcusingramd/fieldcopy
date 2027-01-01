using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;

namespace Fieldcopy.Practice;

/// <summary>Settings that show in several places, and follow each other.</summary>
internal abstract partial class Options : UserControl
{
    private readonly StackPanel all = new() { Spacing = 16 };
    private readonly List<Action> refresh = [];

    /// <summary>Whether the controls are being set, and not by the user.</summary>
    private bool filling;

    protected Options()
    {
        Content = all;
        Loaded += (_, _) =>
        {
            App.Store.Changed += OnStore;
            Show();
        };
        Unloaded += (_, _) => App.Store.Changed -= OnStore;
    }

    protected static SoundSettings Sound => App.Store.Current.Sound;
    protected static KeyingSettings Keying => App.Store.Current.Keying;

    protected static void Tune(Func<SoundSettings, SoundSettings> patch) => App.Store.Change(x => x with { Sound = patch(x.Sound) });

    protected static void TuneKey(Func<KeyingSettings, KeyingSettings> patch) => App.Store.Change(x => x with { Keying = patch(x.Keying) });

    private void OnStore(Settings before) => Show();

    private void Show()
    {
        filling = true;
        foreach (var x in refresh) x();
        filling = false;
    }

    /// <summary>`update` is called when the settings changed.</summary>
    protected T Add<T>(T control, Action<T> update) where T : UIElement
    {
        all.Children.Add(control);
        refresh.Add(() => update(control));
        return control;
    }

    protected void Slider(Func<string> name, int from, Func<int> to, int step, Func<int> get, Action<int> set, Func<bool>? shown = null)
    {
        var slider = new Slider { Minimum = from, Maximum = to(), StepFrequency = step, SmallChange = step, Value = get() };
        slider.ValueChanged += (_, e) =>
        {
            if (!filling) set((int)Math.Round(e.NewValue));
        };
        Add(slider, x =>
        {
            x.Maximum = to();
            x.Value = get();
            x.Header = name();
            x.Visibility = shown?.Invoke() == false ? Visibility.Collapsed : Visibility.Visible;
        });
    }

    protected void Switch(string name, string? hint, Func<bool> get, Action<bool> set)
    {
        var toggle = new ToggleSwitch { Header = name, OnContent = hint ?? "On", OffContent = hint ?? "Off" };
        toggle.Toggled += (_, _) =>
        {
            if (!filling) set(toggle.IsOn);
        };
        Add(toggle, x => x.IsOn = get());
    }

    protected void Pick<T>(string name, IReadOnlyList<(T Value, string Label)> from, Func<T> get, Action<T> set)
    {
        var box = new ComboBox { Header = name, ItemsSource = from.Select(x => x.Label).ToList(), HorizontalAlignment = HorizontalAlignment.Stretch };
        box.SelectionChanged += (_, _) =>
        {
            if (!filling && box.SelectedIndex >= 0) set(from[box.SelectedIndex].Value);
        };
        Add(box, x => x.SelectedIndex = from.ToList().FindIndex(y => Equals(y.Value, get())));
    }

    /// <summary>Speed of the Morse that is played, with or without Farnsworth spacing.</summary>
    protected void Speeds()
    {
        // With Farnsworth spacing the overall speed stays below the character speed. Without it they are the same.
        static bool Farnsworth() => Sound.EffectiveWpm < Sound.Wpm;
        Switch("Farnsworth spacing", "Plays characters at full speed with longer gaps between them.", Farnsworth,
            on => Tune(x => x with { EffectiveWpm = on ? Math.Min(10, (x.Wpm + 1) / 2) : x.Wpm }));
        Slider(() => $"{(Farnsworth() ? "Character speed" : "Speed")}: {Sound.Wpm} WPM", 10, () => 40, 1, () => Sound.Wpm,
            to => Tune(x => x with { Wpm = to, EffectiveWpm = Farnsworth() ? Math.Min(x.EffectiveWpm, to - 1) : to }));
        Slider(() => $"Overall speed: {Sound.EffectiveWpm} WPM", 5, () => Math.Max(6, Sound.Wpm - 1), 1, () => Math.Min(Sound.EffectiveWpm, Math.Max(6, Sound.Wpm - 1)),
            to => Tune(x => x with { EffectiveWpm = to }), Farnsworth);
    }
}

internal sealed partial class SpeedOptions : Options
{
    public SpeedOptions() => Speeds();
}

/// <summary>How Morse sounds in Practice.</summary>
internal sealed partial class SoundOptions : Options
{
    private static readonly IReadOnlyList<(ToneKind Kind, string Label, string Text)> Kinds =
    [
        (ToneKind.Clean, "Clean", "A steady, pure tone."),
        (ToneKind.Chirp, "Chirp", "The pitch slides at the start of each signal, like a transmitter with a weak power supply."),
        (ToneKind.Drift, "Drift", "The pitch wanders slowly, like a transmitter with worn or warming parts."),
        (ToneKind.Hum, "Hum", "A rough tone with mains hum, like a transmitter with failing capacitors."),
        (ToneKind.Buzzer, "Buzzer", "A harsh buzz, like a mechanical practice set."),
        (ToneKind.Spark, "Spark", "A raspy, noisy tone, like an early spark transmitter."),
    ];

    public SoundOptions()
    {
        Switch("Silent mode", null, () => Sound.Silent, on =>
        {
            App.Speaker.Stop();
            Tune(x => x with { Silent = on });
        });
        Pick("Tone", [.. Kinds.Select(x => (x.Kind, x.Label))], () => Sound.Tone, kind =>
        {
            Tune(x => x with { Tone = kind });
            App.Speaker.Play("R", Sound);
        });
        Add(Ui.Hint(""), x => x.Text = Kinds.First(y => y.Kind == Sound.Tone).Text);
        Speeds();
        Slider(() => $"Pitch: {Sound.Pitch} Hz", 300, () => 1000, 10, () => Sound.Pitch, to => Tune(x => x with { Pitch = to }));
        Slider(() => $"Volume: {Sound.Volume}%", 0, () => 100, 5, () => Sound.Volume, to => Tune(x => x with { Volume = to }));
        var test = Ui.Button("Test", () => App.Speaker.Play("PARIS PARIS", Sound));
        var reset = Ui.Button("Reset to default", () =>
        {
            App.Speaker.Stop();
            Tune(_ => new());
        });
        Add(Ui.Row(8, test, reset), _ => (test.IsEnabled, reset.IsEnabled) = (!Sound.Silent, Sound != new SoundSettings()));
        Unloaded += (_, _) => App.Speaker.Stop();
    }
}

/// <summary>Key type, which keys of the keyboard to use, and speed.</summary>
internal sealed partial class KeyOptions : Options
{
    public static string Label(KeyType type) => type == KeyType.Straight ? "Straight key" : "Paddles";

    public static string Label(Lever lever) => lever switch { Lever.Straight => "Key", Lever.Dit => "Dit", _ => "Dah" };

    private Lever? waiting;

    public KeyOptions()
    {
        Pick("Key type", [.. Enum.GetValues<KeyType>().Select(x => (x, Label(x)))], () => Keying.Type, to => TuneKey(x => x with { Type = to }));
        foreach (var lever in Enum.GetValues<Lever>()) Choose(lever);
        Slider(() => $"Keying speed: {Keying.Wpm} WPM", 5, () => 40, 1, () => Keying.Wpm, to => TuneKey(x => x with { Wpm = to }));
        Slider(() => $"Dah length: {Keying.DahLength:0.0} dits", 20, () => 40, 1, () => (int)Math.Round(Keying.DahLength * 10), to => TuneKey(x => x with { DahLength = to / 10.0 }));
    }

    private void Choose(Lever lever)
    {
        var button = new Button { MinWidth = 120 };
        button.Click += (_, _) => Wait(button, waiting == lever ? null : lever);
        button.LostFocus += (_, _) => Wait(button, null);
        button.PreviewKeyDown += (_, e) =>
        {
            if (waiting != lever || e.Key is Windows.System.VirtualKey.Tab or Windows.System.VirtualKey.Enter) return;
            e.Handled = true;
            // Chosen once it is let go, so that it does not press anything here.
        };
        button.PreviewKeyUp += (_, e) =>
        {
            if (waiting != lever || e.Key is Windows.System.VirtualKey.Tab or Windows.System.VirtualKey.Enter) return;
            e.Handled = true;
            if (e.Key != Windows.System.VirtualKey.Escape) TuneKey(x => x.Bind(lever, Keys.Bind(e)));
            Wait(button, null);
        };
        var name = Ui.Text($"{Label(lever)} on the keyboard");
        name.VerticalAlignment = VerticalAlignment.Center;
        Add(Ui.Beside(12, name, button), x =>
        {
            x.Visibility = Keying.Levers.Contains(lever) ? Visibility.Visible : Visibility.Collapsed;
            if (waiting != lever) button.Content = Keying.Binding(lever).Label;
        });

        void Wait(Button on, Lever? now)
        {
            if (now == null && waiting != lever) return;
            waiting = now;
            on.Content = now == null ? Keying.Binding(lever).Label : "Press a key";
        }
    }
}

/// <summary>The keys of a keyboard.</summary>
internal static partial class Keys
{
    /// <summary>The virtual key. Those on the left and right are told apart, as adapters for paddles use them.</summary>
    public static int CodeOf(KeyRoutedEventArgs e) => (int)e.Key switch
    {
        16 => e.KeyStatus.ScanCode == 0x36 ? 161 : 160,
        17 => e.KeyStatus.IsExtendedKey ? 163 : 162,
        18 => e.KeyStatus.IsExtendedKey ? 165 : 164,
        var x => x,
    };

    public static KeyBinding Bind(KeyRoutedEventArgs e)
    {
        var code = CodeOf(e);
        return new KeyBinding(code, NameOf(code));
    }

    private static string NameOf(int code)
    {
        // As it is printed on the key, whatever the language of the keyboard.
        var shown = (char)(MapVirtualKey((uint)code, 2) & 0xFFFF);
        return code switch
        {
            32 => "Space",
            160 => "Left Shift",
            161 => "Right Shift",
            162 => "Left Ctrl",
            163 => "Right Ctrl",
            164 => "Left Alt",
            165 => "Right Alt",
            >= 96 and <= 105 => $"Number pad {code - 96}",
            _ when shown > ' ' => $"{shown}",
            _ => $"{(Windows.System.VirtualKey)code}",
        };
    }

    [System.Runtime.InteropServices.LibraryImport("user32.dll", EntryPoint = "MapVirtualKeyW")]
    private static partial uint MapVirtualKey(uint code, uint kind);
}

using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Windows.System;

namespace Fieldcopy.Controls;

/// <summary>A new contact, or one to correct. The same as src/components/ContactForm.tsx.</summary>
public sealed partial class ContactForm : UserControl
{
    private readonly string id = Contacts.NewId();
    private Draft draft = new();
    private string mode = "";
    private bool more;

    /// <summary>What is wrong is shown once the user tried to save it.</summary>
    private bool tried;
    private bool ready;

    public ContactForm() => InitializeComponent();

    /// <summary>Called when Enter is pressed.</summary>
    public event Action? Entered;

    private Contact? Existing => draft.Existing;

    private static Activation? Active => App.Log.Current.Active;

    public bool More
    {
        get => more;
        set
        {
            more = value;
            Check();
        }
    }

    public void Fill(Draft next)
    {
        ready = false;
        draft = next;
        var defaults = App.Store.Current.Log;
        var c = Existing;
        mode = c?.Mode ?? next.Mode ?? defaults.Mode;
        Call.Text = c?.Call ?? next.Call;
        Mode.ItemsSource = mode.Length == 0 || Contacts.Modes.Contains(mode) ? Contacts.Modes : [mode, .. Contacts.Modes];
        Mode.SelectedItem = mode;
        Sent.Text = c?.Sent ?? next.Sent ?? Contacts.UsualReport(mode);
        Received.Text = c?.Received ?? next.Received ?? Contacts.UsualReport(mode);
        // One that is known only by its band, as in a file from elsewhere, keeps it.
        Mhz.Text = (c?.Khz ?? next.Khz) is { } khz ? Contacts.ShowFrequency(khz) : c == null ? defaults.Frequency : "";
        var band = c?.Band ?? "";
        Band.ItemsSource = band.Length == 0 || Contacts.Bands.Contains(band) ? Contacts.Bands : [band, .. Contacts.Bands];
        Band.SelectedItem = band.Length == 0 ? null : band;
        Called.Text = c?.Name ?? next.Name;
        Place.Text = c?.Place ?? next.Place;
        Reference.Text = c?.Reference ?? next.Reference;
        Notes.Text = c?.Notes ?? "";
        SetTime(c?.Time ?? next.Time);
        Now.IsChecked = (c?.Time ?? next.Time) == null;
        Now.Visibility = Now.IsChecked == true ? Visibility.Visible : Visibility.Collapsed;
        more = c != null || next.Call.Length > 0;
        ready = true;
        Check();
    }

    private void SetTime(long? time)
    {
        Date.Text = Utc.Day(time ?? Utc.Now);
        Clock.Text = Utc.Clock(time ?? Utc.Now);
    }

    /// <summary>What was typed, or null if some of it can't be right.</summary>
    private Contact? Read()
    {
        var call = string.Concat(Call.Text.Where(x => !char.IsWhiteSpace(x))).ToUpperInvariant();
        var khz = Contacts.ReadFrequency(Mhz.Text);
        var typed = Utc.Read(Date.Text, Clock.Text);
        var time = Now.IsChecked == true ? Utc.Now : typed;
        if (!Contacts.IsCallsign(call) || time is not { } at || (khz == null && !string.IsNullOrWhiteSpace(Mhz.Text))) return null;
        // An edited contact keeps its seconds unless the time changed.
        if ((Existing?.Time ?? draft.Time) is { } before && Now.IsChecked != true && at == before - before % 60_000) at = before;
        return new Contact
        {
            Id = Existing?.Id ?? id,
            Time = at,
            Call = call,
            Khz = khz,
            Band = khz is { } known ? Contacts.BandFor(known) : Band.SelectedItem as string ?? "",
            Mode = mode,
            Sent = Sent.Text.Trim().ToUpperInvariant(),
            Received = Received.Text.Trim().ToUpperInvariant(),
            Name = Called.Text.Trim(),
            Place = Place.Text.Trim(),
            Reference = Reference.Text.Trim().ToUpperInvariant(),
            Notes = Notes.Text.Trim(),
            Station = Existing?.Station ?? Active?.Station ?? App.Store.Current.Log.Call,
            Activation = Existing != null ? Existing.Activation : Active?.Id,
        };
    }

    /// <summary>Saves it to the log, unless some of it can't be right.</summary>
    public Contact? Save()
    {
        tried = true;
        Check();
        if (Read() is not { } contact) return null;
        App.Log.Put(contact);
        // One from a conversation says nothing about the next.
        if (Existing == null && draft.Call.Length == 0)
            App.Store.Change(x => x with { Log = x.Log with { Frequency = Mhz.Text.Trim(), Mode = mode } });
        return contact;
    }

    /// <summary>Shows what fits what was typed.</summary>
    private void Check()
    {
        if (!ready) return;
        static Visibility If(bool shown) => shown ? Visibility.Visible : Visibility.Collapsed;
        var khz = Contacts.ReadFrequency(Mhz.Text);
        var band = khz is { } known ? Contacts.BandFor(known) : "";
        var active = Existing == null ? Active : App.Log.Current.Activations.FirstOrDefault(x => x.Id == Existing.Activation);
        var now = Now.IsChecked == true;
        Mhz.Header = band.Length == 0 ? "MHz" : $"MHz, {band}";
        BadMhz.Visibility = If(khz == null && !string.IsNullOrWhiteSpace(Mhz.Text));
        BadCall.Text = tried && !Contacts.IsCallsign(Call.Text.Trim()) ? "Enter a callsign" : "";
        BadCall.Visibility = If(BadCall.Text.Length > 0);
        Reference.Header = $"Their {active?.Programme.Place.ToLowerInvariant() ?? "park or summit"}";
        Reference.Visibility = If(more || active != null);
        Called.Visibility = Place.Visibility = Notes.Visibility = When.Visibility = If(more);
        Band.Visibility = If(more && khz == null);
        Times.Visibility = If(!now);
        BadTime.Visibility = If(!now && Utc.Read(Date.Text, Clock.Text) == null);
        var (about, twice) = Read() is { } contact ? Contacts.About(contact, App.Log.Current.Contacts) : ("", false);
        About.Text = about;
        About.Style = (Style)Application.Current.Resources[twice ? "Wrong" : "Small"];
        About.Visibility = If(about.Length > 0);
    }

    public void FocusCall() => Call.Focus(FocusState.Programmatic);

    private void OnTyped(object sender, TextChangedEventArgs e) => Check();

    private void OnBand(object sender, SelectionChangedEventArgs e) => Check();

    private void OnMode(object sender, SelectionChangedEventArgs e)
    {
        if (!ready || Mode.SelectedItem is not string next) return;
        var before = Contacts.UsualReport(mode);
        if (Sent.Text == before) Sent.Text = Contacts.UsualReport(next);
        if (Received.Text == before) Received.Text = Contacts.UsualReport(next);
        mode = next;
        Check();
    }

    private void OnNow(object sender, RoutedEventArgs e)
    {
        if (!ready) return;
        if (Now.IsChecked != true) SetTime(null);
        Check();
    }

    private void OnKey(object sender, KeyRoutedEventArgs e)
    {
        if (e.Key != VirtualKey.Enter || e.OriginalSource is not TextBox { AcceptsReturn: false }) return;
        e.Handled = true;
        Entered?.Invoke();
    }
}

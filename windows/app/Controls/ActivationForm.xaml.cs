using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Controls;

/// <summary>Starts an activation, or corrects one.</summary>
public sealed partial class ActivationForm : UserControl
{
    private readonly Activation? activation;

    public ActivationForm(Activation? activation)
    {
        InitializeComponent();
        this.activation = activation;
        Programmes.ItemsSource = Programme.All;
        Programmes.SelectedItem = activation?.Programme ?? Programme.Pota;
        Places.Text = string.Join(", ", activation?.References ?? []);
        Station.Text = activation?.Station ?? App.Store.Current.Log.Call;
    }

    private Programme Chosen => Programmes.SelectedItem as Programme ?? Programme.Pota;

    private void OnProgramme(object sender, SelectionChangedEventArgs e)
    {
        Places.Header = $"{Chosen.Place} reference";
        Hint.Visibility = Chosen == Programme.Pota ? Visibility.Visible : Visibility.Collapsed;
        BadPlaces.Visibility = Visibility.Collapsed;
    }

    /// <summary>Returns false if some of it can't be right.</summary>
    public bool Save()
    {
        var references = Contacts.ReadReferences(Chosen, Places.Text);
        var station = Station.Text.Trim().ToUpperInvariant();
        var known = Contacts.IsCallsign(station);
        BadPlaces.Text = $"Enter a reference such as {Chosen.Example}";
        BadPlaces.Visibility = references == null ? Visibility.Visible : Visibility.Collapsed;
        BadStation.Visibility = known ? Visibility.Collapsed : Visibility.Visible;
        if (references == null || !known) return false;
        App.Log.Put(activation == null
            ? new Activation { Id = Contacts.NewId(), Programme = Chosen, References = references, Station = station, From = Utc.Now }
            : activation with { Programme = Chosen, References = references, Station = station });
        if (App.Store.Current.Log.Call.Length == 0) App.Store.Change(x => x with { Log = x.Log with { Call = station } });
        return true;
    }
}

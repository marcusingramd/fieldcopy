using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Controls;

/// <summary>Who was heard, and who said what, following the latest unless it was scrolled back.</summary>
public sealed partial class TalkView : UserControl
{
    private bool follow = true;

    public TalkView()
    {
        InitializeComponent();
        Scroll.ViewChanged += (_, e) =>
        {
            if (!e.IsIntermediate) follow = Scroll.VerticalOffset >= Scroll.ScrollableHeight - 40;
        };
    }

    public event Action<Station>? Logged;

    /// <summary>Makes as many as there are.</summary>
    private static void Fit<T>(UIElementCollection all, int count, Func<T> make) where T : UIElement
    {
        while (all.Count > count) all.RemoveAt(all.Count - 1);
        while (all.Count < count) all.Add(make());
    }

    public void Show(Conversation talk, Settings settings)
    {
        Plain.IsChecked = settings.Plain;
        var heard = talk.Stations.Where(x => talk.Messages.Any(m => m.Station == x.Id)).ToList();
        Row.Visibility = heard.Count == 0 ? Visibility.Collapsed : Visibility.Visible;
        Fit(Stations.Children, heard.Count, () =>
        {
            var view = new StationView();
            view.Logged += x => Logged?.Invoke(x);
            return view;
        });
        for (var i = 0; i < heard.Count; i++) ((StationView)Stations.Children[i]).Show(heard[i], settings.Log.Call);
        Fit(Turns.Children, talk.Messages.Count, () => new TurnView());
        for (var i = 0; i < talk.Messages.Count; i++)
        {
            var turn = talk.Messages[i];
            var words = settings.Plain && i < talk.Plain.Count ? talk.Plain[i] : turn.Words;
            ((TurnView)Turns.Children[i]).Show(turn, talk.Stations[turn.Station], words, settings.Plain);
        }
    }

    private void OnSize(object sender, SizeChangedEventArgs e)
    {
        if (follow) Scroll.ChangeView(null, double.MaxValue, null, true);
    }

    private void OnPlain(object sender, RoutedEventArgs e) => App.Store.Change(x => x with { Plain = Plain.IsChecked == true });
}

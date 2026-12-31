using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Documents;

namespace Fieldcopy.Controls;

/// <summary>The decoded text, following the latest unless it was scrolled back.</summary>
public sealed partial class CopyView : UserControl
{
    /// <summary>The end of a long text is shown. Copy has all of it.</summary>
    private const int Most = 8000, Kept = 5000;

    private readonly Run pending = new();
    private Copy shown = Copy.Empty;
    private int length;
    private bool follow = true;

    public CopyView()
    {
        InitializeComponent();
        Line.Inlines.Add(pending);
        Scroll.ViewChanged += (_, e) =>
        {
            if (!e.IsIntermediate) follow = Scroll.VerticalOffset >= Scroll.ScrollableHeight - 40;
        };
    }

    public void Show(Copy copy, Copy next)
    {
        if (!ReferenceEquals(copy, shown))
        {
            // What is there stays as it is, so that a selection does too.
            if (shown.Text.Length > 0 && length <= Most && copy.Text.StartsWith(shown.Text, StringComparison.Ordinal)) Add(copy.From(shown.Text.Length));
            else
            {
                Line.Inlines.Clear();
                Line.Inlines.Add(pending);
                length = 0;
                Add(copy.Latest(Kept));
            }
            shown = copy;
        }
        if (pending.Text != next.Text) pending.Text = next.Text;
    }

    private void Add(Copy more)
    {
        length += more.Text.Length;
        foreach (var run in Marks.Runs(more, ActualTheme)) Line.Inlines.Insert(Line.Inlines.Count - 1, run);
    }

    private void OnSize(object sender, SizeChangedEventArgs e)
    {
        if (follow) Scroll.ChangeView(null, double.MaxValue, null, true);
    }

    private void OnTheme(FrameworkElement sender, object e)
    {
        var all = shown;
        shown = Copy.Empty;
        Show(all with { }, new Copy(pending.Text, ""));
    }
}

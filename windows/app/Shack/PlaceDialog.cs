using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Shack;

/// <summary>Takes a town, coordinates, a locator or a callsign, and lists the towns that fit.</summary>
internal static class PlaceDialog
{
    private const string Help = "Enter a town, a callsign, a locator such as FM18, or coordinates such as 51.5, -0.12.";

    /// <summary>A town in the list.</summary>
    private sealed record Row(Found Found)
    {
        public override string ToString() => $"{Found.Name}, {Found.Where}";
    }

    /// <summary>Returns what was typed and the place, or null. With `locate`, it can also be where the computer is.</summary>
    public static async Task<(string Typed, Found Found)?> Ask(
        FrameworkElement over, string title, string yes, string start = "", UIElement? more = null, Func<Task<Core.Point?>>? locate = null)
    {
        (string, Found)? chosen = null;
        var error = Practice.Ui.Text("", "Caption", Practice.Ink.Wrong);
        error.Visibility = Visibility.Collapsed;
        void Say(string text) => (error.Text, error.Visibility) = (text, text.Length > 0 ? Visibility.Visible : Visibility.Collapsed);
        var box = new AutoSuggestBox { Header = "Town, coordinates, locator or callsign", Text = start };
        Row? town = null;
        box.TextChanged += async (_, e) =>
        {
            if (e.Reason != AutoSuggestionBoxTextChangeReason.UserInput) return;
            Say("");
            town = null;
            var text = box.Text;
            // Towns have no digits in their names, and the rest does.
            var found = text.Any(char.IsDigit) ? [] : await Task.Run(() => Cities.Find(text));
            if (box.Text == text) box.ItemsSource = found.Select(x => new Row(x)).ToList();
        };
        box.SuggestionChosen += (_, e) => town = e.SelectedItem as Row;
        var content = Practice.Ui.Stack(12, box, error);
        content.Width = 400;
        var dialog = Dialogs.Make(over, title, content);
        async Task<bool> Read()
        {
            var found = town?.Found ?? await Places.Read(box.Text);
            if (found != null) chosen = (found.City ? found.Name : box.Text, found);
            Say(found == null ? Help : "");
            return found != null;
        }
        box.QuerySubmitted += async (_, _) =>
        {
            if (await Read()) dialog.Hide();
        };
        if (locate != null)
        {
            Button button = null!;
            button = Practice.Ui.Button("Use my location", async () =>
            {
                button.IsEnabled = false;
                var at = await locate();
                button.IsEnabled = true;
                if (at is { } here)
                {
                    chosen = ("", new(Geo.ToLocator(here), here) { City = true });
                    dialog.Hide();
                }
                else Say("Your location couldn't be found. Enter it instead.");
            });
            content.Children.Add(button);
        }
        if (more != null) content.Children.Add(more);
        (dialog.PrimaryButtonText, dialog.CloseButtonText, dialog.DefaultButton) = (yes, "Cancel", ContentDialogButton.Primary);
        dialog.PrimaryButtonClick += async (_, e) =>
        {
            var wait = e.GetDeferral();
            e.Cancel = !await Read();
            wait.Complete();
        };
        await dialog.Open();
        return chosen;
    }
}

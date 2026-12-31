using Fieldcopy.Controls;
using Fieldcopy.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace Fieldcopy.Pages;

/// <summary>The form for a contact, over the page.</summary>
internal static class ContactDialog
{
    /// <summary>Returns the contact if it was deleted.</summary>
    public static async Task<Contact?> Show(FrameworkElement over, Draft draft)
    {
        var form = new ContactForm { Width = 440, Margin = new Thickness(0, 0, 16, 0) };
        form.Fill(draft with { });
        form.More = true;
        var dialog = Dialogs.Make(over, draft.Existing == null ? "New contact" : "Edit contact", new ScrollViewer { Content = form });
        dialog.PrimaryButtonText = draft.Existing == null ? "Log contact" : "Save";
        dialog.CloseButtonText = "Cancel";
        dialog.DefaultButton = ContentDialogButton.Primary;
        if (draft.Existing != null) dialog.SecondaryButtonText = "Delete";
        dialog.PrimaryButtonClick += (_, e) => e.Cancel = form.Save() == null;
        if (await dialog.ShowAsync() != ContentDialogResult.Secondary) return null;
        App.Log.Delete(draft.Existing!);
        return draft.Existing;
    }
}

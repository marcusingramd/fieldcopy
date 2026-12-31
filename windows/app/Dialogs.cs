using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.Windows.Storage.Pickers;
using Windows.ApplicationModel.DataTransfer;

namespace Fieldcopy;

/// <summary>What is asked of the user, and of Windows.</summary>
internal static class Dialogs
{
    public static ContentDialog Make(FrameworkElement over, string title, object content) => new()
    {
        XamlRoot = over.XamlRoot,
        RequestedTheme = over.ActualTheme,
        Title = title,
        Content = content,
    };

    public static async Task<bool> Ask(FrameworkElement over, string title, string text, string yes, string no = "Cancel")
    {
        var dialog = Make(over, title, new TextBlock { Text = text, TextWrapping = TextWrapping.Wrap });
        (dialog.PrimaryButtonText, dialog.CloseButtonText) = (yes, no);
        return await dialog.ShowAsync() == ContentDialogResult.Primary;
    }

    /// <summary>Returns the path of an ADIF file, or null.</summary>
    public static async Task<string?> Open()
    {
        var picker = new FileOpenPicker(App.Window.AppWindow.Id) { SuggestedStartLocation = PickerLocationId.DocumentsLibrary };
        foreach (var kind in new[] { ".adi", ".adif" }) picker.FileTypeFilter.Add(kind);
        return (await picker.PickSingleFileAsync())?.Path;
    }

    /// <summary>Returns whether it was saved, or null if the user chose not to.</summary>
    public static async Task<bool?> Save(string name, string text)
    {
        var picker = new FileSavePicker(App.Window.AppWindow.Id)
        {
            SuggestedStartLocation = PickerLocationId.DocumentsLibrary,
            SuggestedFileName = Path.GetFileNameWithoutExtension(name),
            DefaultFileExtension = ".adi",
        };
        picker.FileTypeChoices.Add("ADIF", [".adi"]);
        if (await picker.PickSaveFileAsync() is not { } file) return null;
        try
        {
            await File.WriteAllTextAsync(file.Path, text);
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    public static void Copy(string text)
    {
        var package = new DataPackage();
        package.SetText(text);
        Clipboard.SetContent(package);
    }
}

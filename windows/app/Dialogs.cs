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

    private static bool open;

    /// <summary>Windows closes the app if it shows two at once, so the second one doesn't open.</summary>
    public static async Task<ContentDialogResult> Open(this ContentDialog dialog)
    {
        if (open) return ContentDialogResult.None;
        open = true;
        try
        {
            return await dialog.ShowAsync();
        }
        finally
        {
            open = false;
        }
    }

    public static async Task<bool> Ask(FrameworkElement over, string title, string text, string yes, string no = "Cancel")
    {
        var dialog = Make(over, title, new TextBlock { Text = text, TextWrapping = TextWrapping.Wrap });
        (dialog.PrimaryButtonText, dialog.CloseButtonText) = (yes, no);
        return await dialog.Open() == ContentDialogResult.Primary;
    }

    /// <summary>Returns the path of a file, or null.</summary>
    public static async Task<string?> Open(params string[] kinds)
    {
        var picker = new FileOpenPicker(App.Window.AppWindow.Id) { SuggestedStartLocation = PickerLocationId.DocumentsLibrary };
        foreach (var kind in kinds) picker.FileTypeFilter.Add(kind);
        return (await picker.PickSingleFileAsync())?.Path;
    }

    /// <summary>Returns whether it was saved, or null if the user chose not to.</summary>
    public static Task<bool?> Save(string name, string text, string kind) => Save(name, kind, path =>
    {
        try
        {
            File.WriteAllText(path, text);
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    });

    /// <summary>`write` gets the path, and returns whether it worked.</summary>
    public static async Task<bool?> Save(string name, string kind, Func<string, bool> write)
    {
        var picker = new FileSavePicker(App.Window.AppWindow.Id)
        {
            SuggestedStartLocation = PickerLocationId.DocumentsLibrary,
            SuggestedFileName = Path.GetFileNameWithoutExtension(name),
            DefaultFileExtension = Path.GetExtension(name),
        };
        picker.FileTypeChoices.Add(kind, [Path.GetExtension(name)]);
        return await picker.PickSaveFileAsync() is { } file ? await Task.Run(() => write(file.Path)) : null;
    }

    public static void Copy(string text)
    {
        var package = new DataPackage();
        package.SetText(text);
        Clipboard.SetContent(package);
    }
}

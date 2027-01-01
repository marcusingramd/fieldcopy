using Fieldcopy.Core;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Documents;
using Microsoft.UI.Xaml.Media;

namespace Fieldcopy.Controls;

/// <summary>What a language model makes of the decoded text.</summary>
internal static class AnswerDialog
{
    public static async Task Show(FrameworkElement over, Model model, string decoded, bool correcting)
    {
        var text = correcting ? Writing.Latest(decoded) : decoded;
        var all = "";
        var line = new Paragraph();
        var block = new RichTextBlock { Blocks = { line }, MinHeight = 96, FontSize = correcting ? 18 : 15, LineHeight = correcting ? 28 : 22 };
        AutomationProperties.SetName(block, "Answer");
        if (correcting) block.FontFamily = (FontFamily)Application.Current.Resources["CopyFont"];
        var busy = new ProgressBar { IsIndeterminate = true };
        var problem = new InfoBar { IsClosable = false, Severity = InfoBarSeverity.Error, Message = $"{model.Name} couldn't answer. Try again." };
        var hint = new TextBlock
        {
            Style = (Style)Application.Current.Resources["Small"],
            TextWrapping = TextWrapping.Wrap,
            Text = correcting
                ? $"Written by {model.Name}. Marked words differ from the decoded text."
                : $"Written by {model.Name}. Check it against the conversation. Marked words are not in it.",
        };
        var content = new StackPanel { Width = 480, Spacing = 12, Children = { busy, problem, new ScrollViewer { Content = block, MaxHeight = 320 }, hint } };
        var dialog = Dialogs.Make(over, correcting ? "Corrected" : "Summary", content);
        (dialog.PrimaryButtonText, dialog.CloseButtonText, dialog.IsPrimaryButtonEnabled) = ("Copy", "Close", false);
        dialog.PrimaryButtonClick += (_, _) => Dialogs.Copy(all);

        void Write()
        {
            line.Inlines.Clear();
            foreach (var x in correcting ? Writing.Changes(text, all) : Writing.Unheard(text, all))
            {
                var run = new Run { Text = x.Text };
                if (x.Changed)
                {
                    run.Foreground = (Brush)Application.Current.Resources["AccentTextFillColorPrimaryBrush"];
                    run.FontWeight = FontWeights.SemiBold;
                }
                line.Inlines.Add(run);
            }
        }

        using var stop = new CancellationTokenSource();
        async Task Answer()
        {
            try
            {
                foreach (var piece in correcting ? Writing.Pieces(text) : [text])
                {
                    var before = all.Length == 0 ? "" : $"{all} ";
                    await foreach (var answer in App.Assistant.Ask(model, correcting ? Writing.Correcting(piece) : Writing.Summarizing(piece), correcting ? 400 : 250, stop.Token))
                    {
                        all = before + answer.Replace("**", "");
                        Write();
                    }
                    if (correcting) all = before + Writing.Corrected(piece, all[before.Length..]);
                    Write();
                }
                dialog.IsPrimaryButtonEnabled = all.Length > 0;
            }
            catch (OperationCanceledException)
            {
                // It was closed.
            }
            // The library has errors of its own, and this must not close the app.
            catch (Exception)
            {
                problem.IsOpen = true;
            }
            busy.Visibility = Visibility.Collapsed;
        }
        var answering = Answer();
        await dialog.Open();
        await stop.CancelAsync();
        await answering;
    }
}

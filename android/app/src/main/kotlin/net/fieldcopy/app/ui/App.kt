package net.fieldcopy.app.ui

import androidx.annotation.DrawableRes
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffold
import androidx.compose.runtime.Composable
import net.fieldcopy.app.R

enum class Page(val label: String, @param:DrawableRes val icon: Int, @param:DrawableRes val selected: Int) {
    Decoder("Decoder", R.drawable.ic_headphones, R.drawable.ic_headphones_fill),
    Logbook("Logbook", R.drawable.ic_menu_book, R.drawable.ic_menu_book_fill),
    History("History", R.drawable.ic_history, R.drawable.ic_history_fill),
    Settings("Settings", R.drawable.ic_settings, R.drawable.ic_settings_fill),
}

@Composable
fun Frame(page: Page, onPage: (Page) -> Unit, content: @Composable () -> Unit) = NavigationSuiteScaffold(
    navigationSuiteItems = {
        for (x in Page.entries) {
            item(
                selected = x == page,
                onClick = { onPage(x) },
                icon = { Symbol(if (x == page) x.selected else x.icon) },
                label = { Text(x.label) },
            )
        }
    },
    content = content,
)

/** Asked once, before the first text is decoded. */
@Composable
fun AskHistory(onAnswer: (Boolean) -> Unit) = AlertDialog(
    onDismissRequest = { onAnswer(false) },
    title = { Text("Keep decoded text?") },
    text = { Text("Fieldcopy can keep what you decode on this phone. You can change this in Settings.") },
    confirmButton = { TextButton({ onAnswer(true) }) { Text("Keep") } },
    dismissButton = { TextButton({ onAnswer(false) }) { Text("Don't keep") } },
)

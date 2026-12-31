package net.fieldcopy.app.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffold
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import net.fieldcopy.app.R

enum class Page(val label: String, @param:DrawableRes val icon: Int, @param:DrawableRes val selected: Int) {
    Decoder("Decoder", R.drawable.ic_headphones, R.drawable.ic_headphones_fill),
    Logbook("Logbook", R.drawable.ic_menu_book, R.drawable.ic_menu_book_fill),
    History("History", R.drawable.ic_history, R.drawable.ic_history_fill),
    Settings("Settings", R.drawable.ic_settings, R.drawable.ic_settings_fill),
}

/** While the decoder listens, the other pages have a button to go back to it. */
@Composable
fun Frame(
    page: Page,
    onPage: (Page) -> Unit,
    listening: Boolean = false,
    update: Boolean = false,
    content: @Composable () -> Unit,
) = NavigationSuiteScaffold(
    navigationSuiteItems = {
        for (x in Page.entries) {
            item(
                selected = x == page,
                onClick = { onPage(x) },
                icon = { Symbol(if (x == page) x.selected else x.icon) },
                label = { Text(x.label) },
                badge = if (update && x == Page.Settings) ({ Badge() }) else null,
            )
        }
    },
) {
    Box(Modifier.fillMaxSize()) {
        content()
        if (listening && page != Page.Decoder) ExtendedFloatingActionButton(
            { Text("Decoder") },
            // Screen readers only read the icon of this button.
            { Symbol(R.drawable.ic_headphones, "Back to the decoder, which is listening") },
            { onPage(Page.Decoder) },
            // The other corner has the button for a new contact.
            Modifier.align(Alignment.BottomStart).padding(16.dp),
        )
    }
}

/** Asked once, before the first text is decoded. */
@Composable
fun AskHistory(onAnswer: (Boolean) -> Unit) = AlertDialog(
    onDismissRequest = { onAnswer(false) },
    title = { Text("Keep decoded text?") },
    text = { Text("Fieldcopy can keep what you decode on this phone. You can change this in Settings.") },
    confirmButton = { TextButton({ onAnswer(true) }) { Text("Keep") } },
    dismissButton = { TextButton({ onAnswer(false) }) { Text("Don't keep") } },
)

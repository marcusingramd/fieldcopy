package net.fieldcopy.app.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.adaptive.navigationsuite.NavigationSuiteScaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import net.fieldcopy.app.R

/** Those with a filled icon are in the navigation bar. The others open from the top of a page. */
enum class Page(val label: String, @param:DrawableRes val icon: Int, @param:DrawableRes val selected: Int? = null) {
    Decoder("Decoder", R.drawable.ic_headphones, R.drawable.ic_headphones_fill),
    Logbook("Logbook", R.drawable.ic_menu_book, R.drawable.ic_menu_book_fill),
    Shack("Shack", R.drawable.ic_public, R.drawable.ic_public_fill),
    Keyer("Keyer", R.drawable.ic_keyboard, R.drawable.ic_keyboard_fill),
    Practice("Practice", R.drawable.ic_school, R.drawable.ic_school_fill),
    History("History", R.drawable.ic_history),
    Settings("Settings", R.drawable.ic_settings),
}

private class Navigation(val main: Page, val update: Boolean, val open: (Page) -> Unit)

private val LocalNavigation = staticCompositionLocalOf { Navigation(Page.Decoder, false) {} }

/** Opens a page that is not in the navigation bar. */
@Composable
fun PageButton(page: Page) {
    val navigation = LocalNavigation.current
    val update = navigation.update && page == Page.Settings
    IconButton({ navigation.open(page) }) {
        BadgedBox({ if (update) Badge() }) { Symbol(page.icon, if (update) "Settings, update available" else page.label) }
    }
}

/** One line of text, smaller where there is little room. */
@Composable
fun Line(text: String, style: TextStyle) = Text(
    text,
    autoSize = TextAutoSize.StepBased(minFontSize = 8.sp, maxFontSize = style.fontSize),
    maxLines = 1,
    softWrap = false,
    style = style,
)

/** The name of a page. */
@Composable
fun Title(text: String) = Line(text, MaterialTheme.typography.titleLarge)

/** A name in the navigation bar, which gets no larger than there is room for. */
@Composable
private fun Label(text: String) {
    val style = LocalTextStyle.current
    val most = 1.4f / LocalDensity.current.fontScale
    Text(text, fontSize = style.fontSize * minOf(1f, most), maxLines = 1, softWrap = false)
}

/** Goes back to the page that this one was opened from. */
@Composable
fun BackButton() {
    val navigation = LocalNavigation.current
    IconButton({ navigation.open(navigation.main) }) { Symbol(R.drawable.ic_arrow_back, "Back") }
}

/**
 * While the decoder listens, the other pages have a button to go back to it. [main] is the page of the navigation bar
 * that [page] was opened from.
 */
@Composable
fun Frame(
    page: Page,
    onPage: (Page) -> Unit,
    listening: Boolean = false,
    update: Boolean = false,
    main: Page = page,
    content: @Composable () -> Unit,
) = NavigationSuiteScaffold(
    navigationSuiteItems = {
        for (x in Page.entries.filter { it.selected != null }) {
            item(
                selected = x == main,
                onClick = { onPage(x) },
                icon = { Symbol((if (x == main) x.selected else x.icon) ?: x.icon) },
                label = { Label(x.label) },
            )
        }
    },
) {
    Box(Modifier.fillMaxSize()) {
        CompositionLocalProvider(LocalNavigation provides Navigation(main, update, onPage), content = content)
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

/** For what can't be undone. */
@Composable
fun AskFirst(title: String, text: String, action: String, onClose: () -> Unit, onConfirm: () -> Unit) = AlertDialog(
    onDismissRequest = onClose,
    title = { Text(title) },
    text = { Text(text) },
    confirmButton = {
        TextButton({
            onClose()
            onConfirm()
        }) { Text(action) }
    },
    dismissButton = { TextButton(onClose) { Text("Cancel") } },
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

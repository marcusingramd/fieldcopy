package net.fieldcopy.app.ui.shack

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import kotlinx.coroutines.launch
import net.fieldcopy.app.log.Countries
import net.fieldcopy.app.shack.Cities
import net.fieldcopy.app.shack.Found
import net.fieldcopy.app.shack.readPlace
import net.fieldcopy.app.shack.toLocator
import net.fieldcopy.app.ui.theme.mono

internal const val HELP = "Enter a town, a callsign, a locator such as FM18, or coordinates such as 51.5, -0.12."

/**
 * Takes a town, coordinates, a locator or a callsign, and lists the towns that fit. [buttons] gets what reads the text
 * that was typed.
 */
@Composable
internal fun PlaceField(
    countries: Countries,
    start: String = "",
    error: String? = null,
    buttons: @Composable (submit: () -> Unit) -> Unit,
    onChoose: (typed: String, Found) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var text by rememberSaveable { mutableStateOf(start) }
    var missing by remember { mutableStateOf(false) }
    var towns by remember { mutableStateOf(emptyList<Found>()) }
    LaunchedEffect(text) {
        // Towns have no digits in their names, and the rest does.
        towns = if (text == start || text.any(Char::isDigit)) emptyList() else Cities.find(context, text)
    }
    val submit: () -> Unit = {
        scope.launch {
            val found = readPlace(context, countries, text)
            missing = found == null
            if (found != null) onChoose(text, found)
        }
    }
    OutlinedTextField(
        text,
        {
            text = it
            missing = false
        },
        Modifier.fillMaxWidth(),
        label = { Text("Town, coordinates, locator or callsign") },
        isError = missing || error != null,
        supportingText = (if (missing) HELP else error)?.let { { Text(it) } },
        keyboardOptions = KeyboardOptions(KeyboardCapitalization.Words, false, imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions { submit() },
        singleLine = true,
    )
    if (towns.isNotEmpty()) Column {
        for (town in towns) ListItem(
            { Text(town.name) },
            Modifier.clickable { onChoose(town.name, town) },
            supportingContent = { Text(town.where.orEmpty()) },
            trailingContent = { Text(toLocator(town.at), fontFamily = mono) },
            colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        )
    }
    buttons(submit)
}

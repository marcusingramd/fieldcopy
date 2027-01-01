package net.fieldcopy.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.text.NumberFormat
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import net.fieldcopy.app.R
import net.fieldcopy.app.data.LogSettings
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.log.Activation
import net.fieldcopy.app.log.Contact
import net.fieldcopy.app.log.Logbook
import net.fieldcopy.app.log.Programme
import net.fieldcopy.app.log.activationToAdif
import net.fieldcopy.app.log.clockOf
import net.fieldcopy.app.log.counted
import net.fieldcopy.app.log.dayOf
import net.fieldcopy.app.log.fileName
import net.fieldcopy.app.log.isCallsign
import net.fieldcopy.app.log.newId
import net.fieldcopy.app.log.readReferences
import net.fieldcopy.app.log.showFrequency
import net.fieldcopy.app.log.toAdif
import net.fieldcopy.app.ui.theme.mono

interface LogActions {
    fun change(patch: (Settings) -> Settings)
    fun save(contact: Contact)
    fun delete(contact: Contact)
    fun save(activation: Activation)
    fun delete(activation: Activation)
    /** Asks for an ADIF file. */
    fun importLog()
    /** Asks where to save a file. */
    fun export(name: String, text: String)
    fun countryOf(call: String): String?
}

internal fun contactsIn(n: Int) = "${NumberFormat.getInstance().format(n)} ${if (n == 1) "contact" else "contacts"}"

/** What is open over the page. */
private sealed interface Sheet {
    data class Edit(val draft: Draft) : Sheet
    data class Place(val activation: Activation?) : Sheet
    data object OwnCall : Sheet
}

/** `message` is what the last import did. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LogbookScreen(log: Logbook, settings: LogSettings, message: String?, onMessageShown: () -> Unit, actions: LogActions) {
    var sheet by remember { mutableStateOf<Sheet?>(null) }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val active = log.activations.firstOrNull { it.to == null }
    LaunchedEffect(message) {
        if (message == null) return@LaunchedEffect
        snackbar.showSnackbar(message)
        onMessageShown()
    }
    val say = { text: String -> scope.launch { snackbar.currentSnackbarData?.dismiss(); snackbar.showSnackbar(text) }; Unit }
    val delete = { c: Contact ->
        actions.delete(c)
        scope.launch {
            if (snackbar.showSnackbar("${c.call} deleted", "Undo") == SnackbarResult.ActionPerformed) actions.save(c)
        }
        Unit
    }
    val saveNew = { c: Contact, kept: LogSettings ->
        actions.save(c)
        actions.change { it.copy(log = it.log.copy(frequency = kept.frequency, mode = kept.mode)) }
        say("${c.call} logged")
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 840.dp
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Title("Logbook") },
                    actions = {
                        TextButton({ sheet = Sheet.OwnCall }) {
                            if (settings.call.isEmpty()) Text("Your callsign") else Text(settings.call, fontFamily = mono)
                        }
                        PageButton(Page.Settings)
                        LogMenu(log, actions)
                    },
                )
            },
            floatingActionButton = {
                if (!wide && log.ready) ExtendedFloatingActionButton(
                    { Text("New contact") },
                    // Screen readers only read the icon of this button.
                    { Symbol(R.drawable.ic_add, "New contact") },
                    { sheet = Sheet.Edit(Draft()) },
                )
            },
            snackbarHost = { SnackbarHost(snackbar) },
            // The frame around the page keeps clear of the edges.
            contentWindowInsets = WindowInsets(0),
        ) { inside ->
            if (!log.ready) return@Scaffold
            val open = { c: Contact -> sheet = Sheet.Edit(Draft(c)) }
            val start = { sheet = Sheet.Place(null) }
            val edit = { a: Activation -> sheet = Sheet.Place(a) }
            Column(Modifier.fillMaxSize().padding(inside)) {
                if (log.failed) {
                    Notice("The log couldn't be saved on this phone. Export it now so that nothing is lost.", true, Modifier.padding(16.dp, 0.dp, 16.dp, 8.dp))
                }
                if (wide) Row(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(24.dp)) {
                    Column(
                        Modifier.weight(5f).verticalScroll(rememberScrollState()).padding(bottom = 16.dp),
                        Arrangement.spacedBy(16.dp),
                    ) {
                        if (active != null) Active(active, log.contacts, actions) { edit(active) }
                        Card {
                            Heading("New contact")
                            var next by remember { mutableIntStateOf(0) }
                            key(active?.id, next) {
                                ContactForm(Draft(), log, settings, active, actions::countryOf, { c, kept ->
                                    saveNew(c, kept)
                                    next++
                                })
                            }
                        }
                        Activations(log, active, start, actions)
                    }
                    Column(Modifier.weight(7f)) { Contacts(log, open) }
                } else {
                    var tab by rememberSaveable { mutableIntStateOf(0) }
                    PrimaryTabRow(tab) {
                        listOf("Contacts", "Parks and summits").forEachIndexed { i, name ->
                            Tab(tab == i, { tab = i }, text = { Text(name) }, unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    if (tab == 0) Contacts(log, open, Modifier.padding(horizontal = 16.dp)) {
                        if (active != null) item(key = "active") {
                            Box(Modifier.padding(top = 16.dp)) { Active(active, log.contacts, actions) { edit(active) } }
                        }
                    } else Column(
                        Modifier.verticalScroll(rememberScrollState()).padding(16.dp, 16.dp, 16.dp, 96.dp),
                        Arrangement.spacedBy(16.dp),
                    ) {
                        if (active != null) Active(active, log.contacts, actions) { edit(active) }
                        Activations(log, active, start, actions)
                    }
                }
            }
        }
    }

    val shown = sheet ?: return
    val close = { sheet = null }
    ModalBottomSheet(close, sheetState = rememberModalBottomSheetState(true)) {
        when (shown) {
            is Sheet.Edit -> ContactSheet(shown.draft, log, settings, actions, delete, close) { c, kept ->
                saveNew(c, kept)
                // During an activation, the next contact follows soon.
                if (active == null) close()
            }
            is Sheet.Place -> ActivationForm(shown.activation, settings.call) { a ->
                actions.save(a)
                if (settings.call.isEmpty()) actions.change { it.copy(log = it.log.copy(call = a.station)) }
                close()
            }
            Sheet.OwnCall -> OwnCall(settings.call) { call ->
                actions.change { it.copy(log = it.log.copy(call = call)) }
                close()
            }
        }
    }
}

/** The form for a contact with a title, for a sheet. */
@Composable
internal fun ContactSheet(
    draft: Draft,
    log: Logbook,
    settings: LogSettings,
    actions: LogActions,
    onDelete: (Contact) -> Unit,
    onDone: () -> Unit,
    onNew: (Contact, LogSettings) -> Unit,
) = SheetBody(if (draft.id == null) "New contact" else "Edit contact") {
    val existing = log.contacts.firstOrNull { it.id == draft.id }
    val active = log.activations.firstOrNull { if (draft.id == null) it.to == null else it.id == draft.activation }
    // Starts anew after each contact.
    key(draft, if (draft.id == null) log.contacts.size else 0) {
        ContactForm(
            draft, log, settings, active, actions::countryOf,
            onSave = { c, kept ->
                if (existing == null) onNew(c, kept)
                else {
                    actions.save(c)
                    onDone()
                }
            },
            onDelete = existing?.let {
                {
                    onDelete(it)
                    onDone()
                }
            },
        )
    }
}

@Composable
internal fun SheetBody(title: String, content: @Composable ColumnScope.() -> Unit) = Column(
    Modifier.verticalScroll(rememberScrollState()).padding(24.dp, 0.dp, 24.dp, 24.dp),
    Arrangement.spacedBy(16.dp),
) {
    Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall)
    content()
}

@Composable
private fun LogMenu(log: Logbook, actions: LogActions) = Box {
    var open by remember { mutableStateOf(false) }
    IconButton({ open = true }) { Symbol(R.drawable.ic_more_vert, "More") }
    DropdownMenu(open, { open = false }) {
        DropdownMenuItem({ Text("Import ADIF") }, {
            open = false
            actions.importLog()
        }, leadingIcon = { Symbol(R.drawable.ic_upload) })
        DropdownMenuItem({ Text("Export ADIF") }, {
            open = false
            val name = "fieldcopy-${dayOf(System.currentTimeMillis())}.adi"
            actions.export(name, toAdif(log.contacts, log.activations))
        }, leadingIcon = { Symbol(R.drawable.ic_download) }, enabled = log.contacts.isNotEmpty())
    }
}

@Composable
internal fun Card(content: @Composable ColumnScope.() -> Unit) =
    Surface(Modifier.fillMaxWidth(), MaterialTheme.shapes.large, MaterialTheme.colorScheme.surfaceContainer) {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp), content = content)
    }

@Composable
internal fun Heading(text: String) =
    Text(text, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)

/** The activation that goes on now. */
@Composable
private fun Active(activation: Activation, contacts: List<Contact>, actions: LogActions, onEdit: () -> Unit) {
    // The day in UTC, which is when the count starts again.
    var day by remember { mutableStateOf(dayOf(System.currentTimeMillis())) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(5000)
            day = dayOf(System.currentTimeMillis())
        }
    }
    val programme = activation.programme
    val count = counted(activation, contacts, day)
    val total = contacts.count { it.activation == activation.id }
    val left = programme.needed - count
    Surface(Modifier.fillMaxWidth(), MaterialTheme.shapes.large, MaterialTheme.colorScheme.secondaryContainer) {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) {
            Column {
                Text("${programme.label} ${activation.references.joinToString(", ")}", style = MaterialTheme.typography.titleLarge)
                Text("${activation.station}, since ${clockOf(activation.from)} UTC", style = MaterialTheme.typography.bodyMedium)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("$count", Modifier.alignByBaseline(), style = MaterialTheme.typography.displaySmall)
                val rest = if (left > 0) "$left to go" else "${programme.place} activated"
                Text("of ${programme.needed} needed. $rest", Modifier.alignByBaseline(), style = MaterialTheme.typography.titleMedium)
            }
            LinearProgressIndicator({ (count.toFloat() / programme.needed).coerceAtMost(1f) }, Modifier.fillMaxWidth(), trackColor = MaterialTheme.colorScheme.surface, drawStopIndicator = {})
            if (total != count) {
                val each = if (programme == Programme.Pota) ", once for each band and mode" else ""
                Text(
                    "${contactsIn(total)} in all. Only different stations count$each, and the count starts again at 00:00 UTC.",
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button({ actions.save(activation.copy(to = System.currentTimeMillis())) }) { Text("Finish") }
                OutlinedButton(onEdit) { Text("Edit") }
            }
        }
    }
}

/** Starting an activation, and those that are over. */
@Composable
private fun Activations(log: Logbook, active: Activation?, onStart: () -> Unit, actions: LogActions) {
    if (active == null) {
        Card {
            Text(
                "Log from a park (POTA) or summit (SOTA), with a count of the contacts you need and a file ready to upload.",
                style = MaterialTheme.typography.bodyMedium,
            )
            FilledTonalButton(onStart) { Text("Start an activation") }
        }
    }
    val past = log.activations.filter { it.to != null }
    if (past.isEmpty()) return
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    var asking by remember { mutableStateOf<Activation?>(null) }
    Heading("Past activations")
    Surface(Modifier.fillMaxWidth(), MaterialTheme.shapes.large, MaterialTheme.colorScheme.surfaceContainer) {
        Column {
            past.forEachIndexed { i, a ->
                if (i > 0) HorizontalDivider()
                Row(
                    Modifier.fillMaxWidth().clickable { open = if (open == a.id) null else a.id }.padding(16.dp, 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(a.references.joinToString(", "), fontFamily = mono, style = MaterialTheme.typography.titleMedium)
                        Hint(showDay(a.from))
                    }
                    Text(contactsIn(log.contacts.count { it.activation == a.id }), style = MaterialTheme.typography.bodyMedium)
                }
                if (open == a.id) FlowRow(Modifier.padding(16.dp, 0.dp, 16.dp, 8.dp), Arrangement.spacedBy(8.dp)) {
                    // A file for each park, as they are uploaded one by one.
                    for (r in a.references) {
                        FilledTonalButton({ actions.export(fileName(a, r), activationToAdif(a, r, log.contacts)) }) {
                            Text(if (a.references.size > 1) "Export $r" else "Export")
                        }
                    }
                    if (active == null) OutlinedButton({ actions.save(a.copy(to = null)) }) { Text("Continue") }
                    TextButton({ asking = a }) { Text("Delete") }
                }
            }
        }
    }
    val asked = asking ?: return
    AlertDialog(
        { asking = null },
        title = { Text("Delete activation?") },
        text = { Text("Its contacts stay in the log, but are no longer linked to ${asked.references.joinToString(", ")}.") },
        confirmButton = {
            TextButton({
                asking = null
                actions.delete(asked)
            }) { Text("Delete") }
        },
        dismissButton = { TextButton({ asking = null }) { Text("Cancel") } },
    )
}

@Composable
private fun Contacts(log: Logbook, onOpen: (Contact) -> Unit, modifier: Modifier = Modifier, first: LazyListScope.() -> Unit = {}) {
    var search by rememberSaveable { mutableStateOf("") }
    val words = search.lowercase().split(' ').filter(String::isNotEmpty)
    val days = remember(log, words) {
        val places = log.activations.associate { it.id to it.references.joinToString(" ") }
        log.contacts.filter { c ->
            if (words.isEmpty()) return@filter true
            val all = listOf(
                c.call, c.name, c.place, c.reference, c.notes, c.mode, c.band, c.band.replace(" ", ""), dayOf(c.time),
                places[c.activation].orEmpty(),
            ).joinToString(" ").lowercase()
            words.all { it in all }
        }.groupBy { dayOf(it.time) }.toList()
    }
    LazyColumn(modifier, contentPadding = PaddingValues(bottom = 96.dp)) {
        first()
        if (log.contacts.isEmpty()) {
            item { Hint("No contacts yet.", Modifier.padding(vertical = 16.dp)) }
            return@LazyColumn
        }
        item(key = "search") {
            OutlinedTextField(
                search,
                { search = it },
                Modifier.fillMaxWidth().padding(vertical = 8.dp),
                label = { Text("Search") },
                leadingIcon = { Symbol(R.drawable.ic_search) },
                trailingIcon = {
                    if (search.isNotEmpty()) IconButton({ search = "" }) { Symbol(R.drawable.ic_close, "Clear") }
                },
                supportingText = {
                    val found = days.sumOf { it.second.size }
                    Text(if (words.isEmpty()) contactsIn(found) else "$found of ${contactsIn(log.contacts.size)}")
                },
                singleLine = true,
            )
        }
        for ((day, contacts) in days) {
            item(key = day) {
                Row(Modifier.fillMaxWidth().padding(4.dp, 16.dp, 4.dp, 4.dp), Arrangement.SpaceBetween) {
                    val color = MaterialTheme.colorScheme.onSurfaceVariant
                    Text(showDay(contacts[0].time), Modifier.semantics { heading() }, color, style = MaterialTheme.typography.titleSmall)
                    Text("${contacts.size}", color = color, style = MaterialTheme.typography.titleSmall)
                }
            }
            items(contacts, Contact::id) { ContactRow(it) { onOpen(it) } }
        }
    }
}

@Composable
private fun ContactRow(c: Contact, onClick: () -> Unit) = Column(Modifier.clickable(onClick = onClick)) {
    Row(Modifier.fillMaxWidth().padding(4.dp, 10.dp), Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            Text(c.call, fontFamily = mono, style = MaterialTheme.typography.titleMedium)
            val about = listOf(c.name, c.place, c.reference, c.notes).filter(String::isNotEmpty).joinToString(", ")
            if (about.isNotEmpty()) Text(
                about,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.bodyMedium,
            )
        }
        Column(horizontalAlignment = Alignment.End) {
            val on = c.khz?.let(::showFrequency) ?: c.band
            Text(listOf(clockOf(c.time), on, c.mode).filter(String::isNotEmpty).joinToString("  "), style = MaterialTheme.typography.bodyMedium)
            Hint("${c.sent.ifEmpty { "–" }} / ${c.received.ifEmpty { "–" }}")
        }
    }
    HorizontalDivider()
}

@Composable
internal fun OwnCall(call: String, onSave: (String) -> Unit) = SheetBody("Your callsign") {
    var text by rememberSaveable { mutableStateOf(call) }
    var checked by remember { mutableStateOf(false) }
    val clean = text.trim()
    val bad = !isCallsign(clean)
    Field("Callsign", text, Modifier.fillMaxWidth(), Kind.Capitals, if (checked && bad) "Enter a callsign" else null) { text = it }
    Button({
        checked = true
        if (!bad) onSave(clean)
    }) { Text("Save") }
}

/** Starts an activation, or corrects one. */
@Composable
internal fun ActivationForm(activation: Activation?, call: String, onSave: (Activation) -> Unit) =
    SheetBody(if (activation == null) "Start an activation" else "Edit activation") {
        var programme by rememberSaveable { mutableStateOf(activation?.programme ?: Programme.Pota) }
        var text by rememberSaveable { mutableStateOf(activation?.references.orEmpty().joinToString(", ")) }
        var station by rememberSaveable { mutableStateOf(activation?.station ?: call) }
        var checked by remember { mutableStateOf(false) }
        val references = readReferences(programme, text)
        val own = station.trim()
        Choice("Programme", Programme.entries.map { it to "${it.place} (${it.label})" }, programme) { programme = it }
        Field(
            "${programme.place} reference",
            text,
            Modifier.fillMaxWidth(),
            Kind.Capitals,
            if (checked && references == null) "Enter a reference such as ${programme.example}" else null,
            if (programme == Programme.Pota) "If parks overlap, put a comma between them." else null,
        ) { text = it }
        Field(
            "Callsign used",
            station,
            Modifier.fillMaxWidth(),
            Kind.Capitals,
            if (checked && !isCallsign(own)) "Enter a callsign" else null,
        ) { station = it }
        Button({
            checked = true
            if (references != null && isCallsign(own)) {
                val base = activation ?: Activation(newId(), programme, references, own, System.currentTimeMillis())
                onSave(base.copy(programme = programme, references = references, station = own))
            }
        }) { Text(if (activation == null) "Start" else "Save") }
    }

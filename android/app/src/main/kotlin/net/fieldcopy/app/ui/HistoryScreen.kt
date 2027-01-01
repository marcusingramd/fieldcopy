package net.fieldcopy.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import net.fieldcopy.app.R
import net.fieldcopy.app.data.Entry
import net.fieldcopy.app.decoder.Recording
import net.fieldcopy.app.ui.theme.copyStyle

private val DAY = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withZone(ZoneOffset.UTC)
private val CLOCK = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneOffset.UTC)

internal fun time(id: Long) = Instant.ofEpochMilli(id).let { "${DAY.format(it)}, ${CLOCK.format(it)} UTC" }

/** What was decoded and recorded before. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HistoryScreen(
    entries: List<Entry>?,
    keeps: Boolean,
    recordings: List<Recording>,
    actions: RecordingActions,
    onCopy: (String) -> Unit,
    onDelete: (Long) -> Unit,
) {
    var correcting by rememberSaveable { mutableStateOf<Long?>(null) }
    recordings.firstOrNull { it.id == correcting }?.let { return Corrections(it, actions) { correcting = null } }
    Column(Modifier.fillMaxSize()) {
        var recorded by rememberSaveable { mutableStateOf(false) }
        TopAppBar(title = { Title("History") }, navigationIcon = { BackButton() })
        PrimaryTabRow(if (recorded) 1 else 0) {
            Tab(!recorded, { recorded = false }, text = { Text("Text") })
            Tab(recorded, { recorded = true }, text = { Text("Recordings") })
        }
        if (recorded) RecordingList(recordings, actions) { correcting = it.id }
        else if (entries != null) Texts(entries, keeps, onCopy, onDelete)
    }
}

/** With a search. */
@Composable
private fun Texts(entries: List<Entry>, keeps: Boolean, onCopy: (String) -> Unit, onDelete: (Long) -> Unit) =
    Column(Modifier.padding(top = 8.dp)) {
        var search by rememberSaveable { mutableStateOf("") }
        val words = search.uppercase().split(' ').filter(String::isNotEmpty)
        val found = remember(entries, words) { entries.filter { x -> words.all { it in x.text } } }
        if (entries.isNotEmpty()) {
            OutlinedTextField(
                search,
                { search = it },
                Modifier.fillMaxWidth().padding(16.dp, 0.dp, 16.dp, 8.dp),
                label = { Text("Search") },
                leadingIcon = { Symbol(R.drawable.ic_search) },
                trailingIcon = {
                    if (search.isNotEmpty()) IconButton({ search = "" }) { Symbol(R.drawable.ic_close, "Clear") }
                },
                singleLine = true,
            )
        }
        if (found.isEmpty()) {
            Hint(
                when {
                    words.isNotEmpty() -> "Nothing found."
                    keeps -> "Nothing decoded yet."
                    else -> "Decoded text is not kept. You can change this in Settings."
                },
                Modifier.padding(16.dp),
            )
        }
        LazyColumn(contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 88.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            items(found, Entry::id) { entry ->
                Surface(Modifier.fillMaxWidth(), MaterialTheme.shapes.large, MaterialTheme.colorScheme.surfaceContainer) {
                    Column(Modifier.padding(16.dp, 4.dp, 4.dp, 16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(time(entry.id), Modifier.weight(1f), style = MaterialTheme.typography.titleSmall)
                            IconButton({ onCopy(entry.text) }) { Symbol(R.drawable.ic_content_copy, "Copy") }
                            IconButton({ onDelete(entry.id) }) { Symbol(R.drawable.ic_delete, "Delete") }
                        }
                        SelectionContainer {
                            Text(entry.text, Modifier.padding(end = 12.dp), style = copyStyle.copy(fontSize = 16.sp, lineHeight = 24.sp))
                        }
                    }
                }
            }
        }
    }

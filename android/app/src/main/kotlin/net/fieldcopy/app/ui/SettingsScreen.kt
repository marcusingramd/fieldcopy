package net.fieldcopy.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import net.fieldcopy.app.R
import net.fieldcopy.app.data.Checked
import net.fieldcopy.app.data.Part
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.data.Theme
import net.fieldcopy.app.data.Update
import net.fieldcopy.app.text.Availability
import net.fieldcopy.app.ui.learn.ExperienceOptions
import net.fieldcopy.app.ui.learn.KeyOptions
import net.fieldcopy.app.ui.learn.SoundOptions
import net.fieldcopy.app.ui.learn.Studying
import net.fieldcopy.app.ui.theme.Seed

interface DataActions {
    fun exportBackup()
    fun importBackup()
    fun deleteEverything()

    /** The licenses of everything in the app. */
    fun licenses(): String
}

@Composable
fun SettingsScreen(
    settings: Settings,
    study: Studying,
    nano: Availability,
    version: String,
    checked: Checked,
    change: ((Settings) -> Settings) -> Unit,
    onCheck: () -> Unit,
    onDownload: () -> Unit,
    onDeleteHistory: () -> Unit,
    onUpdates: () -> Unit,
    onGet: (Update) -> Unit,
    data: DataActions,
) {
    var licenses by rememberSaveable { mutableStateOf(false) }
    if (licenses) Licenses(data::licenses) { licenses = false }
    else Options(
        settings, study, nano, version, checked, change, onCheck, onDownload, onDeleteHistory, onUpdates, onGet, data,
        { licenses = true },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Options(
    settings: Settings,
    study: Studying,
    nano: Availability,
    version: String,
    checked: Checked,
    change: ((Settings) -> Settings) -> Unit,
    onCheck: () -> Unit,
    onDownload: () -> Unit,
    onDeleteHistory: () -> Unit,
    onUpdates: () -> Unit,
    onGet: (Update) -> Unit,
    data: DataActions,
    onLicenses: () -> Unit,
) = Column(Modifier.fillMaxSize()) {
    TopAppBar(title = { Title("Settings") }, navigationIcon = { BackButton() })
    Column(
        Modifier.verticalScroll(rememberScrollState()).widthIn(max = 640.dp).padding(16.dp, 8.dp, 16.dp, 88.dp),
        Arrangement.spacedBy(32.dp),
    ) {
        Section("History") {
            var asking by remember { mutableStateOf(false) }
            SwitchRow("Keep decoded text", null, settings.history == true) { on -> change { it.copy(history = on) } }
            OutlinedButton({ asking = true }) { Text("Delete history") }
            if (asking) AskFirst(
                "Delete history?",
                "This deletes the text of everything you decoded. You can't undo this.",
                "Delete",
                { asking = false },
                onDeleteHistory,
            )
        }
        Section("Gemini Nano") { NanoSettings(settings, nano, change, onCheck, onDownload) }
        Section("Practice sound") { SoundOptions(study) }
        Section("Keying") { KeyOptions(study) }
        Section("Experience") { ExperienceOptions(study) }
        Section("Theme") {
            Choice("Mode", Theme.entries.map { it to it.label }, settings.theme) { x -> change { it.copy(theme = x) } }
            Text("Color: ${settings.seed.label}", style = MaterialTheme.typography.bodyLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (seed in Seed.entries) Swatch(seed, seed == settings.seed) { change { it.copy(seed = seed) } }
            }
        }
        Section("Backup") {
            Text("One file with what you choose. The website and the Windows app can read it too.")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(data::exportBackup) { Text("Export backup") }
                OutlinedButton(data::importBackup) { Text("Import backup") }
            }
        }
        Section("Updates") {
            Text("Version $version")
            if (checked is Checked.Found) {
                Text("Version ${checked.update.version} is available. Open the file to install it. Your data stays.")
                FilledTonalButton({ onGet(checked.update) }) { Text("Download") }
            } else {
                OutlinedButton(onUpdates, enabled = checked != Checked.Now) { Text("Check for updates") }
                when (checked) {
                    Checked.Now -> Hint("Checking.")
                    Checked.Newest -> Hint("No newer version has been released.")
                    Checked.Failed -> Hint("No connection. Try again later.")
                    else -> {}
                }
            }
        }
        Section("Privacy") {
            Text(
                "Sound is decoded on this phone and never uploaded. Recordings, decoded text, your log, progress and " +
                    "settings stay here. There is no account.",
            )
            Text("Fieldcopy asks GitHub for new versions once a day. GitHub can see your IP address, as any site can.")
            Text(
                "Gemini Nano is part of Android and also runs on this phone. Your text is not sent to Google, but " +
                    "Google receives figures about how it is used and how fast it is.",
            )
            var asking by remember { mutableStateOf(false) }
            OutlinedButton({ asking = true }) { Text("Delete everything") }
            if (asking) AskFirst(
                "Delete everything?",
                "This deletes your log, progress, scores, settings, decoded text and recordings from this phone, and " +
                    "closes Fieldcopy. You can't undo this. To keep a copy, first export a backup.",
                "Delete everything",
                { asking = false },
                data::deleteEverything,
            )
        }
        Section("About") { OutlinedButton(onLicenses) { Text("Licenses") } }
    }
}

/** Which parts go into a backup, or are taken from one. */
@Composable
fun PartsDialog(
    /** What can be chosen, each with how much there is of it. */
    parts: Map<Part, String?>,
    importing: Boolean,
    onClose: () -> Unit,
    onConfirm: (Set<Part>) -> Unit,
) {
    var chosen by rememberSaveable(stateSaver = PARTS) {
        mutableStateOf(if (importing) parts.keys else parts.keys - Part.Recordings)
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(if (importing) "Import backup" else "Export backup") },
        text = {
            PartsList(parts, chosen, importing) { chosen = it }
        },
        confirmButton = {
            TextButton({
                onClose()
                onConfirm(chosen)
            }, enabled = chosen.isNotEmpty()) { Text(if (importing) "Import" else "Export") }
        },
        dismissButton = { TextButton(onClose) { Text("Cancel") } },
    )
}

@Composable
internal fun PartsList(parts: Map<Part, String?>, chosen: Set<Part>, importing: Boolean, onChange: (Set<Part>) -> Unit) =
    Column(Modifier.verticalScroll(rememberScrollState())) {
        for ((part, about) in parts) Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .toggleable(part in chosen, role = Role.Checkbox) { on -> onChange(if (on) chosen + part else chosen - part) },
            Arrangement.spacedBy(16.dp),
            Alignment.CenterVertically,
        ) {
            Checkbox(part in chosen, null)
            Column {
                Text(part.label, color = MaterialTheme.colorScheme.onSurface, style = MaterialTheme.typography.bodyLarge)
                if (about != null) Text(about)
            }
        }
        if (importing) when {
            Part.Progress in chosen && Part.Settings in chosen -> "Your progress and settings here are replaced."
            Part.Progress in chosen -> "Your progress here is replaced."
            Part.Settings in chosen -> "Your settings here are replaced."
            else -> null
        }?.let { Text(it, Modifier.padding(top = 8.dp)) }
    }

private val PARTS = listSaver<Set<Part>, String>({ x -> x.map(Part::name) }, { x -> x.mapTo(LinkedHashSet(), Part::valueOf) })

@Composable
private fun NanoSettings(
    settings: Settings,
    nano: Availability,
    change: ((Settings) -> Settings) -> Unit,
    onCheck: () -> Unit,
    onDownload: () -> Unit,
) {
    when (nano) {
        Availability.Unknown -> Hint("Checking this phone.")
        is Availability.Unavailable -> {
            Hint(
                "Not available on this phone right now. It works on the Pixel 9 and later, and on some phones from " +
                    "others. After a phone is set up or updated, it can take a few hours until Android has it ready.",
            )
            nano.error?.let { Hint(it) }
            OutlinedButton(onCheck) { Text("Check again") }
        }
        else -> {
            SwitchRow(
                "Correct and summarize text",
                "Runs on this phone, also offline. It can make mistakes.",
                settings.nano,
            ) { on -> change { it.copy(nano = on) } }
            if (settings.nano) when (nano) {
                Availability.NotDownloaded -> FilledTonalButton(onDownload) { Text("Download") }
                is Availability.Downloading -> {
                    Hint("Downloading. This can take a few minutes.")
                    if (nano.share == null) LinearProgressIndicator(Modifier.fillMaxWidth())
                    else LinearProgressIndicator({ nano.share }, Modifier.fillMaxWidth())
                }
                is Availability.Ready -> Hint("Model: ${nano.name}")
            }
        }
    }
}

@Composable
private fun Section(title: String, content: @Composable ColumnScope.() -> Unit) =
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge)
        content()
    }

@Composable
private fun Swatch(seed: Seed, selected: Boolean, onSelect: () -> Unit) = Box(
    Modifier
        .size(48.dp)
        .clip(RoundedCornerShape(if (selected) 16.dp else 24.dp))
        .background(seed.color)
        .selectable(selected, role = Role.RadioButton, onClick = onSelect)
        .semantics { contentDescription = seed.label },
    Alignment.Center,
) {
    CompositionLocalProvider(LocalContentColor provides Color.White) { if (selected) Symbol(R.drawable.ic_check) }
}

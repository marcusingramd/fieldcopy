package net.fieldcopy.app.ui.learn

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import net.fieldcopy.app.learn.Experience
import net.fieldcopy.app.learn.Progress
import net.fieldcopy.app.sound.LocalPlayer
import net.fieldcopy.app.sound.SoundSettings
import net.fieldcopy.app.sound.ToneKind
import net.fieldcopy.app.ui.AskFirst
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.NumberSlider
import net.fieldcopy.app.ui.SwitchRow

/** How Morse sounds in Practice. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SoundOptions(study: Studying) {
    val player = LocalPlayer.current
    val sound = study.sound
    DisposableEffect(Unit) { onDispose(player::stop) }
    SwitchRow("Silent mode", null, sound.silent) { on ->
        if (on) player.stop()
        study.tune { it.copy(silent = on) }
    }
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(open, { open = it }) {
        OutlinedTextField(
            sound.tone.label,
            {},
            Modifier.fillMaxWidth().menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable),
            readOnly = true,
            singleLine = true,
            label = { Text("Tone") },
            supportingText = { Text(sound.tone.text) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
        )
        DropdownMenu(open, { open = false }, Modifier.exposedDropdownSize()) {
            for (kind in ToneKind.entries) DropdownMenuItem({ Text(kind.label) }, {
                open = false
                study.tune { it.copy(tone = kind) }
                player.play("R", sound.copy(tone = kind))
            })
        }
    }
    SpeedSettings(study)
    NumberSlider("Pitch", "Hz", sound.pitch, 300..1000, 10) { x -> study.tune { it.copy(pitch = x) } }
    NumberSlider("Volume", "%", sound.volume, 0..100, 5) { x -> study.tune { it.copy(volume = x) } }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (!sound.silent) FilledTonalButton({ player.play("PARIS PARIS", sound) }) { Text("Test") }
        OutlinedButton({
            player.stop()
            study.tune { SoundSettings() }
        }, enabled = sound != SoundSettings()) { Text("Reset to default") }
    }
}

@Composable
fun ExperienceOptions(study: Studying) {
    Column(Modifier.selectableGroup()) {
        for ((x, label) in listOf(Experience.New to "New to Morse code", Experience.Alphabet to "I know the alphabet")) {
            val chosen = study.progress.experience == x
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp)
                    .selectable(chosen, role = Role.RadioButton) { study.learn { it.copy(experience = x) } },
                Arrangement.spacedBy(16.dp),
                Alignment.CenterVertically,
            ) {
                RadioButton(chosen, null)
                Text(label, style = MaterialTheme.typography.bodyLarge)
            }
        }
    }
    Hint("If you're new, Practice only uses characters you have met. If you know the alphabet, all levels are open.")
    var asking by remember { mutableStateOf(false) }
    Box { OutlinedButton({ asking = true }) { Text("Reset progress") } }
    if (asking) AskFirst(
        "Reset progress?",
        "This deletes your levels, mastery and scores. Your settings are kept. You can't undo this.",
        "Reset",
        { asking = false },
    ) { study.learn { Progress(experience = it.experience, mode = it.mode) } }
}

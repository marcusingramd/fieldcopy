package net.fieldcopy.app.ui.learn

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import net.fieldcopy.app.learn.CodeGroup
import net.fieldcopy.app.learn.DIGITS
import net.fieldcopy.app.learn.LETTERS
import net.fieldcopy.app.learn.PUNCTUATION
import net.fieldcopy.app.learn.codeOf
import net.fieldcopy.app.learn.decode
import net.fieldcopy.app.learn.encode
import net.fieldcopy.app.sound.LocalPlayer
import net.fieldcopy.app.sound.SoundSettings
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.theme.mono

private fun LazyGridScope.wide(content: @Composable () -> Unit) = item(span = { GridItemSpan(maxLineSpan) }) { content() }

private fun LazyGridScope.title(text: String) = wide {
    Text(text, Modifier.padding(top = 24.dp, bottom = 4.dp).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
}

/** Every signal, each played when tapped, and a translator. */
@Composable
fun Reference(sound: SoundSettings) {
    val player = LocalPlayer.current
    DisposableEffect(Unit) { onDispose(player::stop) }
    LazyVerticalGrid(
        GridCells.Adaptive(76.dp),
        Modifier.widthIn(max = 960.dp),
        contentPadding = PaddingValues(16.dp, 16.dp, 16.dp, 88.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        wide { Translator(sound) }
        wide { Fold("How Morse code works") { HowItWorks(sound) } }
        for ((name, chars) in listOf("Letters" to LETTERS, "Numbers" to DIGITS, "Punctuation" to PUNCTUATION)) {
            title(name)
            items(chars.toList()) { char ->
                Surface(
                    { player.play("$char", sound) },
                    Modifier.height(72.dp),
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceContainer,
                ) {
                    Column(Modifier.padding(4.dp), Arrangement.spacedBy(8.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
                        Text("$char", style = MaterialTheme.typography.titleLarge)
                        Dashes(codeOf(char), 3.5.dp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        for (group in CodeGroup.entries) {
            title(group.label)
            items(group.items, span = { GridItemSpan(minOf(4, maxLineSpan)) }) { code ->
                Surface(
                    { player.play(code.id, sound) },
                    Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceContainer,
                ) {
                    Row(Modifier.padding(16.dp, 10.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
                        Row(Modifier.width(56.dp)) { CodeText(code.id, style = MaterialTheme.typography.titleLarge) }
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(code.meaning)
                            Signals(code.id, 4.dp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Translator(sound: SoundSettings) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    val player = LocalPlayer.current
    var text by rememberSaveable { mutableStateOf("") }
    var morse by rememberSaveable { mutableStateOf("") }
    var playing by remember { mutableStateOf(false) }
    OutlinedTextField(
        text,
        {
            text = it
            morse = encode(it)
        },
        Modifier.fillMaxWidth(),
        label = { Text("Text") },
        keyboardOptions = KeyboardOptions(KeyboardCapitalization.Characters),
        maxLines = 4,
    )
    OutlinedTextField(
        morse,
        {
            morse = it
            text = decode(it)
        },
        Modifier.fillMaxWidth(),
        label = { Text("Morse") },
        textStyle = MaterialTheme.typography.bodyLarge.merge(TextStyle(fontFamily = mono)),
        maxLines = 4,
    )
    if (sound.silent) return@Column Hint("Turn sound on to play it.")
    FilledTonalButton({
        if (playing) player.stop() else player.play(text, sound) { playing = false }
        playing = !playing
    }, enabled = playing || encode(text).isNotEmpty()) { Text(if (playing) "Stop" else "Play") }
}

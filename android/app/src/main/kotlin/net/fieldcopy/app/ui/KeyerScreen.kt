package net.fieldcopy.app.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import net.fieldcopy.app.R
import net.fieldcopy.app.learn.KeyingMode
import net.fieldcopy.app.learn.KeyingRound
import net.fieldcopy.app.learn.Length
import net.fieldcopy.app.learn.Sender
import net.fieldcopy.app.learn.TYPED_PROSIGNS
import net.fieldcopy.app.learn.keyedText
import net.fieldcopy.app.sound.LocalPlayer
import net.fieldcopy.app.ui.learn.CodeText
import net.fieldcopy.app.ui.learn.Dashes
import net.fieldcopy.app.ui.learn.FreeNote
import net.fieldcopy.app.ui.learn.KeyOptions
import net.fieldcopy.app.ui.learn.KeyPads
import net.fieldcopy.app.ui.learn.KeyedLine
import net.fieldcopy.app.ui.learn.SilentButton
import net.fieldcopy.app.ui.learn.Studying
import net.fieldcopy.app.ui.learn.TimingPanel
import net.fieldcopy.app.ui.learn.keys
import net.fieldcopy.app.ui.learn.rememberClock
import net.fieldcopy.app.ui.learn.rememberKey
import net.fieldcopy.app.ui.theme.copyStyle

private const val MOST = 1000

/** Sends with a key and shows it as text, or sends what is typed. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun KeyerScreen(study: Studying, onCopy: (String) -> Unit) = Column(Modifier.fillMaxSize()) {
    var typing by rememberSaveable { mutableStateOf(false) }
    var tuning by remember { mutableStateOf(false) }
    TopAppBar(
        title = { Title("Keyer") },
        actions = {
            SilentButton(study)
            IconButton({ tuning = true }) { Symbol(R.drawable.ic_tune, "Keyer settings") }
            PageButton(Page.Settings)
        },
    )
    PrimaryTabRow(if (typing) 1 else 0) {
        Tab(!typing, { typing = false }, text = { Text("Key") })
        Tab(typing, { typing = true }, text = { Text("Keyboard") })
    }
    if (typing) Typed(study) else Keyed(study, onCopy)
    if (tuning) ModalBottomSheet({ tuning = false }, sheetState = rememberModalBottomSheetState(true)) {
        Column(
            Modifier.verticalScroll(rememberScrollState()).padding(24.dp, 0.dp, 24.dp, 24.dp),
            Arrangement.spacedBy(20.dp),
        ) {
            Text("Keyer settings", style = MaterialTheme.typography.headlineSmall)
            KeyOptions(study)
        }
    }
}

@Composable
private fun Keyed(study: Studying, onCopy: (String) -> Unit) {
    val keying by rememberUpdatedState(study.keying)
    val round = remember { KeyingRound(KeyingMode.Free, study.progress, { keying }, most = MOST) }
    val key = rememberKey(study, true, round)
    val scroll = rememberScrollState()
    LaunchedEffect(scroll.maxValue) { scroll.scrollTo(scroll.maxValue) }
    Column(Modifier.fillMaxSize().keys(key, keying).padding(16.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
        Surface(Modifier.fillMaxWidth().weight(1f), MaterialTheme.shapes.large, MaterialTheme.colorScheme.surfaceContainer) {
            KeyedLine(
                round.items,
                Modifier.verticalScroll(scroll).padding(16.dp).semantics { contentDescription = "Keyed text" },
                copyStyle,
            )
        }
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            FreeNote(round)
            Spacer(Modifier.weight(1f))
            IconButton({ onCopy(keyedText(round.items)) }, enabled = round.items.isNotEmpty()) {
                Symbol(R.drawable.ic_content_copy, "Copy")
            }
        }
        TimingPanel(round.timing, keying, Length.entries)
        Box(Modifier.height(20.dp), Alignment.Center) { Dashes(key.code, 9.dp) }
        KeyPads(key, keying.type)
    }
}

@Composable
private fun Typed(study: Studying) {
    val clock = rememberClock()
    val player = LocalPlayer.current
    val latest by rememberUpdatedState(study)
    val sender = remember {
        Sender(clock, { latest.keying }) { code, dit, after -> player.signal(code, dit, after, latest.sound) }
    }
    DisposableEffect(Unit) { onDispose(sender::halt) }
    // Leaves the rest for when the app is opened again.
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { if (sender.signal.isNotEmpty()) sender.pause(true) }
    var field by remember { mutableStateOf(TextFieldValue()) }
    // A prosign was added, or it was cleared.
    if (field.text != sender.text) field = TextFieldValue(sender.text, TextRange(sender.text.length))

    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxSize().imePadding().padding(16.dp), Arrangement.spacedBy(12.dp)) {
        Hint("You can change anything that has not been sent yet.")
        Surface(Modifier.fillMaxWidth().weight(1f), MaterialTheme.shapes.large, colors.surfaceContainer) {
            BasicTextField(
                field,
                { value -> if (sender.type(value.text)) field = value },
                Modifier.fillMaxSize().padding(16.dp).semantics { contentDescription = "Text to send" },
                textStyle = copyStyle.copy(color = colors.onSurface.copy(alpha = 0.38f)),
                keyboardOptions = KeyboardOptions(KeyboardCapitalization.Characters, false, KeyboardType.Ascii),
                cursorBrush = SolidColor(colors.primary),
                visualTransformation = { text ->
                    val shown = AnnotatedString.Builder(text.text.uppercase().takeIf { it.length == text.length } ?: text.text)
                    // It can be drawn before the sender has the same text.
                    fun mark(style: SpanStyle, from: Int, to: Int) {
                        if (from < to && to <= text.length) shown.addStyle(style, from, to)
                    }
                    for (range in sender.prosigns) mark(SpanStyle(background = colors.secondaryContainer, color = colors.onSurfaceVariant), range.first, range.last + 1)
                    mark(SpanStyle(colors.onSurface), 0, sender.start)
                    mark(SpanStyle(colors.primary), sender.start, sender.end)
                    TransformedText(shown.toAnnotatedString(), OffsetMapping.Identity)
                },
                decorationBox = { content ->
                    if (field.text.isEmpty()) Text("Type here", color = colors.onSurfaceVariant, fontSize = 20.sp)
                    content()
                },
            )
        }
        Box(Modifier.fillMaxWidth().height(20.dp), Alignment.Center) { Dashes(sender.signal, 9.dp) }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
            for (code in TYPED_PROSIGNS) SuggestionChip(
                { sender.add(code.id) },
                { CodeText(code.id) },
                Modifier.widthIn(min = 48.dp).semantics { contentDescription = "${code.id.trim('<', '>')}, ${code.meaning}" },
            )
        }
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            FilledTonalButton({ sender.pause(!sender.paused) }) {
                Symbol(if (sender.paused) R.drawable.ic_play_arrow_fill else R.drawable.ic_pause_fill)
                Text(if (sender.paused) "Resume" else "Pause", Modifier.padding(start = 8.dp))
            }
            OutlinedButton({ sender.restart() }, enabled = sender.text.isNotBlank()) {
                Symbol(R.drawable.ic_replay)
                Text("Send again", Modifier.padding(start = 8.dp))
            }
            Spacer(Modifier.weight(1f))
            TextButton({ sender.restart("") }, enabled = sender.text.isNotEmpty()) { Text("Clear") }
        }
    }
}

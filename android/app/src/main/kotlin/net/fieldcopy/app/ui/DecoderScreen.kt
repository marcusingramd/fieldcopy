package net.fieldcopy.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.roundToInt
import kotlinx.coroutines.flow.drop
import net.fieldcopy.app.R
import net.fieldcopy.app.data.DecoderSettings
import net.fieldcopy.app.data.Mode
import net.fieldcopy.app.data.Noise
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.decoder.Conversation
import net.fieldcopy.app.decoder.Decoding
import net.fieldcopy.app.decoder.Input
import net.fieldcopy.app.decoder.Station
import net.fieldcopy.app.decoder.Status
import net.fieldcopy.app.decoder.conversationText
import net.fieldcopy.app.text.Task
import net.fieldcopy.app.text.Written
import net.fieldcopy.app.text.changes
import net.fieldcopy.app.text.unheard
import net.fieldcopy.app.ui.theme.copyStyle

/** The screen shows the latest of a long text. Copy has all of it. */
private const val SHOWN = 5000

interface DecoderActions {
    fun start()
    fun stop()
    fun record()
    fun endRecording()
    fun clear()
    fun copy(text: String)
    fun picture(out: FloatArray): Int
    fun change(patch: (Settings) -> Settings)
    fun write(task: Task)
    fun closeWritten()
    fun log(station: Station)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DecoderScreen(
    decoding: Decoding,
    talk: Conversation,
    settings: Settings,
    sound: Sound,
    inputs: List<Input>,
    /** Whether Gemini Nano can be used. */
    nano: Boolean,
    written: Written?,
    /** Seconds recorded so far, or null while nothing is. */
    recorded: Int?,
    actions: DecoderActions,
) {
    var tuning by remember { mutableStateOf(false) }
    val talking = settings.mode == Mode.Conversation
    val listening = decoding.status == Status.Listening
    val hz = settings.decoder.hz ?: decoding.hz?.roundToInt()
    val change = { patch: (DecoderSettings) -> DecoderSettings ->
        actions.change { it.copy(decoder = patch(it.decoder)) }
    }
    // The menu for the mode is next to the title, and the navigation bar has the name of the page too.
    val room = LocalConfiguration.current.screenWidthDp >= 195 + 163 * LocalDensity.current.fontScale
    Column(Modifier.fillMaxSize()) {
        TopAppBar(
            title = { if (room) Title("Decoder") },
            actions = {
                ModeMenu(settings.mode) { mode -> actions.change { it.copy(mode = mode) } }
                IconButton({ tuning = true }) { Symbol(R.drawable.ic_tune, "Decoder settings") }
                PageButton(Page.History)
                PageButton(Page.Settings)
            },
        )
        BoxWithConstraints(Modifier.fillMaxSize().padding(16.dp, 0.dp, 16.dp, 16.dp)) {
            val wide = maxWidth >= 720.dp
            val waterfall = @Composable { modifier: Modifier ->
                Waterfall(sound, listening, actions::picture, hz, { pitch -> change { it.copy(hz = pitch) } }, modifier)
            }
            val notices = @Composable {
                decoding.problem?.let { Notice(it.text, error = true) }
                if (decoding.details?.slow == true) {
                    Notice("${settings.mode.label} mode is slow on this phone, so the text may fall behind.", false)
                }
            }
            val conversation = @Composable { modifier: Modifier ->
                if (talk.messages.isNotEmpty()) Stations(talk, settings.log.call, wide, actions::log)
                Chat(talk, settings.plain, { on -> actions.change { it.copy(plain = on) } }, modifier)
            }
            val gap = Arrangement.spacedBy(12.dp)
            if (wide) {
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Column(Modifier.weight(1f).fillMaxHeight(), gap) {
                        notices()
                        if (talking) {
                            Output(decoding, Modifier.weight(1f))
                            Tools(decoding, talking, talk, nano, actions)
                        }
                        Signal(decoding, listening, sound)
                        waterfall(Modifier.weight(1f).fillMaxWidth())
                        Controls(decoding, talking && talk.messages.isNotEmpty(), recorded, actions)
                    }
                    Column(Modifier.weight(1f).fillMaxHeight(), gap) {
                        if (talking) conversation(Modifier.weight(1f).fillMaxWidth())
                        else {
                            Output(decoding, Modifier.weight(1f))
                            Tools(decoding, talking, talk, nano, actions)
                        }
                    }
                }
            } else {
                Column(Modifier.fillMaxSize(), gap) {
                    notices()
                    if (talking) {
                        conversation(Modifier.weight(1f).fillMaxWidth())
                        Output(decoding, Modifier.height(72.dp), small = true)
                    } else Output(decoding, Modifier.weight(1f))
                    Tools(decoding, talking, talk, nano, actions)
                    Signal(decoding, listening, sound)
                    waterfall(Modifier.fillMaxWidth().height(if (talking) 96.dp else 120.dp))
                    Controls(decoding, talking && talk.messages.isNotEmpty(), recorded, actions)
                }
            }
        }
    }
    if (tuning) {
        ModalBottomSheet({ tuning = false }, sheetState = rememberModalBottomSheetState(true)) {
            Tuning(settings, inputs, hz, change) { input -> actions.change { it.copy(input = input) } }
        }
    }
    if (written != null) {
        ModalBottomSheet(actions::closeWritten, sheetState = rememberModalBottomSheetState(true)) {
            WrittenText(written, actions::copy)
        }
    }
}

@Composable
private fun ModeMenu(mode: Mode, onChange: (Mode) -> Unit) = Box {
    var open by remember { mutableStateOf(false) }
    TextButton({ open = true }) {
        Text(mode.label)
        Symbol(R.drawable.ic_arrow_drop_down)
    }
    DropdownMenu(open, { open = false }) {
        for (option in Mode.entries) {
            DropdownMenuItem(
                text = {
                    Column(Modifier.width(260.dp).padding(vertical = 8.dp)) {
                        Text(option.label, style = MaterialTheme.typography.titleSmall)
                        Hint(option.text)
                    }
                },
                onClick = {
                    open = false
                    onChange(option)
                },
                trailingIcon = { if (option == mode) Symbol(R.drawable.ic_check, "Selected") },
            )
        }
    }
}

/** The decoded text, following the latest unless it was scrolled back. */
@Composable
private fun Output(decoding: Decoding, modifier: Modifier, small: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    val copy = remember(decoding.copy) { decoding.copy.latest(SHOWN) }
    val scroll = rememberScrollState()
    var follow by remember { mutableStateOf(true) }
    LaunchedEffect(scroll) {
        snapshotFlow { scroll.isScrollInProgress }.drop(1).collect { moving ->
            if (!moving) follow = scroll.value >= scroll.maxValue - 40
        }
    }
    LaunchedEffect(scroll.maxValue) { if (follow) scroll.scrollTo(scroll.maxValue) }
    Surface(modifier.fillMaxWidth(), MaterialTheme.shapes.large, colors.surfaceContainer) {
        SelectionContainer(Modifier.verticalScroll(scroll)) {
            Text(
                buildAnnotatedString {
                    doubted(copy.text, copy.sure, colors.tertiary, colors.error)
                    withStyle(SpanStyle(color = colors.onSurfaceVariant)) { append(decoding.pending.text) }
                },
                Modifier
                    .fillMaxWidth()
                    .padding(16.dp, if (small) 12.dp else 16.dp)
                    .semantics { contentDescription = "Decoded text" },
                style = if (small) copyStyle.copy(fontSize = 16.sp, lineHeight = 24.sp) else copyStyle,
            )
        }
    }
}

/** What can be done with the text. */
@Composable
private fun Tools(decoding: Decoding, talking: Boolean, talk: Conversation, nano: Boolean, actions: DecoderActions) {
    val text = (decoding.copy.text + decoding.pending.text).trim()
    val hasTalk = talking && talk.messages.isNotEmpty()
    if (text.isEmpty() && !hasTalk) return
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        if (nano) {
            for ((task, icon, label) in listOf(
                Triple(Task.Correct, R.drawable.ic_spellcheck, "Correct"),
                Triple(Task.Summarize, R.drawable.ic_summarize, "Summarize"),
            )) {
                FilledTonalButton({ actions.write(task) }) {
                    Symbol(icon, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(label)
                }
            }
        }
        Spacer(Modifier.weight(1f))
        IconButton({
            actions.copy(if (hasTalk) "${conversationText(talk)}\n\nDecoded text: $text" else text)
        }) { Symbol(R.drawable.ic_content_copy, "Copy") }
    }
}

/** Marks letters that the decoder was unsure of, as src/decoder/copy.ts. */
internal fun AnnotatedString.Builder.doubted(
    text: String,
    sureness: String,
    some: Color,
    much: Color,
) = text.forEachIndexed { i, char ->
    val sure = sureness.getOrElse(i) { '9' }.digitToInt()
    when {
        char == ' ' || sure >= 9 -> append(char)
        sure >= 6 -> withStyle(SpanStyle(some)) { append(char) }
        else -> withStyle(SpanStyle(much, textDecoration = TextDecoration.Underline)) { append(char) }
    }
}

/** A lamp for Morse, how loud it is, and the pitch and speed of the signal. */
@Composable
private fun Signal(decoding: Decoding, listening: Boolean, sound: Sound) {
    val colors = MaterialTheme.colorScheme
    val found = decoding.hz != null
    val text = when {
        decoding.status == Status.Loading -> "Loading"
        !listening -> "Not listening"
        sound.silent -> "No sound coming in"
        decoding.hz == null -> "Waiting for a signal"
        else -> listOfNotNull(
            "${decoding.hz.roundToInt()} Hz",
            decoding.wpm?.let { "${it.roundToInt()} WPM" },
        ).joinToString("   ")
    }
    Row(Modifier.fillMaxWidth().heightIn(min = 24.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Box(Modifier.size(12.dp).clip(CircleShape).background(if (found) colors.primary else colors.outlineVariant))
        Text(text, style = MaterialTheme.typography.titleSmall)
        Spacer(Modifier.weight(1f))
        LinearProgressIndicator(
            progress = { if (listening) sound.level else 0f },
            modifier = Modifier.width(96.dp).semantics { contentDescription = "Loudness" },
            drawStopIndicator = {},
        )
    }
}

@Composable
private fun Controls(decoding: Decoding, hasTalk: Boolean, recorded: Int?, actions: DecoderActions) =
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
        val large = Modifier.weight(1f).height(56.dp)
        val narrow = PaddingValues(horizontal = 12.dp)
        if (decoding.status == Status.Listening) {
            OutlinedButton(actions::stop, large, contentPadding = narrow) {
                Symbol(R.drawable.ic_stop_fill)
                Spacer(Modifier.width(8.dp))
                Line("Stop", MaterialTheme.typography.titleMedium)
            }
            val colors = MaterialTheme.colorScheme
            if (recorded == null) OutlinedButton(actions::record, large, contentPadding = narrow) {
                Symbol(R.drawable.ic_fiber_manual_record)
                Spacer(Modifier.width(8.dp))
                Line("Record", MaterialTheme.typography.titleMedium)
            } else Button(
                actions::endRecording,
                large.semantics { contentDescription = "Stop recording" },
                colors = ButtonDefaults.buttonColors(colors.errorContainer, colors.onErrorContainer),
                contentPadding = narrow,
            ) {
                Symbol(R.drawable.ic_fiber_manual_record_fill)
                Spacer(Modifier.width(8.dp))
                Line(clock(recorded), MaterialTheme.typography.titleMedium)
            }
        } else {
            Button(actions::start, large, enabled = decoding.status == Status.Ready) {
                Symbol(R.drawable.ic_mic)
                Spacer(Modifier.width(8.dp))
                Line("Start listening", MaterialTheme.typography.titleMedium)
            }
        }
        val empty = !hasTalk && (decoding.copy.text + decoding.pending.text).isBlank()
        OutlinedButton(
            actions::clear,
            if (decoding.status == Status.Listening) large else Modifier.height(56.dp),
            enabled = !empty,
            contentPadding = if (decoding.status == Status.Listening) narrow else ButtonDefaults.ContentPadding,
        ) {
            Symbol(R.drawable.ic_delete)
            Spacer(Modifier.width(8.dp))
            Line("Clear", MaterialTheme.typography.titleMedium)
        }
    }

@Composable
internal fun Tuning(
    settings: Settings,
    inputs: List<Input>,
    hz: Int?,
    change: ((DecoderSettings) -> DecoderSettings) -> Unit,
    onInput: (String) -> Unit,
) = Column(
    Modifier.verticalScroll(rememberScrollState()).padding(24.dp, 0.dp, 24.dp, 24.dp),
    Arrangement.spacedBy(20.dp),
) {
    val decoder = settings.decoder
    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
        Text("Decoder settings", style = MaterialTheme.typography.headlineSmall)
        TextButton({ change { DecoderSettings() } }, enabled = decoder != DecoderSettings()) { Text("Reset") }
    }
    if (inputs.size > 1) {
        val value = settings.input.takeIf { id -> inputs.any { it.id == id } } ?: ""
        Choice("Input", listOf("" to "Default") + inputs.map { it.id to it.name }, value, onInput)
    }
    Column {
        NumberSlider("Sensitivity", "", decoder.sensitivity, 1..10, 1) { x -> change { it.copy(sensitivity = x) } }
        Hint("Turn it up for faint signals, or down if random letters appear.")
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Choice("Noise reduction", Noise.entries.map { it to it.label }, decoder.noise) { x ->
            change { it.copy(noise = x) }
        }
        Hint("Cuts voices and other sounds close to the signal. Strong can also lose some letters.")
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Choice("Pitch", listOf(false to "Automatic", true to "Fixed"), decoder.hz != null) { fixed ->
            change { it.copy(hz = if (fixed) ((hz ?: 600) / 10f).roundToInt() * 10 else null) }
        }
        if (decoder.hz != null) {
            NumberSlider("Fixed pitch", "Hz", decoder.hz, 200..2800, 10) { x -> change { it.copy(hz = x) } }
            if (settings.mode == Mode.Conversation) {
                NumberSlider("Listen within", "Hz", decoder.within, 50..1500, 50) { x -> change { it.copy(within = x) } }
            }
        }
        Hint(
            if (decoder.hz == null) "Follows the strongest signal. Tap a signal in the picture to stay on it."
            else "Only listens to this pitch and ignores other sounds.",
        )
    }
}

/** What Gemini Nano made of the decoded text. */
@Composable
internal fun WrittenText(written: Written, onCopy: (String) -> Unit) = Column(
    Modifier.fillMaxWidth().padding(24.dp, 0.dp, 24.dp, 24.dp),
    Arrangement.spacedBy(16.dp),
) {
    val correcting = written.task == Task.Correct
    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
        Text(written.task.label, style = MaterialTheme.typography.headlineSmall)
        IconButton({ onCopy(written.text) }, enabled = !written.busy && written.text.isNotEmpty()) {
            Symbol(R.drawable.ic_content_copy, "Copy")
        }
    }
    if (written.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    written.problem?.let { Notice(it, error = true) }
    if (written.text.isNotEmpty()) {
        val parts = remember(written) {
            if (correcting) changes(written.decoded, written.text) else unheard(written.decoded, written.text)
        }
        SelectionContainer(Modifier.weight(1f, fill = false).heightIn(min = 96.dp).verticalScroll(rememberScrollState())) {
            Text(marked(parts), style = if (correcting) copyStyle else MaterialTheme.typography.bodyLarge)
        }
        Hint(
            if (correcting) "Written by Gemini Nano. Marked words differ from the decoded text."
            else "Written by Gemini Nano. Check it against the decoded text. Marked words are not in it.",
        )
    }
}

package net.fieldcopy.app.ui.learn

import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.key.utf16CodePoint
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.min
import kotlin.math.roundToInt
import net.fieldcopy.app.R
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.learn.ALL
import net.fieldcopy.app.learn.KeyingSettings
import net.fieldcopy.app.learn.Progress
import net.fieldcopy.app.learn.codeOf
import net.fieldcopy.app.learn.signals
import net.fieldcopy.app.sound.SoundSettings
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.NumberSlider
import net.fieldcopy.app.ui.SwitchRow
import net.fieldcopy.app.ui.Symbol
import net.fieldcopy.app.ui.theme.mono

/** What Practice works with, and how to change it. */
class Studying(
    val progress: Progress,
    val settings: Settings,
    val learn: ((Progress) -> Progress) -> Unit,
    val change: ((Settings) -> Settings) -> Unit,
) {
    val sound get() = settings.sound
    val keying get() = settings.keying

    fun tune(patch: (SoundSettings) -> SoundSettings) = change { it.copy(sound = patch(it.sound)) }

    fun tuneKey(patch: (KeyingSettings) -> KeyingSettings) = change { it.copy(keying = patch(it.keying)) }
}

val bigStyle = TextStyle(fontSize = 96.sp, lineHeight = 112.sp, fontWeight = FontWeight.SemiBold)

/** The dits and dahs of a signal. A dit is [dit] wide. */
@Composable
fun Dashes(code: String, dit: Dp, modifier: Modifier = Modifier, color: Color = LocalContentColor.current) = Row(
    modifier.clearAndSetSemantics { contentDescription = code.map { if (it == '-') "dah" else "dit" }.joinToString(" ") },
    Arrangement.spacedBy(dit),
    Alignment.CenterVertically,
) {
    for (symbol in code) Box(Modifier.size(if (symbol == '-') dit * 3 else dit, dit).background(color, CircleShape))
}

/** All the signals of a word. */
@Composable
fun Signals(word: String, dit: Dp, modifier: Modifier = Modifier) =
    FlowRow(modifier, Arrangement.spacedBy(dit * 3.5f), Arrangement.spacedBy(dit * 1.5f)) {
        for (code in signals(word)) Dashes(code, dit)
    }

/** The letters of a code. A line above means they are sent as one signal. */
@Composable
fun CodeText(id: String, modifier: Modifier = Modifier, style: TextStyle = LocalTextStyle.current) {
    val color = LocalContentColor.current
    val joined = id.startsWith('<')
    val line = Modifier.drawBehind {
        val y = size.height * 0.12f
        if (joined) drawLine(color, Offset(0f, y), Offset(size.width, y), size.height * 0.06f)
    }
    Text(id.trim('<', '>'), modifier.then(line), style = style.copy(fontFamily = mono, fontWeight = FontWeight.Medium))
}

/** Ten to a row when there are many, so that a full set fits under the rest. */
@Composable
fun Keypad(chars: Collection<Char>, enabled: Boolean, modifier: Modifier = Modifier, onPress: (Char) -> Unit) =
    BoxWithConstraints(modifier.fillMaxWidth(), Alignment.Center) {
        val dense = chars.size > 14
        val gap = if (dense) 4.dp else 8.dp
        val width = if (dense) min(48f, (maxWidth.value - 36) / 10).dp else 52.dp
        val shown = ALL.filter { it in chars }.toList()
        val perRow = if (dense) 10 else ((maxWidth + gap) / 60.dp).toInt().coerceIn(1, 7)
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(if (dense) 6.dp else 8.dp)) {
            for (row in shown.chunked(perRow)) Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                for (char in row) FilledTonalButton(
                    { onPress(char) },
                    // Looks the same while it waits, as that is only for a moment.
                    Modifier.size(width, if (dense) 46.dp else 52.dp).alpha(if (enabled) 1f else 0.6f),
                    shape = MaterialTheme.shapes.medium,
                    contentPadding = PaddingValues(0.dp),
                ) { Text("$char", fontSize = 20.sp) }
            }
        }
    }

/** A keyboard that is connected works too. */
@Composable
fun Modifier.keyboard(onEnter: () -> Unit, onSpace: () -> Unit = {}, onDelete: () -> Unit = {}, onChar: (Char) -> Unit): Modifier {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    return focusRequester(focus).onKeyEvent { event ->
        if (event.type != KeyEventType.KeyDown) return@onKeyEvent false
        when (event.key) {
            Key.Enter, Key.NumPadEnter -> onEnter()
            Key.Spacebar -> onSpace()
            Key.Backspace -> onDelete()
            else -> {
                val char = event.utf16CodePoint.toChar().uppercaseChar()
                if (char !in ALL) return@onKeyEvent false
                onChar(char)
            }
        }
        true
    }.focusable()
}

@Composable
fun SilentButton(study: Studying) = IconButton({ study.tune { it.copy(silent = !it.silent) } }) {
    if (study.sound.silent) Symbol(R.drawable.ic_volume_off, "Turn sound on")
    else Symbol(R.drawable.ic_volume_up, "Turn silent mode on")
}

/** Fills the screen. The bar has a way out, how far along it is, and silent mode. */
@Composable
fun ActivityFrame(
    study: Studying,
    onExit: () -> Unit,
    modifier: Modifier = Modifier,
    done: Pair<Int, Int>? = null,
    wrong: Boolean = false,
    wide: Boolean = false,
    middle: @Composable RowScope.() -> Unit = { Spacer(Modifier.weight(1f)) },
    content: @Composable ColumnScope.() -> Unit,
) = Surface(Modifier.fillMaxSize()) {
    Box(Modifier.fillMaxSize().safeDrawingPadding(), Alignment.TopCenter) {
        Column(modifier.widthIn(max = if (wide) 1040.dp else 720.dp).fillMaxSize().padding(bottom = 16.dp)) {
            Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onExit) { Symbol(R.drawable.ic_close, "Exit") }
                if (done == null) middle() else {
                    val colors = MaterialTheme.colorScheme
                    LinearProgressIndicator(
                        { done.first.toFloat() / done.second },
                        Modifier.weight(1f).padding(horizontal = 8.dp),
                        color = if (wrong) colors.error else colors.primary,
                    )
                    Text(
                        "${done.first}/${done.second}",
                        Modifier.width(52.dp),
                        color = colors.onSurfaceVariant,
                        textAlign = TextAlign.End,
                    )
                }
                SilentButton(study)
            }
            Column(Modifier.weight(1f).padding(horizontal = 16.dp), content = content)
        }
    }
}

/** The middle of an activity. Scrolls where there is little room, such as with large text. */
@Composable
fun ColumnScope.Stage(content: @Composable ColumnScope.() -> Unit) = Column(
    Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()),
    Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
    Alignment.CenterHorizontally,
    content,
)

@Composable
fun ListenButton(onClick: () -> Unit) = FilledTonalIconButton(onClick, Modifier.size(112.dp)) {
    Symbol(R.drawable.ic_volume_up_fill, "Replay", Modifier.size(48.dp))
}

/** Before an activity: what it is, scores so far and settings. */
@Composable
fun ColumnScope.StartPage(
    title: String,
    text: String,
    stats: List<Pair<String, String>>,
    start: String = "Start",
    onStart: () -> Unit,
    extra: @Composable () -> Unit = {},
    options: @Composable () -> Unit = {},
    settings: @Composable ColumnScope.() -> Unit = {},
) {
    Column(
        Modifier.weight(1f).widthIn(max = 480.dp).fillMaxWidth().align(Alignment.CenterHorizontally)
            .verticalScroll(rememberScrollState()).padding(top = 24.dp),
        Arrangement.spacedBy(24.dp),
        Alignment.CenterHorizontally,
    ) {
        Text(title, style = MaterialTheme.typography.headlineMedium)
        options()
        Text(text, textAlign = TextAlign.Center)
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
            for ((label, value) in stats) Surface(
                Modifier.weight(1f).semantics(mergeDescendants = true) {},
                MaterialTheme.shapes.large,
                MaterialTheme.colorScheme.secondaryContainer,
            ) {
                Column(Modifier.padding(12.dp, 10.dp)) {
                    Text(label, style = MaterialTheme.typography.bodySmall, maxLines = 1)
                    Text(value, style = MaterialTheme.typography.headlineSmall)
                }
            }
        }
        Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(16.dp), content = settings)
    }
    Buttons(Modifier.padding(top = 12.dp)) {
        extra()
        Button(onStart) { Text(start) }
    }
}

@Composable
fun Buttons(modifier: Modifier = Modifier, content: @Composable () -> Unit) = FlowRow(
    modifier.fillMaxWidth(),
    Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
    Arrangement.spacedBy(4.dp),
) { content() }

/** Speed of the Morse that is played, with or without Farnsworth spacing. */
@Composable
fun SpeedSettings(study: Studying) {
    val (wpm, overall) = study.sound
    // With Farnsworth spacing the overall speed stays below the character speed. Without it they are the same.
    val farnsworth = overall < wpm
    SwitchRow("Farnsworth spacing", "Plays characters at full speed with longer gaps between them.", farnsworth) { on ->
        study.tune { it.copy(effectiveWpm = if (on) min(10, (wpm / 2f).roundToInt()) else wpm) }
    }
    NumberSlider(if (farnsworth) "Character speed" else "Speed", "WPM", wpm, 10..40, 1) { x ->
        study.tune { it.copy(wpm = x, effectiveWpm = if (farnsworth) min(it.effectiveWpm, x - 1) else x) }
    }
    if (farnsworth) NumberSlider("Overall speed", "WPM", overall, 5..wpm - 1, 1) { x -> study.tune { it.copy(effectiveWpm = x) } }
}

@Composable
fun Missed(items: List<String>) {
    if (items.isNotEmpty()) Hint("Missed: ${items.joinToString(if (items.all { it.length == 1 }) " " else ", ")}")
}

/** Keeps its place while there is nothing to say. */
@Composable
fun Mistake(text: String?) =
    Text(text ?: "", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)


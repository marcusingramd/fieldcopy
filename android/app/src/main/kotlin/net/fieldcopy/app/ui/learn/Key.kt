package net.fieldcopy.app.ui.learn

import android.content.res.Configuration
import android.os.SystemClock
import android.view.KeyEvent
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.nativeKeyCode
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.Placeholder
import androidx.compose.ui.text.PlaceholderVerticalAlign
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import net.fieldcopy.app.learn.Clock
import net.fieldcopy.app.learn.KeyBinding
import net.fieldcopy.app.learn.KeyType
import net.fieldcopy.app.learn.Keyed
import net.fieldcopy.app.learn.KeyedItem
import net.fieldcopy.app.learn.Keyer
import net.fieldcopy.app.learn.KeyingSettings
import net.fieldcopy.app.learn.Length
import net.fieldcopy.app.learn.Lever
import net.fieldcopy.app.learn.Mark
import net.fieldcopy.app.learn.Timing
import net.fieldcopy.app.learn.standardMarks
import net.fieldcopy.app.sound.LocalPlayer
import net.fieldcopy.app.sound.Tone
import net.fieldcopy.app.ui.Choice
import net.fieldcopy.app.ui.NumberSlider
import net.fieldcopy.app.ui.ValueSlider
import net.fieldcopy.app.ui.theme.mono
import net.fieldcopy.app.ui.theme.success

/** The key on the screen, and any that is connected. */
class Key {
    /** The signal so far, and whether a tone is on. */
    var code by mutableStateOf("")
    var on by mutableStateOf(false)
    var down by mutableStateOf(emptySet<Lever>())
        private set
    lateinit var keyer: Keyer
    var tone: Tone? = null

    fun press(lever: Lever) {
        if (tone == null) return
        down = down + lever
        keyer.press(lever)
    }

    fun release(lever: Lever) {
        down = down - lever
        keyer.release(lever)
    }

    fun reset() {
        down = emptySet()
        keyer.reset()
    }
}

private object Silence : Tone {
    override fun down(on: Boolean) {}
    override fun pulse(seconds: Double) {}
    override fun close() {}
}

private class ScopeClock(private val scope: CoroutineScope) : Clock {
    override val now get() = SystemClock.elapsedRealtimeNanos() / 1e9
    override fun after(seconds: Double, action: () -> Unit): () -> Unit {
        val job = scope.launch {
            delay((seconds * 1000).roundToInt().toLong())
            action()
        }
        return { job.cancel() }
    }
}

@Composable
fun rememberClock(): Clock {
    val scope = rememberCoroutineScope()
    return remember { ScopeClock(scope) }
}

/** Works while [active], and tells [told] what was keyed. */
@Composable
fun rememberKey(study: Studying, active: Boolean, told: Keyed): Key {
    val player = LocalPlayer.current
    val clock = rememberClock()
    val settings by rememberUpdatedState(study.keying)
    val latest by rememberUpdatedState(told)
    val key = remember {
        Key().also { key ->
            key.keyer = Keyer(clock, { settings }, { key.tone ?: Silence }, object : Keyed {
                override fun onSignal(code: String, on: Boolean) {
                    key.code = code
                    key.on = on
                }
                override fun onChar(code: String, marks: List<Mark>) = latest.onChar(code, marks)
                override fun onWord() = latest.onWord()
                override fun onLength(kind: Length, seconds: Double) = latest.onLength(kind, seconds)
                override fun isUnfinished(code: String) = latest.isUnfinished(code)
            })
        }
    }
    DisposableEffect(active, study.sound) {
        if (active) key.tone = player.tone(study.sound)
        onDispose {
            key.reset()
            key.tone?.close()
            key.tone = null
        }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { key.reset() }
    return key
}

/** Keys of a keyboard, which text fields get first. */
@Composable
fun Modifier.keys(key: Key, settings: KeyingSettings, focus: FocusRequester = remember { FocusRequester() }): Modifier {
    LaunchedEffect(Unit) { focus.requestFocus() }
    return focusRequester(focus).onKeyEvent { event ->
        val lever = settings.levers.find { settings.binding(it).code == event.key.nativeKeyCode } ?: return@onKeyEvent false
        if (event.type == KeyEventType.KeyUp) key.release(lever) else if (event.nativeKeyEvent.repeatCount == 0) key.press(lever)
        true
    }.focusable()
}

@Composable
fun KeyPads(key: Key, type: KeyType, height: Dp = 128.dp) = Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
    for (lever in KeyingSettings(type = type).levers) {
        val colors = MaterialTheme.colorScheme
        val down = lever in key.down
        Surface(
            Modifier.weight(1f).height(height)
                .semantics {
                    role = Role.Button
                    onClick {
                        key.press(lever)
                        key.release(lever)
                        true
                    }
                }
                .pointerInput(lever) {
                    awaitEachGesture {
                        awaitFirstDown().consume()
                        key.press(lever)
                        try {
                            do {
                                val event = awaitPointerEvent()
                                event.changes.forEach { it.consume() }
                            } while (event.changes.any { it.pressed })
                        } finally {
                            key.release(lever)
                        }
                    }
                },
            if (down) MaterialTheme.shapes.medium else MaterialTheme.shapes.extraLarge,
            if (down) colors.primary else colors.secondaryContainer,
        ) {
            Box(contentAlignment = Alignment.Center) { Text(lever.label, style = MaterialTheme.typography.titleLarge) }
        }
    }
}

/** Key type, speed, and with a keyboard connected, which of its keys to use. */
@Composable
fun KeyOptions(study: Studying) {
    val keying = study.keying
    Choice("Key type", KeyType.entries.map { it to it.label }, keying.type) { x -> study.tuneKey { it.copy(type = x) } }
    if (LocalConfiguration.current.keyboard != Configuration.KEYBOARD_NOKEYS) {
        for (lever in keying.levers) KeyChoice(lever, keying.binding(lever)) { to -> study.tuneKey { it.bind(lever, to) } }
    }
    KeyingSpeed(study)
    ValueSlider("Dah length", "${keying.dahLength} dits", (keying.dahLength * 10).roundToInt(), 20..40, 1) { x ->
        study.tuneKey { it.copy(dahLength = x / 10.0) }
    }
}

@Composable
fun KeyingSpeed(study: Studying) =
    NumberSlider("Keying speed", "WPM", study.keying.wpm, 5..40, 1) { x -> study.tuneKey { it.copy(wpm = x) } }

private val RESERVED = setOf(
    KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_HOME, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_TAB,
    KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_MUTE, KeyEvent.KEYCODE_POWER,
)

private fun nameOf(event: KeyEvent): String {
    val shown = event.displayLabel
    if (event.keyCode != KeyEvent.KEYCODE_SPACE && !shown.isWhitespace() && !shown.isISOControl()) return "$shown"
    return KeyEvent.keyCodeToString(event.keyCode).removePrefix("KEYCODE_").split('_')
        .joinToString(" ") { it.lowercase().replaceFirstChar(Char::uppercase) }
}

@Composable
private fun KeyChoice(lever: Lever, now: KeyBinding, onChoose: (KeyBinding) -> Unit) {
    var waiting by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(waiting) { if (waiting) focus.requestFocus() }
    Row(
        Modifier.fillMaxWidth().focusRequester(focus).onPreviewKeyEvent { event ->
            if (!waiting || event.key.nativeKeyCode in RESERVED) return@onPreviewKeyEvent false
            // Once it is let go, so that it does not press anything here.
            if (event.type == KeyEventType.KeyUp) {
                if (event.key.nativeKeyCode != KeyEvent.KEYCODE_ESCAPE) onChoose(KeyBinding(event.key.nativeKeyCode, nameOf(event.nativeKeyEvent)))
                waiting = false
            }
            true
        }.focusable(waiting),
        Arrangement.SpaceBetween,
        Alignment.CenterVertically,
    ) {
        Text("${lever.label} on the keyboard", style = MaterialTheme.typography.bodyLarge)
        val size = Modifier.widthIn(min = 128.dp)
        if (waiting) Button({ waiting = false }, size) { Text("Press a key") }
        else FilledTonalButton({ waiting = true }, size) { Text(now.label) }
    }
}

/** Within this much of the standard counts as good. */
private const val TOLERANCE = 0.25

private fun ms(seconds: Double) = "${(seconds * 1000).roundToInt()} ms"

/** The user's timing beside the standard at the chosen speed. A [summary] leaves out the last character. */
@Composable
fun TimingPanel(timing: Timing, keying: KeyingSettings, kinds: List<Length>, summary: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    val dit = keying.ditLength
    val straight = keying.type == KeyType.Straight
    // The keyer times dits, dahs and the gaps inside letters for paddles.
    val rows = kinds.filter { straight || it == Length.Letter || it == Length.Word }
    val small = MaterialTheme.typography.bodySmall
    Surface(Modifier.widthIn(max = 480.dp).fillMaxWidth(), MaterialTheme.shapes.large, colors.surfaceContainer) {
        Column(Modifier.padding(16.dp, 12.dp), Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
                val speed = timing.wpm?.let { "${it.roundToInt()} WPM (${(it * 5).roundToInt()} CPM)" } ?: "–"
                Text("Your speed: $speed", style = MaterialTheme.typography.labelMedium)
                Text("Set to ${keying.wpm} WPM", color = colors.onSurfaceVariant, style = small)
            }
            if (straight && !summary && timing.code.isNotEmpty()) {
                val standard = standardMarks(timing.code, dit)
                val width = maxOf(standard.last().run { start + length }, timing.marks.last().run { start + length }, dit * 9)
                Column(Modifier.clearAndSetSemantics {}, Arrangement.spacedBy(4.dp)) {
                    Strip("You", timing.marks, width, colors.primary)
                    Strip("Standard", standard, width, colors.onSurfaceVariant)
                }
            }
            if (rows.isNotEmpty()) Column {
                Cells("Timing", "You", "Standard", "", colors.onSurfaceVariant, colors.onSurfaceVariant)
                for (kind in rows) {
                    val yours = timing.typical(kind)
                    val target = kind.dits * dit
                    val verdict = when {
                        yours == null -> ""
                        yours / target > 1 + TOLERANCE -> "Too long"
                        // The same factor either way.
                        yours / target < 1 / (1 + TOLERANCE) -> "Too short"
                        else -> "Good"
                    }
                    Cells(
                        kind.label,
                        yours?.let(::ms) ?: "–",
                        ms(target),
                        verdict,
                        colors.onSurface,
                        if (verdict == "Good") colors.success else colors.error,
                    )
                }
            }
        }
    }
}

@Composable
private fun Cells(name: String, yours: String, standard: String, verdict: String, color: Color, last: Color) =
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}.padding(vertical = 1.dp)) {
        val style = MaterialTheme.typography.bodySmall
        Text(name, Modifier.weight(1.4f), color, style = style)
        Text(yours, Modifier.weight(1f), color, style = style, textAlign = TextAlign.End)
        Text(standard, Modifier.weight(1f), MaterialTheme.colorScheme.onSurfaceVariant, style = style, textAlign = TextAlign.End)
        Text(verdict, Modifier.weight(1f), last, style = style, textAlign = TextAlign.End)
    }

@Composable
private fun Strip(name: String, marks: List<Mark>, width: Double, color: Color) = Row(verticalAlignment = Alignment.CenterVertically) {
    Text(name, Modifier.width(64.dp), style = MaterialTheme.typography.bodySmall)
    Box(Modifier.weight(1f).height(10.dp).drawBehind {
        for (mark in marks) drawRoundRect(
            color,
            Offset((mark.start / width).toFloat() * size.width, 0f),
            Size((mark.length / width).toFloat() * size.width, size.height),
            CornerRadius(2.dp.toPx()),
        )
    })
}

/** Text with prosigns in another color, and signals that mean nothing drawn. */
@Composable
fun KeyedLine(items: List<KeyedItem>, modifier: Modifier = Modifier, style: TextStyle = TextStyle.Default) {
    val colors = MaterialTheme.colorScheme
    val text = buildAnnotatedString {
        for (item in items) when (item) {
            is KeyedItem.Char -> append(item.char)
            is KeyedItem.Prosign -> appendInlineContent(item.code.id, item.code.id)
            is KeyedItem.Unknown -> appendInlineContent(item.code, "�")
        }
    }
    val prosigns = items.filterIsInstance<KeyedItem.Prosign>().map { it.code.id }.distinct().associateWith { id ->
        InlineTextContent(Placeholder((id.length * 0.62 - 0.6).em, 1.3.em, PlaceholderVerticalAlign.TextCenter)) {
            Box(Modifier.fillMaxSize(), Alignment.Center) {
                CompositionLocalProvider(LocalContentColor provides colors.primary) { CodeText(id, style = style) }
            }
        }
    }
    val unknown = items.filterIsInstance<KeyedItem.Unknown>().map { it.code }.distinct().associateWith { code ->
        val dits = code.sumOf { (if (it == '-') 4 else 2).toInt() } + 3
        InlineTextContent(Placeholder((dits * 5).sp, 16.sp, PlaceholderVerticalAlign.TextCenter)) {
            Box(Modifier.fillMaxSize(), Alignment.Center) { Dashes(code, 5.dp, color = colors.error) }
        }
    }
    Text(text, modifier, style = style.copy(fontFamily = mono), inlineContent = prosigns + unknown)
}

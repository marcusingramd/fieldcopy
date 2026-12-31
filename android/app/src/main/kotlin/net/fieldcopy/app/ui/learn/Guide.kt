package net.fieldcopy.app.ui.learn

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.clickable
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import net.fieldcopy.app.R
import net.fieldcopy.app.learn.Order
import net.fieldcopy.app.learn.codeOf
import net.fieldcopy.app.sound.LocalPlayer
import net.fieldcopy.app.sound.SoundSettings
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.Symbol

/** Opens and closes. */
@Composable
fun Fold(title: String, content: @Composable ColumnScope.() -> Unit) {
    var open by rememberSaveable { mutableStateOf(false) }
    Surface(Modifier.fillMaxWidth(), MaterialTheme.shapes.large, MaterialTheme.colorScheme.surfaceContainer) {
        Column {
            Row(
                Modifier.fillMaxWidth().clickable(onClickLabel = if (open) "Close" else "Open") { open = !open }.padding(16.dp),
                Arrangement.SpaceBetween,
                Alignment.CenterVertically,
            ) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                Symbol(R.drawable.ic_arrow_drop_down, null, Modifier.rotate(if (open) 180f else 0f))
            }
            AnimatedVisibility(open) {
                Column(Modifier.padding(16.dp, 0.dp, 16.dp, 16.dp), Arrangement.spacedBy(16.dp), content = content)
            }
        }
    }
}

/** A word drawn to scale. [units] is the width of it all in dits, to draw two words to the same scale. */
@Composable
private fun Timing(word: String, units: Int, between: Int = 3, lengths: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    val small = MaterialTheme.typography.labelMedium.copy(color = colors.onSurfaceVariant)
    val measure = rememberTextMeasurer()
    Canvas(
        Modifier.fillMaxWidth().height(if (lengths) 60.dp else 36.dp)
            .semantics { contentDescription = "$word in Morse code, drawn to scale" },
    ) {
        val unit = size.width / units
        val top = if (lengths) 22.dp.toPx() else 0f
        val high = 12.dp.toPx()
        var at = 0
        fun label(text: String, middle: Float, y: Float) {
            val drawn = measure.measure(text, small)
            drawText(drawn, topLeft = Offset(middle - drawn.size.width / 2, y))
        }
        word.forEachIndexed { i, char ->
            if (i > 0) {
                if (lengths) label("$between", (at + between / 2f) * unit, 0f)
                at += between
            }
            val first = at
            codeOf(char).forEachIndexed { j, symbol ->
                if (j > 0) {
                    if (lengths) label("1", (at + 0.5f) * unit, 0f)
                    at++
                }
                val long = if (symbol == '-') 3 else 1
                drawRoundRect(colors.primary, Offset(at * unit, top), Size(long * unit, high), CornerRadius(high / 2))
                if (lengths) label("$long", (at + long / 2f) * unit, 0f)
                at += long
            }
            label("$char", (first + at) / 2f * unit, top + high + 4.dp.toPx())
        }
    }
}

@Composable
private fun Panel(content: @Composable ColumnScope.() -> Unit) =
    Surface(Modifier.fillMaxWidth(), MaterialTheme.shapes.medium, MaterialTheme.colorScheme.surfaceContainerHighest) {
        Column(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp), content = content)
    }

@Composable
private fun PlayButton(text: String, sound: SoundSettings) {
    val player = LocalPlayer.current
    if (!sound.silent) FilledTonalButton({ player.play(text, sound) }) { Text("Play") }
}

private fun units(word: String, between: Int) =
    word.sumOf { char -> codeOf(char).sumOf { (if (it == '-') 4 else 2).toInt() } - 1 } + (word.length - 1) * between

@Composable
fun HowItWorks(sound: SoundSettings) {
    val normal = sound.copy(effectiveWpm = sound.wpm)
    Text(
        "Morse code is a way of sending letters, numbers and punctuation as short and long signals. The short ones are " +
            "called dits and the long ones are called dahs. It was developed for the telegraph in the 1840s, and " +
            "amateur radio operators still use it today.",
    )
    Text(
        "Everything is timed in dits. A dah is as long as 3 dits. You leave a gap of 1 dit between the signals in a " +
            "letter, 3 between letters and 7 between words.",
    )
    Panel {
        Timing("TEA", units("TEA", 3), lengths = true)
        PlayButton("TEA", normal)
    }
    Text(
        "Speed is given in words per minute (WPM), using PARIS as the standard word. It takes 50 dits to send, including " +
            "the gap after it. At 20 WPM, you would send it 20 times in a minute.",
    )
    Panel {
        Timing("PARIS", units("PARIS", 3))
        PlayButton("PARIS", normal)
    }
}

/** Farnsworth spacing, the two orders and silent mode. */
@Composable
fun HowToLearn(sound: SoundSettings) {
    // At the default speeds, the gap between letters works out at about 11 dits.
    val wide = units("TEA", 11)
    Text(
        "Try to learn the sound of each character instead of counting dits and dahs. The app uses the Farnsworth method " +
            "to help with this. Each character is played at full speed, but the gaps between characters are longer, so " +
            "you have time to think.",
    )
    Panel {
        Text("Normal spacing", style = MaterialTheme.typography.titleSmall)
        Timing("TEA", wide)
        PlayButton("TEA TEA", sound.copy(wpm = 20, effectiveWpm = 20))
    }
    Panel {
        Text("Farnsworth spacing", style = MaterialTheme.typography.titleSmall)
        Timing("TEA", wide, 11)
        PlayButton("TEA TEA", sound.copy(wpm = 20, effectiveWpm = 10))
    }
    Text(
        "As you improve, shorten the gaps until the spacing is normal. Word copy offers to do this after a good round, " +
            "and Speed does it as you play. You can also set both speeds in Settings.",
    )
    Text(
        "There are two ways to work through the characters. Simple to complex starts with the shortest ones. Koch is a " +
            "well-known teaching order that starts with K and M. You can switch between them at any time and keep your " +
            "progress.",
    )
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        for (order in Order.entries) Surface(
            Modifier.weight(1f),
            MaterialTheme.shapes.medium,
            MaterialTheme.colorScheme.surfaceContainerHighest,
        ) {
            Column(Modifier.padding(12.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
                Hint(order.label)
                Text(order.levels.joinToString("").take(5).toList().joinToString(" "), style = MaterialTheme.typography.titleLarge)
            }
        }
    }
    Text(
        "If you can't use sound, turn on silent mode with the speaker button. The signals are shown on screen instead, " +
            "but your answers won't count towards mastery or best scores.",
    )
}

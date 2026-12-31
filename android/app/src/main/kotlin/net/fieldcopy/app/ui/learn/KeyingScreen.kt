package net.fieldcopy.app.ui.learn

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.max
import kotlinx.coroutines.delay
import net.fieldcopy.app.learn.CopyKind
import net.fieldcopy.app.learn.KeyedItem
import net.fieldcopy.app.learn.KeyingMode
import net.fieldcopy.app.learn.KeyingRound
import net.fieldcopy.app.learn.Points
import net.fieldcopy.app.learn.charOf
import net.fieldcopy.app.learn.charactersIn
import net.fieldcopy.app.learn.codeOf
import net.fieldcopy.app.learn.findProsign
import net.fieldcopy.app.ui.Chips
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.theme.success

private fun Points.of(mode: KeyingMode) = if (mode == KeyingMode.Words) keyedWords else keyedCharacters

@Composable
fun KeyingScreen(study: Studying, onExit: () -> Unit) {
    var mode by remember { mutableStateOf(KeyingMode.Characters) }
    var current by remember { mutableStateOf<KeyingRound?>(null) }
    val keying by rememberUpdatedState(study.keying)
    val start = { current = KeyingRound(mode, study.progress, { keying }) }

    val round = current
    if (round == null) return ActivityFrame(study, onExit) {
        val points = study.progress.points
        StartPage(
            "Keying",
            mode.text,
            listOf(
                "Best characters" to scoreText(points.keyedCharacters),
                "Best words" to scoreText(points.keyedWords),
                "Characters" to "${if (mode == KeyingMode.Words) charactersIn(study.progress, CopyKind.Words) else study.progress.known().size}",
            ),
            onStart = start,
            options = { Chips(KeyingMode.entries, mode, KeyingMode::label) { mode = it } },
        ) { KeyOptions(study) }
    }

    LaunchedEffect(round, round.over) {
        if (round.over) study.learn { progress ->
            val before = progress.points
            val best = max(before.of(round.mode), round.points)
            progress.copy(points = if (round.mode == KeyingMode.Words) before.copy(keyedWords = best) else before.copy(keyedCharacters = best))
        }
    }
    LaunchedEffect(round, round.complete) {
        if (!round.complete) return@LaunchedEffect
        delay(500)
        round.advance()
    }
    val key = rememberKey(study, !round.over, round)
    if (round.over) return ActivityFrame(study, onExit) {
        Stage {
            Text("${round.points}", style = bigStyle)
            Text("Points", style = MaterialTheme.typography.titleLarge)
            Hint("${round.percent}% correct, ${round.characters} characters, ${keying.wpm} WPM")
            Hint("Best ${max(round.points, study.progress.points.of(round.mode))}")
            Missed(round.missed)
            TimingPanel(round.timing, keying, round.mode.measured, summary = true)
            Buttons {
                FilledTonalButton({ current = null }) { Text("Change") }
                Button(start) { Text("Play again") }
            }
        }
    }

    val free = round.mode == KeyingMode.Free
    ActivityFrame(study, onExit, Modifier.keys(key, keying), if (free) null else round.index to round.prompts.size, round.mistake != null) {
        Stage {
            if (free) KeyedLine(
                round.items,
                Modifier.fillMaxWidth().heightIn(min = 88.dp).semantics { liveRegion = LiveRegionMode.Polite },
                MaterialTheme.typography.headlineMedium.copy(textAlign = TextAlign.Center, lineHeight = 44.sp),
            ) else Prompt(round)
            Box(Modifier.heightIn(min = 28.dp), Alignment.Center) { Dashes(key.code, 9.dp) }
            Row(Modifier.heightIn(min = 48.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                if (free) FreeNote(round) else MistakeNote(round)
            }
            TimingPanel(round.timing, keying, round.mode.measured)
        }
        KeyPads(key, keying.type)
    }
}

@Composable
private fun Prompt(round: KeyingRound) {
    val colors = MaterialTheme.colorScheme
    val prompt = round.prompt ?: return
    val text = buildAnnotatedString {
        prompt.forEachIndexed { i, char ->
            val color = when {
                i < round.letter -> colors.success
                i > round.letter -> colors.onSurface.copy(alpha = 0.38f)
                round.mistake != null -> colors.error
                else -> colors.onSurface
            }
            withStyle(SpanStyle(color)) { append(char) }
        }
    }
    val size = if (prompt.length > 5) 44.sp else 64.sp
    Text(text, fontSize = size, lineHeight = 80.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
}

@Composable
private fun MistakeNote(round: KeyingRound) {
    val mistake = round.mistake ?: return
    val target = round.prompt?.getOrNull(round.letter) ?: return
    val char = charOf(mistake)
    val prosign = findProsign(mistake)
    CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.error) {
        Text(if (char != null) "You keyed $char" else if (prosign != null) "You keyed" else "Not a character")
        if (char == null && prosign != null) CodeText(prosign.id)
    }
    Text("$target is")
    Dashes(codeOf(target), 6.dp)
}

/** What the last signal was, if it was not a plain character. */
@Composable
internal fun FreeNote(round: KeyingRound) {
    when (val last = round.items.lastOrNull { it != KeyedItem.Char(' ') }) {
        is KeyedItem.Prosign -> {
            CodeText(last.code.id)
            Text(last.code.meaning, Modifier.widthIn(max = 200.dp))
        }
        is KeyedItem.Unknown -> Text("Not a character or prosign", color = MaterialTheme.colorScheme.error)
        else -> {}
    }
    if (round.items.isNotEmpty()) TextButton(round::clear) { Text("Clear") }
}

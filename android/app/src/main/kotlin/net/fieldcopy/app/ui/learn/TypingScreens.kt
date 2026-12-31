package net.fieldcopy.app.ui.learn

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import net.fieldcopy.app.R
import net.fieldcopy.app.learn.CopyKind
import net.fieldcopy.app.learn.CopyRound
import net.fieldcopy.app.learn.ROUND
import net.fieldcopy.app.learn.SPEEDS
import net.fieldcopy.app.learn.SPEED_ROUND
import net.fieldcopy.app.learn.SpeedRound
import net.fieldcopy.app.learn.Typing
import net.fieldcopy.app.learn.best
import net.fieldcopy.app.learn.BestSpeed
import net.fieldcopy.app.learn.betterSpeed
import net.fieldcopy.app.learn.canCopyCallsigns
import net.fieldcopy.app.learn.charactersIn
import net.fieldcopy.app.learn.codeOf
import net.fieldcopy.app.learn.compare
import net.fieldcopy.app.learn.startSpeed
import net.fieldcopy.app.sound.LocalPlayer
import net.fieldcopy.app.ui.Chips
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.NumberSlider
import net.fieldcopy.app.ui.Symbol
import net.fieldcopy.app.ui.theme.mono
import net.fieldcopy.app.ui.theme.success

fun scoreText(points: Int) = if (points == 0) "–" else "$points"

/** The word as it was typed, or once it was handed in, which of its characters were missed. */
@Composable
private fun ColumnScope.Word(round: Typing, shown: Boolean, listen: @Composable () -> Unit, next: @Composable () -> Unit) {
    val word = round.word ?: return
    val colors = MaterialTheme.colorScheme
    val copied = if (round.wrong) compare(word, round.typed) else null
    fun color(i: Int): Color? = if (round.correct) colors.success else if (copied?.get(i) == false) colors.error else null
    Stage {
        Box(Modifier.heightIn(min = 112.dp), Alignment.Center) {
            if (shown || round.submitted) FlowRow(
                horizontalArrangement = Arrangement.spacedBy(28.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                word.forEachIndexed { i, char -> Dashes(codeOf(char), 9.dp, color = color(i) ?: LocalContentColor.current) }
            } else listen()
        }
        Column(
            Modifier.semantics { liveRegion = LiveRegionMode.Polite }.width(280.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            val text = buildAnnotatedString {
                (if (round.submitted) word else round.typed).forEachIndexed { i, char ->
                    withStyle(SpanStyle(color(i).takeIf { round.submitted } ?: Color.Unspecified)) { append(char) }
                }
            }
            Text(text, fontFamily = mono, fontSize = 40.sp, lineHeight = 56.sp, maxLines = 1)
            HorizontalDivider(thickness = 2.dp, color = colors.outline)
        }
        Mistake(if (round.wrong && round.typed.isNotEmpty()) "You typed ${round.typed}" else null)
        Buttons(Modifier.heightIn(min = 48.dp)) { if (round.wrong) next() }
    }
}

@Composable
private fun Typed(pool: List<Char>, round: Typing, enter: String, onEnter: () -> Unit, canEnter: Boolean) {
    Keypad(pool, !round.submitted, onPress = round::add)
    Buttons(Modifier.padding(top = 12.dp)) {
        IconButton(round::remove, enabled = !round.submitted && round.typed.isNotEmpty()) { Symbol(R.drawable.ic_backspace, "Delete") }
        Button(onEnter, Modifier.widthIn(min = 112.dp), enabled = canEnter) { Text(enter) }
    }
}

@Composable
fun CopyScreen(study: Studying, onExit: () -> Unit) {
    val player = LocalPlayer.current
    val sound = study.sound
    var kind by remember { mutableStateOf(CopyKind.Words) }
    var current by remember { mutableStateOf<CopyRound?>(null) }
    val start = { current = CopyRound(kind, study.progress, sound.effectiveWpm) }
    DisposableEffect(Unit) { onDispose(player::stop) }

    val round = current
    if (round == null) return ActivityFrame(study, onExit, Modifier.keyboard(onEnter = start) {}) {
        val callsigns = canCopyCallsigns(study.progress)
        val points = study.progress.points
        StartPage(
            "Word copy",
            "${if (sound.silent) "Read" else "Listen to"} each ${kind.one}, type it, then press Enter." +
                if (callsigns) "" else " Learn a number to unlock callsigns.",
            listOf(
                "Best words" to scoreText(points.words),
                "Best callsigns" to scoreText(points.callsigns),
                "Characters" to "${charactersIn(study.progress, kind)}",
            ),
            onStart = start,
            options = { Chips(CopyKind.entries, kind, CopyKind::label, { it == CopyKind.Words || callsigns }) { kind = it } },
        ) { if (!sound.silent) SpeedSettings(study) }
    }

    val word = round.word
    val replay = { if (word != null) player.play(word, sound) }
    val hearAgain = {
        round.hearAgain()
        replay()
    }
    val submit = {
        round.submit(sound.silent)?.let { patch ->
            study.learn(patch)
            if (round.wrong) replay() else player.stop()
        }
        Unit
    }
    LaunchedEffect(round, round.index) {
        // Another prompt can have the same word, but never right after it.
        if (word != null) replay() else study.learn { progress ->
            val before = progress.points
            progress.copy(
                points = if (round.kind == CopyKind.Words) before.copy(words = best(before.words, round.points))
                else before.copy(callsigns = best(before.callsigns, round.points)),
            )
        }
    }
    LaunchedEffect(sound.silent, round.index) {
        if (sound.silent) {
            player.stop()
            round.shown()
        }
    }
    LaunchedEffect(round.correct) {
        if (!round.correct) return@LaunchedEffect
        delay(1000)
        round.advance()
    }
    if (word == null) return CopyResult(round, study, onExit, start) { current = null }

    val keys = Modifier.keyboard({ if (round.wrong) round.advance() else submit() }, { if (!round.correct) hearAgain() }, round::remove) {
        if (it in round.pool) round.add(it)
    }
    ActivityFrame(study, onExit, keys, round.results.size to ROUND) {
        Word(round, sound.silent, { ListenButton(hearAgain) }) {
            if (!sound.silent) FilledTonalButton(replay) { Text("Replay") }
            Button(round::advance) { Text("Continue") }
        }
        Typed(round.pool, round, "Enter", submit, !round.submitted && round.typed.isNotEmpty())
    }
}

@Composable
private fun CopyResult(round: CopyRound, study: Studying, onExit: () -> Unit, onAgain: () -> Unit, onChange: () -> Unit) =
    ActivityFrame(study, onExit, Modifier.keyboard(onEnter = onAgain) {}) {
        val sound = study.sound
        var shortened by remember { mutableStateOf(false) }
        Stage {
            if (round.results.all { it.read }) {
                Text("${round.right}/$ROUND", style = bigStyle)
                Hint("No points in silent mode")
            } else {
                val points = round.points.roundToInt()
                val before = study.progress.points
                Text("$points", style = bigStyle)
                Text("Points", style = MaterialTheme.typography.titleLarge)
                Hint("${round.right} of $ROUND ${round.kind.label.lowercase()}, ${round.characters} characters, ${round.wpm} WPM")
                Hint("Best ${max(points, if (round.kind == CopyKind.Words) before.words else before.callsigns)}")
            }
            Missed(round.results.filterNot { it.correct }.map { it.word })
            // Farnsworth: once words are copied well, bring the gaps closer to normal.
            val closer = min(sound.wpm, sound.effectiveWpm + 2)
            if (shortened) Hint("Overall speed is now ${sound.effectiveWpm} WPM.")
            else if (round.right >= 9 && sound.effectiveWpm < sound.wpm && !sound.silent) OutlinedButton({
                study.tune { it.copy(effectiveWpm = closer) }
                shortened = true
            }) { Text("Shorten the gaps (${sound.effectiveWpm} to $closer WPM)") }
            Buttons {
                FilledTonalButton(onChange) { Text("Change") }
                Button(onAgain) { Text("Play again") }
            }
        }
    }

@Composable
fun SpeedScreen(study: Studying, onExit: () -> Unit) {
    val player = LocalPlayer.current
    val sound = study.sound
    val best = study.progress.speed
    var current by remember { mutableStateOf<SpeedRound?>(null) }
    /** The starting speed, if changed from the suggested one. */
    var chosen by remember { mutableStateOf<Int?>(null) }
    val first = chosen ?: startSpeed(best.wpm, sound.effectiveWpm)
    val start = {
        if (sound.silent) study.tune { it.copy(silent = false) } else current = SpeedRound(study.progress, first)
    }
    DisposableEffect(Unit) { onDispose(player::stop) }
    // Speed can only be measured by ear, so silent mode ends the round.
    LaunchedEffect(sound.silent) {
        if (sound.silent) {
            player.stop()
            current = null
        }
    }

    val round = current
    if (round == null) return ActivityFrame(study, onExit, Modifier.keyboard(onEnter = start) {}) {
        StartPage(
            "Speed",
            if (sound.silent) "Speed practice needs sound."
            else "You hear each word once. Type it, then press Enter. Words get faster when you are right and slower " +
                "when you miss.",
            listOf(
                "Best WPM" to scoreText(best.wpm),
                "Usual WPM" to "${sound.effectiveWpm}",
                "Characters" to "${charactersIn(study.progress, CopyKind.Words)}",
            ),
            if (sound.silent) "Turn off silent mode" else "Start",
            start,
        ) { if (!sound.silent) NumberSlider("Starting speed", "WPM", first, SPEEDS, 1) { chosen = it } }
    }

    val word = round.word
    val hear = { if (word != null) player.play(word, sound.atSpeed(round.speed)) }
    val submit = {
        round.submit(false)?.let {
            player.stop()
            study.learn(it)
        }
        Unit
    }
    LaunchedEffect(round, round.index) {
        if (word != null) hear() else study.learn {
            it.copy(speed = betterSpeed(it.speed, BestSpeed(round.reached, round.characters)))
        }
    }
    LaunchedEffect(round.correct) {
        if (!round.correct) return@LaunchedEffect
        delay(900)
        round.advance()
    }
    if (word == null) return ActivityFrame(study, onExit, Modifier.keyboard(onEnter = start) {}) {
        val reached = round.reached
        val inUse = sound.effectiveWpm == reached
        Stage {
            Text("$reached", style = bigStyle)
            Text("WPM", style = MaterialTheme.typography.titleLarge)
            Hint("${round.answers.count { it }} of $SPEED_ROUND words, ${round.characters} characters")
            Hint("Best $best")
            OutlinedButton({ study.tune { it.atSpeed(reached) } }, enabled = !inUse) {
                Text(if (inUse) "Everything now plays at $reached WPM" else "Use $reached WPM everywhere")
            }
            Buttons {
                FilledTonalButton({ current = null }) { Text("Change") }
                Button(start) { Text("Play again") }
            }
        }
    }

    val keys = Modifier.keyboard({ if (round.wrong) round.advance() else submit() }, { if (round.wrong) hear() }, round::remove) {
        if (it in round.pool) round.add(it)
    }
    ActivityFrame(study, onExit, keys, round.answers.size to SPEED_ROUND) {
        Text(
            "${round.speed} WPM",
            Modifier.fillMaxWidth().padding(top = 8.dp).align(Alignment.CenterHorizontally),
            style = MaterialTheme.typography.titleLarge,
            textAlign = TextAlign.Center,
        )
        Word(round, false, { Symbol(R.drawable.ic_volume_up_fill, null, Modifier.heightIn(min = 56.dp).width(56.dp)) }) {
            FilledTonalButton(hear) { Text("Replay") }
            Button(round::advance) { Text("Continue") }
        }
        Typed(round.pool, round, if (round.typed.isEmpty() && !round.submitted) "Skip" else "Enter", submit, !round.submitted)
    }
}

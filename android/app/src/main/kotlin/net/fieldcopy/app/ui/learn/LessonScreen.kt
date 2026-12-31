package net.fieldcopy.app.ui.learn

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import net.fieldcopy.app.learn.Lesson
import net.fieldcopy.app.learn.Progress
import net.fieldcopy.app.learn.Track
import net.fieldcopy.app.sound.LocalPlayer
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.theme.success

/** A level: new characters or codes are shown first, then asked for by ear. */
@Composable
fun LessonScreen(lesson: Lesson, study: Studying, onExit: () -> Unit, onAgain: () -> Unit, onNext: () -> Unit) {
    val player = LocalPlayer.current
    val silent = study.sound.silent
    val step = lesson.step
    val replay = { if (step != null) player.play(step.id, study.sound) }
    fun respond(answer: String) {
        val patch = lesson.respond(answer, silent) ?: return
        study.learn(patch)
        if (lesson.wrong) replay() else if (lesson.track != Track.Codes) player.stop()
    }
    LaunchedEffect(lesson, lesson.index) {
        if (step != null) replay()
        else study.learn { it.scored(lesson.track, lesson.level, lesson.score) }
    }
    LaunchedEffect(silent) { if (silent) player.stop() }
    DisposableEffect(lesson) { onDispose(player::stop) }
    LaunchedEffect(lesson.correct) {
        if (!lesson.correct) return@LaunchedEffect
        // Meanings take longer to read than a letter.
        delay(if (lesson.track == Track.Codes) 1300 else 700)
        lesson.advance()
    }
    if (step == null) return Result(lesson, study, onExit, onAgain, onNext)

    val waiting = step.teach || lesson.wrong
    val keys = Modifier.keyboard(onEnter = { if (waiting) lesson.advance() }, onSpace = { if (!lesson.correct) replay() }) { char ->
        val choice = step.choices.getOrNull(char - '1')
        if (choice != null) respond(choice) else if (char in lesson.pool) respond("$char")
    }
    ActivityFrame(study, onExit, keys, lesson.position to lesson.total, lesson.wrong) {
        val reveal = step.teach || lesson.answer != null
        val color = if (lesson.correct) MaterialTheme.colorScheme.success else LocalContentColor.current
        val codes = lesson.track == Track.Codes
        Stage {
            CompositionLocalProvider(LocalContentColor provides color) {
                Column(
                    Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    Arrangement.spacedBy(16.dp),
                    Alignment.CenterHorizontally,
                ) {
                    Box(Modifier.height(112.dp), Alignment.Center) {
                        when {
                            reveal && codes -> CodeText(step.id, style = bigStyle.copy(fontSize = 72.sp))
                            reveal -> Text(step.id, style = bigStyle)
                            silent -> Signals(step.id, if (codes) 10.dp else 14.dp)
                            else -> ListenButton(replay)
                        }
                    }
                    Box(Modifier.heightIn(min = 14.dp)) { if (reveal) Signals(step.id, if (codes) 8.dp else 14.dp) }
                }
            }
            if (codes) Text(
                if (reveal) step.answer else "",
                Modifier.heightIn(min = 28.dp),
                style = MaterialTheme.typography.titleLarge,
                textAlign = TextAlign.Center,
            )
            Mistake(if (lesson.wrong) "You chose${if (codes) ":" else ""} ${lesson.answer}" else null)
            Buttons(Modifier.heightIn(min = 48.dp)) {
                if (waiting) {
                    if (!silent) FilledTonalButton(replay) { Text("Replay") }
                    Button(lesson::advance) { Text(if (step.teach) "Next" else "Continue") }
                }
            }
        }
        if (codes) Choices(step.choices, lesson.answer == null, ::respond)
        // Holds its place while a character is taught.
        else if (step.teach) Box(Modifier.height(60.dp))
        else Keypad(lesson.pool, lesson.answer == null) { respond("$it") }
    }
}

@Composable
private fun Choices(choices: List<String>, enabled: Boolean, onChoose: (String) -> Unit) =
    Column(Modifier.fillMaxWidth().heightIn(min = 136.dp), Arrangement.spacedBy(8.dp)) {
        for (row in choices.chunked(2)) Row(Modifier.height(64.dp), Arrangement.spacedBy(8.dp)) {
            for (choice in row) FilledTonalButton(
                { if (enabled) onChoose(choice) },
                Modifier.weight(1f).fillMaxHeight(),
                shape = MaterialTheme.shapes.large,
            ) { Text(choice, textAlign = TextAlign.Center) }
        }
    }

@Composable
private fun Result(lesson: Lesson, study: Studying, onExit: () -> Unit, onAgain: () -> Unit, onNext: () -> Unit) {
    val keys = Modifier.keyboard(onEnter = if (lesson.hasNext) onNext else onAgain) {}
    ActivityFrame(study, onExit, keys) {
        Stage {
            Text("${(lesson.score * 100).roundToInt()}%", style = bigStyle)
            Text(
                if (lesson.passed) "${lesson.name} passed" else "${(Progress.PASS * 100).roundToInt()}% to pass",
                style = MaterialTheme.typography.titleLarge,
            )
            if (lesson.missed.isNotEmpty()) {
                if (lesson.track == Track.Codes) Row(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(12.dp)) {
                    Hint("Missed:")
                    for (id in lesson.missed.take(6)) CodeText(id, style = MaterialTheme.typography.bodyMedium)
                } else Missed(lesson.missed)
            }
            Buttons {
                val again = if (lesson.passed) "Repeat" else "Try again"
                if (lesson.hasNext) {
                    FilledTonalButton(onAgain) { Text(again) }
                    Button(onNext) { Text("Next level") }
                } else Button(onAgain) { Text(again) }
            }
        }
    }
}

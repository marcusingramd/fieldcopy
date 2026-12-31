package net.fieldcopy.app.ui.learn

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import net.fieldcopy.app.R
import net.fieldcopy.app.learn.Falling
import net.fieldcopy.app.learn.FallingGame
import net.fieldcopy.app.learn.best
import net.fieldcopy.app.learn.codeOf
import net.fieldcopy.app.sound.LocalPlayer
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.Symbol
import net.fieldcopy.app.ui.theme.success

@Composable
fun FallingScreen(study: Studying, onExit: () -> Unit) {
    val player = LocalPlayer.current
    val latest by rememberUpdatedState(study)
    var current by remember { mutableStateOf<FallingGame?>(null) }
    var paused by remember { mutableStateOf(false) }
    /** The signal that is playing. */
    var playing by remember { mutableStateOf<Int?>(null) }
    val quiet = {
        player.stop()
        playing = null
    }
    fun hear(signal: Falling) {
        if (latest.sound.silent) return
        playing = signal.id
        player.play("${signal.char}", latest.sound) { playing = null }
    }
    val start = {
        paused = false
        current = FallingGame({ latest.progress }, { latest.sound }, { latest.learn(it) }, ::hear)
    }
    val pause = {
        quiet()
        paused = true
    }
    DisposableEffect(Unit) { onDispose(player::stop) }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { if (current != null) pause() }

    val game = current
    if (game == null) return ActivityFrame(study, onExit, Modifier.keyboard(onEnter = start) {}) {
        val silent = study.sound.silent
        StartPage(
            "Falling signals",
            "Type each character before its signal reaches the bottom. You lose a life if you miss one or press the " +
                "wrong key." + if (silent) "" else " Tap a signal to hear it again.",
            listOf(
                "Best score" to scoreText(study.progress.points.falling),
                "Characters" to "${study.progress.known().size}",
                "Mastered" to "${study.progress.mastered}",
            ),
            onStart = start,
        ) { if (!silent) SpeedSettings(study) }
    }

    LaunchedEffect(game.over) {
        if (!game.over) return@LaunchedEffect
        quiet()
        latest.learn { it.copy(points = it.points.copy(falling = best(it.points.falling, game.points))) }
    }
    if (game.over) return ActivityFrame(study, onExit, Modifier.keyboard(onEnter = start) {}) {
        val points = game.points.roundToInt()
        Stage {
            if (points == 0 && study.sound.silent) {
                Text("${game.caught}", style = bigStyle)
                Text("Caught", style = MaterialTheme.typography.titleLarge)
                Hint("No points in silent mode")
            } else {
                Text("$points", style = bigStyle)
                Text("Points", style = MaterialTheme.typography.titleLarge)
                Hint("${game.caught} caught, ${game.pool.size} characters, ${study.sound.effectiveWpm} WPM")
                Hint("Best ${max(points, study.progress.points.falling)}")
            }
            Missed(game.missed.map { "$it" })
            Buttons {
                FilledTonalButton({ current = null }) { Text("Change") }
                Button(start) { Text("Play again") }
            }
        }
    }

    LaunchedEffect(game, paused) {
        if (paused) return@LaunchedEffect
        var last = withFrameNanos { it }
        while (!game.over) withFrameNanos { now ->
            game.tick(min((now - last) / 1e9, 0.05))
            last = now
        }
    }
    fun respond(char: Char) {
        val hit = game.respond(char)
        if (hit != null && hit.id == playing) quiet()
    }
    val keys = Modifier.keyboard(
        onEnter = { paused = false },
        onSpace = { if (!paused) game.lowest()?.let(::hear) },
    ) { if (!paused && it in game.pool) respond(it) }
    ActivityFrame(
        study,
        onExit,
        keys,
        middle = {
            Row(Modifier.weight(1f), Arrangement.spacedBy(24.dp, Alignment.CenterHorizontally)) {
                Text(if (study.sound.silent) "Caught ${game.caught}" else "Score ${game.points.roundToInt()}")
                Text("Lives ${game.lives}", color = if (game.hurt) MaterialTheme.colorScheme.error else Color.Unspecified)
            }
            if (!paused) IconButton(pause) { Symbol(R.drawable.ic_pause_fill, "Pause") }
        },
    ) {
        if (paused) Stage {
            Text("Paused", style = MaterialTheme.typography.headlineMedium)
            Button({ paused = false }) { Text("Resume") }
        } else {
            Field(game, study.sound.silent, playing, ::hear, Modifier.weight(1f))
            Spacer(Modifier.height(12.dp))
            Keypad(game.pool, true, onPress = ::respond)
        }
    }
}

@Composable
private fun Field(game: FallingGame, silent: Boolean, playing: Int?, onHear: (Falling) -> Unit, modifier: Modifier) {
    val colors = MaterialTheme.colorScheme
    Surface(modifier.fillMaxWidth(), MaterialTheme.shapes.large, colors.surfaceContainer) {
        BoxWithConstraints(Modifier.clipToBounds()) {
            for (signal in game.signals) {
                val falling = signal.state == Falling.State.Falling
                val color = when {
                    signal.state == Falling.State.Caught -> colors.success
                    signal.state == Falling.State.Landed -> colors.error
                    signal.id == playing -> colors.primary
                    else -> colors.onSurface
                }
                Surface(
                    { if (falling) onHear(signal) },
                    Modifier
                        // Its own size counts, so that it stays inside at both ends.
                        .layout { measurable, room ->
                            val it = measurable.measure(room.copy(minWidth = 0, minHeight = 0))
                            layout(room.maxWidth, room.maxHeight) {
                                it.place(((room.maxWidth - it.width) * signal.x).toInt(), ((room.maxHeight - it.height) * signal.y).toInt())
                            }
                        }
                        .semantics { contentDescription = if (falling) "Signal" else "${signal.char}" },
                    shape = MaterialTheme.shapes.large,
                    color = colors.surfaceContainerLowest,
                    contentColor = color,
                    border = BorderStroke(if (color == colors.onSurface) 1.dp else 2.dp, if (color == colors.onSurface) colors.outline else color),
                ) {
                    Row(
                        Modifier.height(48.dp).widthIn(min = 64.dp).padding(horizontal = 14.dp),
                        Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
                        Alignment.CenterVertically,
                    ) {
                        if (!falling) Text("${signal.char}", style = MaterialTheme.typography.titleLarge)
                        if (silent || !falling) Dashes(codeOf(signal.char), 6.dp)
                        else Symbol(R.drawable.ic_volume_up_fill)
                    }
                }
            }
        }
    }
    HorizontalDivider(thickness = 2.dp, color = if (game.hurt) colors.error else colors.outline)
}

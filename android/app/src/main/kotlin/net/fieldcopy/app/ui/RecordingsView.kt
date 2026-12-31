package net.fieldcopy.app.ui

import android.media.MediaPlayer
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconToggleButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.io.IOException
import net.fieldcopy.app.R
import net.fieldcopy.app.decoder.Passage
import net.fieldcopy.app.decoder.Recording
import net.fieldcopy.app.ui.theme.copyStyle

interface RecordingActions {
    /** Splits it into passages, to be corrected. */
    fun split(recording: Recording)
    fun correct(id: Long, passages: List<Passage>)
    fun share(recording: Recording)
    fun save(recording: Recording)
    fun delete(recording: Recording)
}

fun clock(seconds: Int) = "%d:%02d".format(seconds / 60, seconds % 60)

/** Plays one recording at a time. */
private class Playback {
    var id by mutableStateOf<Long?>(null)
        private set
    var playing by mutableStateOf(false)
        private set
    var at by mutableDoubleStateOf(0.0)
        private set
    var failed by mutableStateOf(false)
        private set
    private var until = Double.MAX_VALUE
    private var player: MediaPlayer? = null

    private fun load(recording: Recording): MediaPlayer? {
        player?.takeIf { id == recording.id }?.let { return it }
        close()
        failed = false
        val made = MediaPlayer()
        try {
            made.setDataSource(recording.file.path)
            made.prepare()
        } catch (_: IOException) {
            made.release()
            failed = true
            return null
        }
        made.setOnCompletionListener {
            playing = false
            at = 0.0
        }
        id = recording.id
        player = made
        return made
    }

    fun play(recording: Recording, from: Double = if (id == recording.id) at else 0.0, to: Double = Double.MAX_VALUE) {
        val player = load(recording) ?: return
        seek(from)
        until = to
        player.start()
        playing = true
    }

    fun seek(to: Double) {
        at = to
        until = Double.MAX_VALUE
        player?.seekTo((to * 1000).toLong(), MediaPlayer.SEEK_CLOSEST)
    }

    fun pause() {
        if (playing) player?.pause()
        playing = false
    }

    /** Called for each frame while it plays. */
    fun follow() {
        if (!playing) return
        at = (player ?: return).currentPosition / 1000.0
        if (at >= until) pause()
    }

    fun close() {
        player?.release()
        player = null
        playing = false
        id = null
        at = 0.0
    }
}

@Composable
private fun rememberPlayback(): Playback {
    val playback = remember { Playback() }
    LaunchedEffect(playback.playing) { while (playback.playing) withFrameNanos { playback.follow() } }
    DisposableEffect(Unit) { onDispose(playback::close) }
    return playback
}

@Composable
fun RecordingList(recordings: List<Recording>, actions: RecordingActions, onCorrect: (Recording) -> Unit) {
    val playback = rememberPlayback()
    if (recordings.isEmpty()) return Hint("No recordings yet. You can record while the decoder is listening.", Modifier.padding(16.dp))
    LazyColumn(contentPadding = PaddingValues(16.dp, 16.dp, 16.dp, 88.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        items(recordings, Recording::id) { Item(it, playback, actions) { onCorrect(it) } }
    }
}

@Composable
private fun Item(recording: Recording, playback: Playback, actions: RecordingActions, onCorrect: () -> Unit) =
    Surface(Modifier.fillMaxWidth(), MaterialTheme.shapes.large, MaterialTheme.colorScheme.surfaceContainer) {
        var asking by remember { mutableStateOf(false) }
        val own = playback.id == recording.id
        val playing = own && playback.playing
        Column(Modifier.padding(16.dp, 16.dp, 8.dp, 8.dp)) {
            Row(Modifier.padding(end = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(time(recording.id), style = MaterialTheme.typography.titleSmall)
                    val lines = recording.passages?.takeIf { recording.checked > 0 }
                    Hint(
                        listOfNotNull(
                            clock(recording.seconds.toInt()),
                            "%.1f MB".format(recording.file.length() / 1e6),
                            lines?.let { "${recording.checked} of ${it.size} lines checked" },
                        ).joinToString(", "),
                    )
                }
                FilledTonalIconButton({ if (playing) playback.pause() else playback.play(recording) }) {
                    Symbol(if (playing) R.drawable.ic_pause_fill else R.drawable.ic_play_arrow_fill, if (playing) "Pause" else "Play")
                }
            }
            if (own) Row(Modifier.padding(end = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                Slider(
                    playback.at.toFloat(),
                    { playback.seek(it.toDouble()) },
                    Modifier.weight(1f).semantics { contentDescription = "Position" },
                    valueRange = 0f..maxOf(0.1f, recording.seconds.toFloat()),
                )
                Text(clock(playback.at.toInt()), style = MaterialTheme.typography.labelLarge)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton({
                    playback.pause()
                    onCorrect()
                }) { Text("Correct text") }
                Spacer(Modifier.weight(1f))
                IconButton({ actions.share(recording) }) { Symbol(R.drawable.ic_share, "Share") }
                IconButton({ actions.save(recording) }) { Symbol(R.drawable.ic_download, "Save") }
                IconButton({ asking = true }) { Symbol(R.drawable.ic_delete, "Delete") }
            }
        }
        if (asking) AskFirst(
            "Delete recording?",
            "This deletes the recording and its text. You can't undo this.",
            "Delete",
            { asking = false },
        ) {
            if (own) playback.close()
            actions.delete(recording)
        }
    }

/** Plays a recording a line at a time, with the text of each to correct. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Corrections(recording: Recording, actions: RecordingActions, onClose: () -> Unit) = Column(Modifier.fillMaxSize().imePadding()) {
    val playback = rememberPlayback()
    var line by remember { mutableStateOf<Int?>(null) }
    val focus = LocalFocusManager.current
    LaunchedEffect(recording.id) { actions.split(recording) }
    BackHandler(onBack = onClose)
    TopAppBar(
        title = {
            Column {
                Text("Correct text")
                Hint(time(recording.id))
            }
        },
        navigationIcon = { IconButton(onClose) { Symbol(R.drawable.ic_arrow_back, "Back") } },
    )
    val passages = recording.passages ?: return@Column
    if (passages.isEmpty()) return@Column Hint("No text was decoded in this recording.", Modifier.padding(16.dp))
    val change = { i: Int, passage: Passage -> actions.correct(recording.id, passages.toMutableList().also { it[i] = passage }) }
    val play = { i: Int ->
        line = i
        playback.play(recording, passages[i].from, passages[i].to)
    }
    LazyColumn(contentPadding = PaddingValues(4.dp, 8.dp, 4.dp, 88.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        itemsIndexed(passages) { i, passage ->
            val at = clock(passage.from.toInt())
            val playing = playback.playing && line == i
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton({ if (playing) playback.pause() else play(i) }) {
                    Symbol(if (playing) R.drawable.ic_stop_fill else R.drawable.ic_play_arrow_fill, "${if (playing) "Stop" else "Play"} $at")
                }
                OutlinedTextField(
                    passage.text,
                    { change(i, passage.copy(text = it.uppercase(), checked = true)) },
                    Modifier.weight(1f).semantics { contentDescription = "Text at $at" },
                    textStyle = copyStyle.copy(fontSize = 16.sp, lineHeight = 24.sp),
                    keyboardOptions = KeyboardOptions(KeyboardCapitalization.Characters, false, KeyboardType.Ascii, ImeAction.Next),
                    keyboardActions = KeyboardActions(onNext = {
                        if (!passage.checked) change(i, passage.copy(checked = true))
                        if (i + 1 < passages.size) {
                            focus.moveFocus(FocusDirection.Down)
                            play(i + 1)
                        } else focus.clearFocus()
                    }),
                )
                IconToggleButton(passage.checked, { change(i, passage.copy(checked = it)) }) {
                    Symbol(if (passage.checked) R.drawable.ic_check_circle_fill else R.drawable.ic_check_circle, "Correct $at")
                }
            }
        }
    }
}

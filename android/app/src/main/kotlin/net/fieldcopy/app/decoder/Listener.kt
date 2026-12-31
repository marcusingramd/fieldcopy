package net.fieldcopy.app.decoder

import android.content.Context
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.builtins.ListSerializer
import net.fieldcopy.app.data.DecoderSettings
import net.fieldcopy.app.data.History
import net.fieldcopy.app.data.Mode
import net.fieldcopy.app.data.Store

enum class Status { Loading, Ready, Starting, Listening }

enum class Problem(val text: String) {
    Denied("The microphone is blocked. Allow it for Fieldcopy in the Android settings."),
    Missing("No microphone found."),
    Unsupported("The microphone couldn't be used."),
    Failed("The decoder stopped working. Try again."),
}

data class Decoding(
    val status: Status = Status.Loading,
    val problem: Problem? = null,
    /** Final text. */
    val copy: Copy = Copy(),
    /** What follows it, which may still change. */
    val pending: Copy = Copy(),
    val hz: Double? = null,
    val wpm: Double? = null,
    val stats: Stats? = null,
    val details: Details? = null,
)

/**
 * Decodes for as long as the app runs, whatever is on the screen. Only its own thread uses the decoder, except for
 * handing over sound, which must never wait for a reading.
 */
object Listener {
    private const val TICK = 40L
    private const val MOST_FAILURES = 5
    private const val MOST_TEXT = 100_000

    private val worker = Executors.newSingleThreadScheduledExecutor { Thread(it, "decoder") }
    private val state = MutableStateFlow(Decoding())
    val decoding: StateFlow<Decoding> = state.asStateFlow()

    /** Guards the handle, so that it isn't closed while another thread hands over sound. */
    private val lock = Any()
    private var handle = 0L

    /** The mode that is loaded, if it could be. */
    @Volatile
    private var mode: Mode? = null
    private var ticking: ScheduledFuture<*>? = null
    private var failures = 0
    private var session: History.Session? = null

    private fun now() = System.currentTimeMillis().toDouble()

    fun load(wanted: Mode) = worker.execute {
        if (wanted == mode && handle != 0L) return@execute
        state.update { it.copy(status = Status.Loading, problem = null, stats = null) }
        close()
        val opened = runCatching { Native.open("\"${wanted.id}\"") }.getOrDefault(0L)
        if (opened == 0L) {
            state.update { it.copy(status = Status.Ready, problem = Problem.Failed) }
            return@execute
        }
        synchronized(lock) { handle = opened }
        mode = wanted
        set(Store.settings.value.decoder)
        val details = Native.details(opened)?.let { json.decodeFromString<Details>(it) }
        state.update { it.copy(status = Status.Ready, details = details) }
    }

    private fun close() {
        val old = synchronized(lock) { handle.also { handle = 0L } }
        mode = null
        if (old != 0L) Native.close(old)
    }

    fun configure(settings: DecoderSettings) = worker.execute { if (handle != 0L) set(settings) }

    private fun set(settings: DecoderSettings) = take(Native.set(handle, json.encodeToString(settings)))

    /** The microphone permission must have been given. */
    fun start(context: Context) {
        if (state.value.status != Status.Ready) return
        // Without a decoder, there is nothing to listen for.
        if (mode == null) return load(Store.settings.value.mode)
        state.update { it.copy(status = Status.Starting, problem = null, stats = null) }
        ListenService.start(context, Store.settings.value.input) { problem ->
            worker.execute {
                if (problem != null) {
                    val shown = Problem.entries.firstOrNull { it.name.lowercase() == problem } ?: Problem.Unsupported
                    state.update { it.copy(status = Status.Ready, problem = shown) }
                } else if (state.value.status == Status.Starting) {
                    failures = 0
                    session = if (Store.settings.value.history == true) History.Session() else null
                    state.update { it.copy(status = Status.Listening) }
                    ticking = worker.scheduleWithFixedDelay(::tick, TICK, TICK, TimeUnit.MILLISECONDS)
                }
            }
        }
    }

    fun denied() = state.update { it.copy(problem = Problem.Denied) }

    fun stop(context: Context) {
        ListenService.stop(context)
        ended(false)
    }

    fun clear() = worker.execute {
        if (mode == Mode.Conversation) Talker.clear()
        state.update { it.copy(copy = Copy(), pending = Copy(), stats = null) }
    }

    /** Keeps the sound that comes in, until listening ends or this is pressed again. */
    fun record() = worker.execute {
        if (state.value.status == Status.Listening) Recordings.start(mode ?: return@execute, Store.settings.value.decoder)
    }

    fun endRecording() = worker.execute(::stopRecording)

    private fun stopRecording() = Recordings.stop(
        state.value.pending.text,
        Talker.conversation.value.takeIf { mode == Mode.Conversation },
    )

    /** Called with sound, on its own thread. */
    fun hear(samples: ShortArray, count: Int, rate: Int) = synchronized(lock) {
        val sound = if (handle == 0L) null else Native.hear(handle, samples, count, rate)
        if (sound != null && Recordings.hear(sound)) endRecording()
    }

    /** Fills in the latest columns of the picture of the sound and returns how many there are. */
    fun picture(out: FloatArray): Int = synchronized(lock) { if (handle == 0L) 0 else Native.picture(handle, out) }

    /** Called when listening ended, by the user or because the input is gone. */
    fun ended(lost: Boolean) = worker.execute { finish(if (lost) Problem.Missing else null) }

    private fun finish(problem: Problem?) {
        val before = state.value.status
        if (before != Status.Listening && before != Status.Starting) return
        ticking?.cancel(false)
        ticking = null
        if (handle != 0L) take(Native.end(handle, now()))
        stopRecording()
        state.update {
            // What comes after the next start is not part of the same word.
            val all = it.copy + it.pending
            it.copy(
                status = Status.Ready,
                problem = problem,
                copy = if (all.text.isBlank()) Copy() else all + Copy(" ", "9"),
                pending = Copy(),
                hz = null,
                wpm = null,
            )
        }
        session?.end()
        session = null
        Talker.ended()
    }

    private fun tick() {
        if (state.value.status != Status.Listening) return
        val found = Native.tick(handle, now())
        if (found != null) {
            failures = 0
            return take(found)
        }
        failures += 1
        if (failures >= MOST_FAILURES) finish(Problem.Failed)
    }

    private fun take(messages: String?) {
        if (messages == null || messages == "[]") return
        for (message in json.decodeFromString(ListSerializer(Message.serializer()), messages)) {
            when (message) {
                is Message.Result -> {
                    Recordings.note(message)
                    session?.add(message.copy.text, message.pending.text)
                    state.update {
                        it.copy(
                            copy = if (message.copy.text.isEmpty()) it.copy else (it.copy + message.copy).latest(MOST_TEXT),
                            pending = message.pending,
                            hz = message.hz,
                            wpm = message.wpm,
                        )
                    }
                }
                is Message.Measured -> state.update { it.copy(stats = message.stats) }
                is Message.Letters -> Talker.hear(message.letters)
            }
        }
    }
}

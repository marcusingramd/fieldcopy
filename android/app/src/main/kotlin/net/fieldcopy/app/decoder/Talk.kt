package net.fieldcopy.app.decoder

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.IOException
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.concurrent.Executors
import kotlin.math.roundToInt
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement

/** What a word says, as the model sees it. */
@Serializable
enum class Label {
    @SerialName("other") Other,
    @SerialName("from") From,
    @SerialName("to") To,
    @SerialName("name") Name,
    @SerialName("place") Place,
    @SerialName("report") Report,
}

@Serializable
data class Word(
    val text: String,
    val sure: String,
    val label: Label = Label.Other,
    /** What it most likely was, going by the other times it was sent. */
    val meant: Copy? = null,
)

@Serializable
data class Station(
    val id: Int,
    val call: String? = null,
    val name: String? = null,
    val place: String? = null,
    /** The latest report it was given. */
    val report: String? = null,
    val hz: Double? = null,
    val wpm: Double? = null,
) {
    val label get() = call ?: "Station ${id + 1}"
}

@Serializable
data class Turn(
    val id: Int,
    val station: Int,
    /** In milliseconds since 1970. */
    val from: Double,
    val words: List<Word>,
    val hz: Double? = null,
    val wpm: Double? = null,
)

/** Who said what. */
@Serializable
data class Conversation(
    val stations: List<Station> = emptyList(),
    val messages: List<Turn> = emptyList(),
    /** The words of each message, written out. */
    val plain: List<List<Word>> = emptyList(),
)

/** As names are usually written. */
fun title(text: String) = text.replace(Regex("[A-Z]+")) { it.value[0] + it.value.substring(1).lowercase() }

private val STAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss").withZone(ZoneOffset.UTC)

/** The conversation as text, for copying. */
fun conversationText(talk: Conversation) = talk.messages.joinToString("\n") { m ->
    val details = listOfNotNull(m.wpm?.let { "${it.roundToInt()} WPM" }, m.hz?.let { "${it.roundToInt()} Hz" })
    val shown = if (details.isEmpty()) "" else details.joinToString(", ", " (", ")")
    val stamp = STAMP.format(Instant.ofEpochMilli(m.from.toLong()))
    "$stamp UTC  ${talk.stations[m.station].label}$shown: ${m.words.joinToString(" ") { it.text }}"
}

/** The part of android/core that sorts letters. Only one thread may use a handle. */
object NativeTalk {
    init {
        System.loadLibrary("fieldcopy")
    }

    external fun open(memory: String): Long
    external fun hear(handle: Long, letters: String): String?
    external fun memory(handle: Long): String?
    external fun forget(handle: Long)
}

/** Follows the conversation on a thread of its own, as each look at it takes longer than decoding may wait. */
object Talker {
    private const val SAVE_AFTER = 10_000L

    private val worker = Executors.newSingleThreadExecutor { Thread(it, "conversation") }
    private val state = MutableStateFlow(Conversation())
    val conversation: StateFlow<Conversation> = state.asStateFlow()

    private var file: AtomicFile? = null
    private var handle = 0L
    private val waiting = mutableListOf<JsonElement>()
    private var savedAt = 0L

    /** Whether it is kept for when the app opens again. */
    @Volatile
    private var keeps = false

    /** Loads what was kept, if conversations are used. */
    fun open(context: Context, keep: Boolean) {
        keeps = keep
        worker.execute {
            if (file == null) file = AtomicFile(File(context.filesDir, "conversation.json"))
            if (handle != 0L) return@execute
            val kept = try {
                file!!.readFully().decodeToString()
            } catch (_: IOException) {
                ""
            }
            // The decoder tells if the library is missing.
            handle = runCatching { NativeTalk.open(kept) }.getOrDefault(0L)
            if (handle != 0L && kept.isNotEmpty()) sort("[]")
        }
    }

    fun hear(letters: JsonArray) {
        synchronized(waiting) { waiting.addAll(letters) }
        worker.execute {
            // All that arrived in the meantime at once.
            val all = synchronized(waiting) { JsonArray(waiting.toList()).also { waiting.clear() } }
            if (all.isEmpty() || handle == 0L) return@execute
            sort(all.toString())
            val now = System.currentTimeMillis()
            if (now - savedAt > SAVE_AFTER) save()
        }
    }

    private fun sort(letters: String) {
        NativeTalk.hear(handle, letters)?.let { state.value = json.decodeFromString(it) }
    }

    /** Called when listening stops. */
    fun ended() = worker.execute(::save)

    private fun save() {
        savedAt = System.currentTimeMillis()
        val file = file ?: return
        if (!keeps || handle == 0L || state.value.messages.isEmpty()) return
        val memory = NativeTalk.memory(handle) ?: return
        // A full disk must not end the decoding.
        try {
            val out = file.startWrite()
            try {
                out.write(memory.encodeToByteArray())
                file.finishWrite(out)
            } catch (e: IOException) {
                file.failWrite(out)
                throw e
            }
        } catch (_: IOException) {
        }
    }

    fun keep(on: Boolean) {
        keeps = on
        worker.execute { if (on) save() else file?.delete() }
    }

    /** Deletes what was kept, but not what is on the screen. */
    fun deleteKept() = worker.execute { file?.delete() }

    fun clear() = worker.execute {
        synchronized(waiting) { waiting.clear() }
        if (handle != 0L) NativeTalk.forget(handle)
        file?.delete()
        state.value = Conversation()
    }
}

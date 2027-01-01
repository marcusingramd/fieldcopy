package net.fieldcopy.app.decoder

import android.content.Context
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.Serializable
import net.fieldcopy.app.data.DecoderSettings
import net.fieldcopy.app.data.Mode
import net.fieldcopy.app.data.Noise

// The files are the same as those of the website, as src/decoder/recording.ts.

/** Samples a second, as the decoder gets them. */
private const val RATE = 9600
private const val HEADER = 44

/** Four letters that mark the part of the file with what was decoded. Players skip parts they do not know. */
private const val DETAILS = "fcpy"

/** Final text as it came. */
@Serializable
data class Heard(
    /** Seconds from the start of the recording. */
    val at: Double,
    val text: String,
    val hz: Double? = null,
    val wpm: Double? = null,
    /** Seconds since its last letter was sent. Older recordings don't have it. */
    val ago: Double? = null,
)

@Serializable
private data class RecordedSettings(
    val mode: Mode = Mode.Fast,
    val source: String = "microphone",
    val sensitivity: Double = 5.0,
    val noise: Noise = Noise.Off,
    val hz: Double? = null,
    val within: Double = 300.0,
)

@Serializable
private data class Correction(val from: Double, val to: Double, val decoded: String, val text: String)

/** What the end of the file holds. */
@Serializable
private data class RecordedText(
    val from: String,
    val settings: RecordedSettings = RecordedSettings(),
    val heard: List<Heard> = emptyList(),
    val pending: String = "",
    val conversation: Conversation? = null,
    val corrected: List<Correction>? = null,
)

/** A short stretch of a recording, to be listened to and corrected. */
@Serializable
data class Passage(
    val from: Double,
    val to: Double,
    val decoded: String,
    val text: String,
    /** Whether someone listened and says the text is right. */
    val checked: Boolean = false,
)

data class Recording(
    /** When it started, in milliseconds since 1970. */
    val id: Long,
    val seconds: Double,
    val file: File,
    /** Null until it was opened for correcting. */
    val passages: List<Passage>? = null,
) {
    val name get() = "Fieldcopy ${STAMP.format(Instant.ofEpochMilli(id))}.wav"
    val checked get() = passages?.count(Passage::checked) ?: 0
}

private val STAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd HHmmss").withZone(ZoneOffset.UTC)

private fun little(size: Int) = ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN)
private fun hundredths(x: Double) = (x * 100).roundToInt() / 100.0

private fun header(sound: Int, after: Int) = little(HEADER).apply {
    put("RIFF".toByteArray())
    putInt(HEADER - 8 + sound + after)
    put("WAVEfmt ".toByteArray())
    putInt(16)
    putShort(1)
    putShort(1)
    putInt(RATE)
    putInt(RATE * 2)
    putShort(2)
    putShort(16)
    put("data".toByteArray())
    putInt(sound)
}.array()

private fun part(text: RecordedText): ByteArray {
    val bytes = json.encodeToString(text).toByteArray()
    // Parts of the file start at even positions.
    return little(8 + bytes.size + bytes.size % 2).put(DETAILS.toByteArray()).putInt(bytes.size).put(bytes).array()
}

/** Reads how many bytes of sound there are, and the text after them. */
private fun read(file: File): Pair<Int, RecordedText> = RandomAccessFile(file, "r").use { f ->
    fun number(at: Long) = ByteArray(4).let {
        f.seek(at)
        f.readFully(it)
        ByteBuffer.wrap(it).order(ByteOrder.LITTLE_ENDIAN).int
    }
    val sound = number(HEADER - 4L)
    val length = number(HEADER + sound + 4L)
    if (length !in 0..f.length()) throw IOException("No text")
    val bytes = ByteArray(length)
    f.readFully(bytes)
    sound to json.decodeFromString(bytes.decodeToString())
}

/** A recording as it is made. The sound and the text are written as they come, so that little is lost if the app closes. */
private class Recorder(private val folder: File, mode: Mode, settings: DecoderSettings) {
    val id = System.currentTimeMillis()
    private val sound = File(folder, "$id.wav").outputStream().buffered()
    private val notes = File(folder, "$id.notes")
    private var count = 0
    private var last: Heard? = null

    val seconds get() = count / RATE.toDouble()

    init {
        sound.write(header(0, 0))
        val x = settings
        val start = RecordedSettings(mode, sensitivity = x.sensitivity.toDouble(), noise = x.noise, hz = x.hz?.toDouble(), within = x.within.toDouble())
        notes.writeText(json.encodeToString(start) + "\n")
    }

    fun add(samples: ShortArray) {
        val bytes = little(samples.size * 2)
        for (x in samples) bytes.putShort(x)
        sound.write(bytes.array())
        count += samples.size
    }

    fun note(message: Message.Result) {
        if (message.copy.text.isEmpty() && last?.hz == message.hz) return
        val heard = Heard(hundredths(seconds), message.copy.text, message.hz, message.wpm, hundredths(message.ago))
        last = heard
        notes.appendText(json.encodeToString(heard) + "\n")
        sound.flush()
    }

    fun finish(pending: String, conversation: Conversation?) {
        sound.close()
        complete(folder, id, pending, conversation)
    }
}

/** Puts the text at the end of the sound. */
private fun complete(folder: File, id: Long, pending: String, conversation: Conversation?) {
    val file = File(folder, "$id.wav")
    val notes = File(folder, "$id.notes")
    val lines = notes.readLines()
    val settings = lines.firstOrNull()?.let { runCatching { json.decodeFromString<RecordedSettings>(it) }.getOrNull() }
    // The last line may have been cut off.
    val heard = lines.drop(1).mapNotNull { runCatching { json.decodeFromString<Heard>(it) }.getOrNull() }
    RandomAccessFile(file, "rw").use { f ->
        val count = max(0, f.length() - HEADER).toInt() / 2 * 2
        val from = Instant.ofEpochMilli(id).truncatedTo(ChronoUnit.MILLIS).toString()
        val end = part(RecordedText(from, settings ?: RecordedSettings(), heard, pending, conversation))
        f.setLength(HEADER + count.toLong())
        f.seek(HEADER + count.toLong())
        f.write(end)
        f.seek(0)
        f.write(header(count, end.size))
    }
    notes.delete()
}

/** Recordings of what the decoder hears, kept on this phone. */
object Recordings {
    /** Longest recording, which takes about 70 MB. */
    private const val MOST = 60 * 60
    private val worker = Executors.newSingleThreadExecutor { Thread(it, "recordings") }
    private var folder: File? = null

    /** Guards the recorder, which is used by the threads of the sound and of the decoder. */
    private val lock = Any()
    private var recorder: Recorder? = null

    private val state = MutableStateFlow<List<Recording>?>(null)

    /** The latest first, or null until they are loaded. */
    val all: StateFlow<List<Recording>?> = state.asStateFlow()
    private val time = MutableStateFlow<Int?>(null)

    /** Seconds recorded so far, or null while nothing is. */
    val seconds: StateFlow<Int?> = time.asStateFlow()
    private val problem = MutableStateFlow(false)

    /** Whether the last one ended because it couldn't be saved. */
    val failed: StateFlow<Boolean> = problem.asStateFlow()

    fun open(context: Context) = open(File(context.filesDir, "recordings"))

    internal fun open(place: File) {
        if (folder != null) return
        folder = place
        worker.execute {
            place.mkdirs()
            // Cut off when the app closed.
            val cut = place.listFiles { f -> f.extension == "notes" }.orEmpty().mapNotNull { it.nameWithoutExtension.toLongOrNull() }
            for (id in cut) if (id != synchronized(lock) { recorder?.id }) runCatching { complete(place, id, "", null) }
            load()
        }
    }

    private fun load() {
        val making = synchronized(lock) { recorder?.id }
        state.value = folder!!.listFiles { f -> f.extension == "wav" }.orEmpty().mapNotNull { file ->
            val id = file.nameWithoutExtension.toLongOrNull()?.takeIf { it != making } ?: return@mapNotNull null
            runCatching { Recording(id, read(file).first / 2.0 / RATE, file, kept(id)) }.getOrNull()
        }.sortedByDescending(Recording::id)
    }

    private fun corrections(id: Long) = File(folder!!, "$id.json")
    private fun kept(id: Long) = runCatching { json.decodeFromString<List<Passage>>(corrections(id).readText()) }.getOrNull()

    fun start(mode: Mode, settings: DecoderSettings) = synchronized(lock) {
        val place = folder
        if (recorder != null || place == null) return@synchronized
        problem.value = false
        try {
            recorder = Recorder(place, mode, settings)
            time.value = 0
        } catch (_: IOException) {
            problem.value = true
        }
    }

    /** Runs what needs the recorder, and ends the recording if the phone is full. */
    private fun record(use: (Recorder) -> Unit) = synchronized(lock) {
        val made = recorder ?: return@synchronized
        try {
            use(made)
        } catch (_: IOException) {
            problem.value = true
            stop()
        }
    }

    /** Returns whether it is as long as it can be. */
    fun hear(samples: ShortArray): Boolean {
        record {
            it.add(samples)
            time.value = it.seconds.toInt()
        }
        return (time.value ?: 0) >= MOST
    }

    internal fun note(message: Message.Result) = record { it.note(message) }

    /** What was still being worked out and who said what are kept too. */
    fun stop(pending: String = "", conversation: Conversation? = null) = synchronized(lock) {
        val made = recorder ?: return@synchronized
        recorder = null
        time.value = null
        worker.execute {
            runCatching { made.finish(pending, conversation) }.onFailure { problem.value = true }
            load()
        }
    }

    private fun change(id: Long, patch: (Recording) -> Recording) =
        state.update { all -> all?.map { if (it.id == id) patch(it) else it } }

    /** Splits a recording into passages, if that was not done yet. */
    fun split(recording: Recording) = worker.execute {
        if (recording.passages != null) return@execute
        val passages = runCatching {
            val text = read(recording.file).second
            toPassages(text.heard, text.pending, text.settings.mode, recording.seconds)
        }.getOrDefault(emptyList())
        change(recording.id) { it.copy(passages = it.passages ?: passages) }
    }

    fun correct(id: Long, passages: List<Passage>) {
        change(id) { it.copy(passages = passages) }
        worker.execute { runCatching { corrections(id).writeText(json.encodeToString(passages)) } }
    }

    fun delete(id: Long) {
        state.update { all -> all?.filter { it.id != id } }
        worker.execute { for (end in listOf("wav", "json", "notes")) File(folder!!, "$id.$end").delete() }
    }

    internal fun encode(passages: List<Passage>) = json.encodeToString(passages)

    /** Those that were just added, which can get their corrections. */
    private val added = HashSet<Long>()

    /** Adds one from a backup, unless it is here already. Waits until it is saved. */
    internal fun add(id: Long, content: InputStream) = wait {
        val file = File(folder!!, "$id.wav")
        if (file.exists()) return@wait
        val part = File(folder!!, "$id.part")
        try {
            part.outputStream().use { content.copyTo(it) }
            val seconds = read(part).first / 2.0 / RATE
            if (!part.renameTo(file)) throw IOException("Not saved")
            added += id
            state.update { all -> (all.orEmpty() + Recording(id, seconds, file)).sortedByDescending(Recording::id) }
        } finally {
            part.delete()
        }
    }

    /** The corrections of one that was just added. Damaged ones are left out. */
    internal fun addPassages(id: Long, text: String) = wait {
        if (!added.remove(id)) return@wait
        val passages = runCatching { json.decodeFromString<List<Passage>>(text) }.getOrNull() ?: return@wait
        corrections(id).writeText(encode(passages))
        change(id) { it.copy(passages = passages) }
    }

    private fun wait(action: () -> Unit) {
        try {
            worker.submit(action).get()
        } catch (e: ExecutionException) {
            throw e.cause ?: e
        }
    }

    /** Writes the file with the text that was checked. */
    fun write(recording: Recording, out: OutputStream) {
        val (sound, text) = read(recording.file)
        val checked = recording.passages.orEmpty().filter(Passage::checked)
        val end = part(
            if (checked.isEmpty()) text
            else text.copy(corrected = checked.map { Correction(it.from, it.to, it.decoded, it.text.trim()) }),
        )
        out.write(header(sound, end.size))
        recording.file.inputStream().use {
            it.skipAll(HEADER.toLong())
            it.copyTo(out, sound)
        }
        out.write(end)
    }

    private fun InputStream.skipAll(count: Long) {
        var left = count
        while (left > 0) left -= skip(left).also { if (it <= 0) throw IOException("Too short") }
    }

    private fun InputStream.copyTo(out: OutputStream, count: Int) {
        val block = ByteArray(1 shl 16)
        var left = count
        while (left > 0) {
            val got = read(block, 0, min(left, block.size))
            if (got < 0) throw IOException("Too short")
            out.write(block, 0, got)
            left -= got
        }
    }
}

/** How long a letter usually took to become final, for recordings that don't say. */
private fun usualAgo(mode: Mode) = when (mode) {
    Mode.Fast -> 1.6
    Mode.Conversation -> 2.7
    Mode.Accurate -> 6.7
}

/** A silence that ends a passage. */
private const val PAUSE = 2.5

/** Seconds after which a passage ends at the next space, or anywhere. */
private const val LONG = 7
private const val LONGEST = 12

/** A letter's time is near its end, so its sound begins up to this much earlier. */
private const val LETTER = 1.2
private const val AFTER = 0.4

/** Splits a recording where words end. */
internal fun toPassages(heard: List<Heard>, pending: String, mode: Mode, seconds: Double): List<Passage> {
    val chars = (heard + Heard(seconds, pending, ago = 0.0)).flatMap { x ->
        x.text.map { it to x.at - (x.ago ?: usualAgo(mode)) }
    }
    val groups = mutableListOf<MutableList<Pair<Char, Double>>>()
    var spaced = false
    for (c in chars) {
        val (char, time) = c
        // Sent before the recording began.
        if (time < 0) continue
        val group = groups.lastOrNull()
        if (char == ' ') {
            group?.add(c)
            spaced = true
            continue
        }
        val last = group?.last { it.first != ' ' }?.second
        val long = if (group == null) 0.0 else time - group[0].second
        if (last != null && time - last < PAUSE && long < (if (spaced) LONG else LONGEST)) group.add(c)
        else groups.add(mutableListOf(c))
        spaced = false
    }
    var before = 0.0
    return groups.map { group ->
        val end = group.last { it.first != ' ' }.second
        val decoded = group.joinToString("") { "${it.first}" }.replace(Regex(" +"), " ").trim()
        val from = maxOf(0.0, before, group[0].second - LETTER)
        before = end
        Passage(hundredths(from), hundredths(min(seconds, end + AFTER)), decoded, decoded)
    }
}

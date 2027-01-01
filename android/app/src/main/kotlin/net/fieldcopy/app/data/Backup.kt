package net.fieldcopy.app.data

import java.io.InputStream
import java.io.OutputStream
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import kotlin.math.roundToInt
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import net.fieldcopy.app.decoder.Recording
import net.fieldcopy.app.decoder.Recordings
import net.fieldcopy.app.learn.Experience
import net.fieldcopy.app.learn.KeyType
import net.fieldcopy.app.learn.Progress
import net.fieldcopy.app.log.Activation
import net.fieldcopy.app.log.Contact
import net.fieldcopy.app.sound.ToneKind
import net.fieldcopy.app.ui.theme.Seed

// Progress, settings and the log in one file, in the shape of the website's, so that each can read the other's.

// With recordings it is a ZIP file, which has that file and the sound and corrections of each recording.

/** What a backup can have. */
enum class Part(val label: String) {
    Progress("Progress and scores"),
    Log("Logbook"),
    Settings("Settings and station"),
    Texts("Decoded text"),
    Recordings("Recordings"),
}

/** What a backup held. What was left out of it is null. */
data class Restored(
    val progress: Progress?,
    /** Puts its settings in place of those here. What only this app has stays. */
    val settings: ((Settings) -> Settings)?,
    val log: LogPart?,
    val texts: List<Entry>?,
)

private val format = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    coerceInputValues = true
    prettyPrint = true
}

@Serializable
data class LogPart(val contacts: List<Contact>, val activations: List<Activation>)

/** The name that an option has in files, such as "clean". */
private val Enum<*>.id get() = name.lowercase()

/** What is null is left out. */
fun backup(s: Settings?, progress: Progress?, log: LogPart?, texts: List<Entry>?): String =
    format.encodeToString(
        JsonObject.serializer(),
        buildJsonObject {
            put("version", 1)
            put("name", "")
            if (s != null) putJsonObject("settings") {
                put("wpm", s.sound.wpm)
                put("effectiveWpm", s.sound.effectiveWpm)
                put("pitch", s.sound.pitch)
                put("volume", s.sound.volume)
                put("tone", s.sound.tone.id)
                put("silent", s.sound.silent)
                // Keyboards name their keys in another way here.
                putJsonObject("keying") {
                    put("configured", false)
                    put("type", s.keying.type.id)
                    put("wpm", s.keying.wpm)
                    put("dahLength", s.keying.dahLength)
                }
                putJsonObject("decoder") {
                    put("mode", s.mode.id)
                    put("sensitivity", s.decoder.sensitivity)
                    put("noise", s.decoder.noise.id)
                    put("hz", s.decoder.hz)
                    put("within", s.decoder.within)
                    put("plain", s.plain)
                }
                put("shack", format.encodeToJsonElement(ShackSettings.serializer(), s.shack))
                put("log", format.encodeToJsonElement(LogSettings.serializer(), s.log))
                put("theme", s.theme.id)
                put("color", s.seed.id)
            }
            if (progress != null) put("progress", format.encodeToJsonElement(Progress.serializer(), progress))
            if (log != null) put("log", format.encodeToJsonElement(LogPart.serializer(), log))
            if (texts != null) put("texts", format.encodeToJsonElement(ListSerializer(Entry.serializer()), texts))
        },
    )

private operator fun JsonElement?.get(key: String) = (this as? JsonObject)?.get(key)?.takeIf { it != JsonNull }
private val JsonElement?.text get() = (this as? JsonPrimitive)?.contentOrNull
private val JsonElement?.on get() = (this as? JsonPrimitive)?.booleanOrNull
private val JsonElement?.number get() = (this as? JsonPrimitive)?.doubleOrNull?.takeIf(Double::isFinite)
private fun JsonElement?.whole(range: IntRange, otherwise: Int) =
    number?.coerceIn(range.first.toDouble(), range.last.toDouble())?.roundToInt() ?: otherwise

private inline fun <reified T : Enum<T>> JsonElement?.option(otherwise: T) =
    enumValues<T>().firstOrNull { it.id == text } ?: otherwise

private fun <T> JsonElement?.all(type: DeserializationStrategy<T>): List<T> =
    (this as? JsonArray).orEmpty().mapNotNull { runCatching { format.decodeFromJsonElement(type, it) }.getOrNull() }

/** Returns null if the file is not a backup. A damaged one can't break the app. */
fun readBackup(source: String): Restored? = runCatching {
    val file = format.parseToJsonElement(source)
    if (file["version"].number != 1.0) return null
    val progress = (file["progress"] as? JsonObject)?.let { raw ->
        format.decodeFromJsonElement<Progress>(raw).cleaned().let {
            // Saved before the question was added.
            val began = "experience" !in raw && (it.chars.isNotEmpty() || it.codes.isNotEmpty())
            if (began) it.copy(experience = Experience.New) else it
        }
    }
    val s = file["settings"] as? JsonObject
    val log = file["log"] as? JsonObject
    val texts = file["texts"] as? JsonArray
    if (progress == null && s == null && log == null && texts == null) return null
    Restored(
        progress,
        if (s == null) null else { now ->
            val sound = now.sound
            val keying = now.keying
            val decoder = s["decoder"]
            val shack = s["shack"]
            now.copy(
                mode = decoder["mode"].option(now.mode),
                decoder = DecoderSettings(
                    decoder["sensitivity"].whole(1..10, now.decoder.sensitivity),
                    decoder["noise"].option(now.decoder.noise),
                    if (decoder["mode"] == null) now.decoder.hz else decoder["hz"].number?.roundToInt()?.coerceIn(200, 2800),
                    decoder["within"].whole(50..1500, now.decoder.within),
                ),
                plain = decoder["plain"].on ?: now.plain,
                log = LogSettings(
                    s["log"]["call"].text?.take(20) ?: now.log.call,
                    s["log"]["frequency"].text?.take(20) ?: now.log.frequency,
                    s["log"]["mode"].text?.take(20) ?: now.log.mode,
                ),
                shack = ShackSettings(
                    shack["station"].text?.take(20) ?: now.shack.station,
                    shack["units"].option(now.shack.units),
                    shack["source"].option(now.shack.source),
                    shack["band"].text?.take(8) ?: now.shack.band,
                    shack["morse"].on ?: now.shack.morse,
                    shack["reach"].on ?: now.shack.reach,
                    shack["reachBand"].text?.take(8) ?: now.shack.reachBand,
                    shack["mode"].option(now.shack.mode),
                    shack["watts"].whole(1..2000, now.shack.watts),
                    shack["gain"].whole(-10..20, now.shack.gain),
                ),
                sound = sound.copy(
                    wpm = s["wpm"].whole(10..40, sound.wpm),
                    effectiveWpm = s["effectiveWpm"].whole(5..40, sound.effectiveWpm),
                    pitch = s["pitch"].whole(300..1000, sound.pitch),
                    volume = s["volume"].whole(0..100, sound.volume),
                    tone = s["tone"].option<ToneKind>(sound.tone),
                    silent = s["silent"].on ?: sound.silent,
                ),
                keying = keying.copy(
                    type = s["keying"]["type"].option<KeyType>(keying.type),
                    wpm = s["keying"]["wpm"].whole(5..40, keying.wpm),
                    dahLength = s["keying"]["dahLength"].number?.coerceIn(2.0, 4.0) ?: keying.dahLength,
                ),
                theme = s["theme"].option<Theme>(now.theme),
                seed = s["color"].option<Seed>(now.seed),
            )
        },
        log?.let { x ->
            LogPart(
                x["contacts"].all(Contact.serializer()).filter { it.id.isNotEmpty() && it.call.isNotBlank() },
                x["activations"].all(Activation.serializer()).filter { it.id.isNotEmpty() && it.references.isNotEmpty() },
            )
        },
        texts?.all(Entry.serializer())?.filter { it.id > 0 && it.text.isNotBlank() },
    )
}.getOrNull()

private const val DATA = "fieldcopy.json"
private val SOUND = Regex("recordings/(\\d{1,15})\\.wav")
private val PASSAGES = Regex("recordings/(\\d{1,15})\\.json")

/** Writes a file with recordings. */
fun writeArchive(out: OutputStream, text: String, recordings: List<Recording>) = ZipOutputStream(out).use { zip ->
    // Sound hardly gets smaller.
    zip.setLevel(Deflater.NO_COMPRESSION)
    fun entry(name: String, write: () -> Unit) {
        zip.putNextEntry(ZipEntry(name))
        write()
        zip.closeEntry()
    }
    entry(DATA) { zip.write(text.toByteArray()) }
    for (x in recordings) {
        entry("recordings/${x.id}.wav") { Recordings.write(x, zip) }
        x.passages?.let { all -> entry("recordings/${x.id}.json") { zip.write(Recordings.encode(all).toByteArray()) } }
    }
}

/** A file that was opened, and not taken over yet. */
class Opened(val restored: Restored, val recordings: Int, val source: () -> InputStream) {
    val parts = Part.entries.filter {
        when (it) {
            Part.Progress -> restored.progress != null
            Part.Log -> restored.log != null
            Part.Settings -> restored.settings != null
            Part.Texts -> restored.texts != null
            Part.Recordings -> recordings > 0
        }
    }

    /** Adds the recordings that are not here yet. */
    fun addRecordings() = unzip(source()) { name, content ->
        SOUND.matchEntire(name)?.let { Recordings.add(it.groupValues[1].toLong(), content) }
        PASSAGES.matchEntire(name)?.let { Recordings.addPassages(it.groupValues[1].toLong(), content.readBytes().decodeToString()) }
    }
}

private fun unzip(source: InputStream, each: (String, InputStream) -> Unit) = ZipInputStream(source.buffered()).use { zip ->
    generateSequence { zip.nextEntry }.forEach { each(it.name, zip) }
}

/** Returns null if it is not a backup. */
fun openBackup(source: () -> InputStream): Opened? = runCatching {
    val zipped = source().use { it.read() == 'P'.code && it.read() == 'K'.code }
    var text: String? = null
    var recordings = 0
    if (zipped) unzip(source()) { name, content ->
        if (name == DATA) text = content.readBytes().decodeToString()
        if (SOUND.matches(name)) recordings++
    } else text = source().use { it.readBytes().decodeToString() }
    // A file with nothing but recordings is one too.
    val restored = text?.let(::readBackup) ?: if (recordings > 0 && text != null) Restored(null, null, null, null) else return null
    Opened(restored, recordings, source)
}.getOrNull()

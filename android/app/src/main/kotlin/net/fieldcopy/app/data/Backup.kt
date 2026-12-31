package net.fieldcopy.app.data

import kotlin.math.roundToInt
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.Serializable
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
import net.fieldcopy.app.learn.Experience
import net.fieldcopy.app.learn.KeyType
import net.fieldcopy.app.learn.Progress
import net.fieldcopy.app.log.Activation
import net.fieldcopy.app.log.Contact
import net.fieldcopy.app.sound.ToneKind
import net.fieldcopy.app.ui.theme.Seed

// Progress, settings and the log in one file, in the shape of the website's, so that each can read the other's.

/** What a backup held. */
data class Restored(
    val progress: Progress,
    /** Puts its settings in place of those here. What only this app has stays. */
    val settings: (Settings) -> Settings,
    val contacts: List<Contact>,
    val activations: List<Activation>,
)

private val format = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    coerceInputValues = true
    prettyPrint = true
}

@Serializable
private data class LogPart(val contacts: List<Contact>, val activations: List<Activation>)

/** The name that an option has in files, such as "clean". */
private val Enum<*>.id get() = name.lowercase()

fun backup(settings: Settings, progress: Progress, contacts: List<Contact>, activations: List<Activation>): String {
    val s = settings
    return format.encodeToString(
        JsonObject.serializer(),
        buildJsonObject {
            put("version", 1)
            put("name", "")
            putJsonObject("settings") {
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
            put("progress", format.encodeToJsonElement(Progress.serializer(), progress))
            put("log", format.encodeToJsonElement(LogPart.serializer(), LogPart(contacts, activations)))
        },
    )
}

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
    val raw = file["progress"] as? JsonObject ?: return null
    val progress = format.decodeFromJsonElement<Progress>(raw).cleaned().let {
        // Saved before the question was added.
        val began = "experience" !in raw && (it.chars.isNotEmpty() || it.codes.isNotEmpty())
        if (began) it.copy(experience = Experience.New) else it
    }
    val s = file["settings"]
    Restored(
        progress,
        { now ->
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
        file["log"]["contacts"].all(Contact.serializer()).filter { it.id.isNotEmpty() && it.call.isNotBlank() },
        file["log"]["activations"].all(Activation.serializer()).filter { it.id.isNotEmpty() && it.references.isNotEmpty() },
    )
}.getOrNull()

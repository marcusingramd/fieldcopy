package net.fieldcopy.app.log

import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToLong
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// The same as src/log/contact.ts, and saved in the same way, so that a backup can be used in both.

@Serializable
data class Contact(
    val id: String,
    /** In milliseconds since 1970. */
    val time: Long,
    val call: String,
    /** Null if only the band is known. */
    val khz: Double? = null,
    /** Such as 40 m, or empty. */
    val band: String = "",
    val mode: String = "",
    /** The reports given and received. */
    val sent: String = "",
    val received: String = "",
    val name: String = "",
    val place: String = "",
    /** The park or summit that the other station is at. */
    val reference: String = "",
    val notes: String = "",
    /** The callsign used. */
    val station: String = "",
    /** The activation it belongs to. */
    val activation: String? = null,
)

@Serializable
enum class Programme(
    val label: String,
    val place: String,
    /** Contacts for it to count. */
    val needed: Int,
    val pattern: Regex,
    val example: String,
) {
    @SerialName("pota")
    Pota("POTA", "Park", 10, Regex("[A-Z0-9]{1,4}-\\d{4,5}"), "US-0001"),

    @SerialName("sota")
    Sota("SOTA", "Summit", 4, Regex("[A-Z0-9]{1,8}/[A-Z0-9]{2,3}-\\d{3}"), "W4C/WM-001"),
}

/** Going on the air from a park or summit. */
@Serializable
data class Activation(
    val id: String,
    val programme: Programme,
    /** One, or several parks that overlap. */
    val references: List<String>,
    val station: String,
    val from: Long,
    /** Null while it goes on. */
    val to: Long? = null,
)

val MODES = listOf("CW", "SSB", "FM", "AM", "FT8", "FT4", "JS8", "RTTY", "PSK31", "Other")

private val LIMITS = listOf(
    "160 m" to 1800.0..2000.0,
    "80 m" to 3500.0..4000.0,
    "60 m" to 5250.0..5450.0,
    "40 m" to 7000.0..7300.0,
    "30 m" to 10100.0..10150.0,
    "20 m" to 14000.0..14350.0,
    "17 m" to 18068.0..18168.0,
    "15 m" to 21000.0..21450.0,
    "12 m" to 24890.0..24990.0,
    "10 m" to 28000.0..29700.0,
    "6 m" to 50000.0..54000.0,
    "2 m" to 144000.0..148000.0,
    "1.25 m" to 222000.0..225000.0,
    "70 cm" to 420000.0..450000.0,
)
val BANDS = LIMITS.map { it.first }

fun bandFor(khz: Double) = LIMITS.firstOrNull { khz in it.second }?.first ?: ""

/** What was typed, split into references. Null if one of them can't be right. */
fun readReferences(programme: Programme, text: String): List<String>? {
    val found = text.uppercase().split(Regex("[\\s,;]+")).filter(String::isNotEmpty).distinct()
    // A summit has the one.
    if (found.isEmpty() || (programme == Programme.Sota && found.size > 1)) return null
    return found.takeIf { all -> all.all(programme.pattern::matches) }
}

private val CALLSIGN = Regex("(?=.*[A-Z])(?=.*\\d)[A-Z0-9]+(?:/[A-Z0-9]+)*")

/** Letters, digits and slashes with at least one of the first two. */
fun isCallsign(text: String) = text.length > 2 && CALLSIGN.matches(text)

/** The callsign itself, without where or how someone is on the air. */
fun baseCall(call: String) = call.split('/').reduce { best, part ->
    if (isCallsign(part) && part.length > (if (isCallsign(best)) best.length else 0)) part else best
}

/** The bands that each station was worked on. */
fun workedBands(contacts: List<Contact>): Map<String, Set<String>> =
    contacts.groupBy({ baseCall(it.call) }, { it.band }).mapValues { it.value.toSet() }

/** Megahertz or kilohertz, whichever it must be. */
fun readFrequency(text: String): Double? {
    val n = text.trim().replace(',', '.').toDoubleOrNull()?.takeIf { it > 0 && it.isFinite() } ?: return null
    return ((if (n < 1000) n * 1000 else n) * 1000).roundToLong() / 1000.0
}

fun showFrequency(khz: Double): String = String.format(Locale.ROOT, if (khz % 1 != 0.0) "%.4f" else "%.3f", khz / 1000)

/** The same date all over the world. */
fun dayOf(time: Long): String = Instant.ofEpochMilli(time).atOffset(ZoneOffset.UTC).toLocalDate().toString()

private val CLOCK = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneOffset.UTC)
fun clockOf(time: Long): String = CLOCK.format(Instant.ofEpochMilli(time))

/** What a programme counts a station once for. */
private fun once(programme: Programme, c: Contact) =
    if (programme == Programme.Sota) baseCall(c.call) else listOf(c.call, c.band, c.mode, c.reference).joinToString(" ")

/** The contacts of a day that count, as each day in UTC is an activation of its own. */
fun counted(activation: Activation, contacts: List<Contact>, day: String) = contacts
    .filter { it.activation == activation.id && dayOf(it.time) == day }
    .distinctBy { once(activation.programme, it) }
    .size

/** An earlier contact that this one repeats: the same station, band and mode on the same day. */
fun duplicateOf(c: Contact, contacts: List<Contact>) = contacts.firstOrNull {
    it.id != c.id && it.call == c.call && it.band == c.band && it.mode == c.mode && it.reference == c.reference &&
        it.activation == c.activation && dayOf(it.time) == dayOf(c.time)
}

/** The usual report for a mode. */
fun usualReport(mode: String) = when (mode) {
    "CW", "RTTY", "PSK31" -> "599"
    "SSB", "FM", "AM" -> "59"
    else -> ""
}

package net.fieldcopy.app.log

import java.text.Normalizer
import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.math.roundToLong

// Files that logs are exchanged in. The same as src/log/adif.ts.

/** Modes that ADIF files under another. */
private val SUBMODES = mapOf("FT4" to "MFSK", "JS8" to "MFSK", "PSK31" to "PSK")

private fun utc(pattern: String) = DateTimeFormatter.ofPattern(pattern).withZone(ZoneOffset.UTC)
private val DATE = utc("yyyyMMdd")
private val TIME = utc("HHmmss")
private val CREATED = utc("yyyyMMdd HHmmss")

/** ADIF counts characters, of which only the plain ones are allowed. */
private fun plain(value: String) = Normalizer.normalize(value, Normalizer.Form.NFD)
    .replace(Regex("[\\r\\n\\t]+"), " ")
    .replace(Regex("[^ -~]"), "")
    .trim()

private fun field(name: String, value: String): String? =
    plain(value).takeIf(String::isNotEmpty)?.let { "<$name:${it.length}>$it" }

private fun number(value: Double) = value.toBigDecimal().stripTrailingZeros().toPlainString()

/** `mine` is the park or summit the user was at. */
private fun record(c: Contact, programme: Programme? = null, mine: String = ""): String {
    val time = Instant.ofEpochMilli(c.time)
    val group = SUBMODES[c.mode]
    // Two kinds of place look different enough to tell apart.
    val theirs = when {
        Regex("[A-Z0-9]+-\\d{4,5}").matches(c.reference) -> "POTA"
        Regex("/.+-\\d{3}$").containsMatchIn(c.reference) -> "SOTA"
        else -> null
    }
    return buildList {
        add(field("CALL", c.call))
        add(field("QSO_DATE", DATE.format(time)))
        add(field("TIME_ON", TIME.format(time)))
        add(field("BAND", c.band.replace(" ", "")))
        add(field("FREQ", c.khz?.let { number((it * 1000).roundToLong() / 1e6) } ?: ""))
        add(field("MODE", group ?: if (c.mode == "Other") "" else c.mode))
        add(field("SUBMODE", if (group == null) "" else c.mode))
        add(field("RST_SENT", c.sent))
        add(field("RST_RCVD", c.received))
        add(field("NAME", c.name))
        add(field("QTH", c.place))
        add(field("STATION_CALLSIGN", c.station))
        if (programme != null && mine.isNotEmpty()) {
            add(field("MY_SIG", programme.label))
            add(field("MY_SIG_INFO", mine))
            add(field("MY_${programme.label}_REF", mine))
        }
        if (theirs != null) {
            add(field("SIG", theirs))
            add(field("SIG_INFO", c.reference))
            add(field("${theirs}_REF", c.reference))
        }
        add(field("COMMENT", c.notes))
        add("<EOR>")
    }.filterNotNull().joinToString(" ")
}

private fun file(records: List<String>, now: Long) = listOf(
    "Fieldcopy log",
    field("ADIF_VER", "3.1.4"),
    field("CREATED_TIMESTAMP", CREATED.format(Instant.ofEpochMilli(now))),
    field("PROGRAMID", "Fieldcopy"),
    "<EOH>",
).joinToString("\n") + "\n\n${records.joinToString("\n")}\n"

fun toAdif(contacts: List<Contact>, activations: List<Activation>, now: Long = System.currentTimeMillis()) = file(
    contacts.sortedBy(Contact::time).map { c ->
        val from = activations.firstOrNull { it.id == c.activation }
        record(c, from?.programme, from?.references.orEmpty().joinToString(","))
    },
    now,
)

fun activationToAdif(
    activation: Activation,
    reference: String,
    contacts: List<Contact>,
    now: Long = System.currentTimeMillis(),
) = file(
    contacts.filter { it.activation == activation.id }.sortedBy(Contact::time).map {
        record(it, activation.programme, reference)
    },
    now,
)

/** Named as POTA asks for: callsign, park and date. */
fun fileName(activation: Activation, reference: String) =
    "${activation.station}@$reference-${DATE.format(Instant.ofEpochMilli(activation.from))}.adi".replace('/', '-')

private val TAG = Regex("<([a-z0-9_]+)(?::(\\d+)(?::[^>]*)?)?>", RegexOption.IGNORE_CASE)

private fun recordsOf(source: String) = sequence {
    var at = Regex("<eoh>", RegexOption.IGNORE_CASE).find(source)?.let { it.range.last + 1 } ?: 0
    var fields = mutableMapOf<String, String>()
    while (true) {
        val tag = TAG.find(source, at) ?: break
        at = tag.range.last + 1
        val name = tag.groupValues[1].uppercase()
        val length = tag.groupValues[2]
        if (name == "EOR") {
            yield(fields.toMap())
            fields = mutableMapOf()
        } else if (length.isNotEmpty()) {
            val end = minOf(source.length.toLong(), at + (length.toLongOrNull() ?: 0L)).toInt()
            fields[name] = source.substring(at, end).trim()
            at = end
        }
    }
}

private fun timeOf(date: String?, time: String?): Long? {
    val clock = time.orEmpty().ifEmpty { "0000" }
    if (date == null || !Regex("\\d{8}").matches(date) || !Regex("\\d{4}(\\d\\d)?").matches(clock)) return null
    fun part(text: String, from: Int) = text.substring(from, from + 2).toInt()
    return try {
        LocalDateTime.of(
            date.substring(0, 4).toInt(), part(date, 4), part(date, 6),
            part(clock, 0), part(clock, 2), if (clock.length > 4) part(clock, 4) else 0,
        ).toInstant(ZoneOffset.UTC).toEpochMilli()
    } catch (_: DateTimeException) {
        null
    }
}

class Imported(val contacts: List<Contact>, val activations: List<Activation>, val skipped: Int)

/** Reads the contacts in a file. Those without a callsign or a time are counted as left out. */
fun fromAdif(source: String, id: () -> String): Imported {
    val contacts = mutableListOf<Contact>()
    val activations = linkedMapOf<String, Activation>()
    var skipped = 0
    for (f in recordsOf(source)) {
        val time = timeOf(f["QSO_DATE"], f["TIME_ON"])
        val call = f["CALL"]?.uppercase()
        if (call.isNullOrEmpty() || time == null) {
            skipped++
            continue
        }
        val khz = f["FREQ"]?.toDoubleOrNull()?.takeIf { it > 0 && it.isFinite() }?.let { (it * 1e6).roundToLong() / 1000.0 }
        val station = (f["STATION_CALLSIGN"] ?: f["OPERATOR"] ?: "").uppercase()
        val band = f["BAND"].orEmpty().lowercase()
        val mode = f["SUBMODE"].orEmpty().ifEmpty { f["MODE"].orEmpty() }.uppercase()
        val sota = !f["MY_SOTA_REF"].isNullOrEmpty() || f["MY_SIG"].equals("SOTA", ignoreCase = true)
        val pota = !f["MY_POTA_REF"].isNullOrEmpty() || f["MY_SIG"].equals("POTA", ignoreCase = true)
        val mine = (f["MY_SOTA_REF"] ?: f["MY_POTA_REF"] ?: f["MY_SIG_INFO"] ?: "").uppercase()
        val activation = if (mine.isEmpty() || !(sota || pota)) null else {
            // One for each place and day.
            val key = "$station $mine ${f["QSO_DATE"]}"
            val known = activations[key] ?: Activation(
                id(),
                if (sota) Programme.Sota else Programme.Pota,
                mine.split(Regex("[\\s,]+")).filter(String::isNotEmpty),
                station,
                time,
                time,
            )
            known.copy(from = minOf(known.from, time), to = maxOf(known.to ?: time, time)).also { activations[key] = it }
        }
        contacts += Contact(
            id = id(),
            time = time,
            call = call.take(20),
            khz = khz,
            band = when {
                band.isNotEmpty() -> band.replace(Regex("^([\\d.]+)\\s*(m|cm|mm)$"), "$1 $2")
                khz != null -> bandFor(khz)
                else -> ""
            },
            mode = if (mode == "USB" || mode == "LSB") "SSB" else mode,
            sent = f["RST_SENT"].orEmpty(),
            received = f["RST_RCVD"].orEmpty(),
            name = f["NAME"].orEmpty(),
            place = f["QTH"].orEmpty(),
            reference = (f["POTA_REF"] ?: f["SOTA_REF"] ?: f["SIG_INFO"] ?: "").uppercase(),
            notes = f["COMMENT"] ?: f["NOTES"] ?: "",
            station = station,
            activation = activation?.id,
        )
    }
    return Imported(contacts, activations.values.toList(), skipped)
}

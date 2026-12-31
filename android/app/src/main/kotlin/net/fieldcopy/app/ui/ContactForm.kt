package net.fieldcopy.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenu
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.time.format.FormatStyle
import net.fieldcopy.app.data.LogSettings
import net.fieldcopy.app.decoder.Conversation
import net.fieldcopy.app.decoder.Station
import net.fieldcopy.app.decoder.title
import net.fieldcopy.app.log.Activation
import net.fieldcopy.app.log.BANDS
import net.fieldcopy.app.log.Contact
import net.fieldcopy.app.log.Logbook
import net.fieldcopy.app.log.MODES
import net.fieldcopy.app.log.bandFor
import net.fieldcopy.app.log.baseCall
import net.fieldcopy.app.log.clockOf
import net.fieldcopy.app.log.dayOf
import net.fieldcopy.app.log.duplicateOf
import net.fieldcopy.app.log.isCallsign
import net.fieldcopy.app.log.newId
import net.fieldcopy.app.log.readFrequency
import net.fieldcopy.app.log.showFrequency
import net.fieldcopy.app.log.usualReport

private val DAY = DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withZone(ZoneOffset.UTC)

internal fun showDay(time: Long): String = DAY.format(Instant.ofEpochMilli(time))

/** What the form starts with. */
data class Draft(
    /** Null for one that isn't in the log yet. */
    val id: String? = null,
    /** Null for the time at which it is saved. */
    val time: Long? = null,
    val call: String = "",
    val khz: Double? = null,
    val band: String = "",
    val mode: String? = null,
    val sent: String? = null,
    val received: String? = null,
    val name: String = "",
    val place: String = "",
    val reference: String = "",
    val notes: String = "",
    val station: String? = null,
    val activation: String? = null,
) {
    constructor(c: Contact) : this(
        c.id, c.time, c.call, c.khz, c.band, c.mode, c.sent, c.received, c.name, c.place, c.reference, c.notes,
        c.station, c.activation,
    )
}

private fun timeOf(date: String, time: String): Long? = try {
    LocalDate.parse(date.trim()).atTime(LocalTime.parse(time.trim())).toInstant(ZoneOffset.UTC).toEpochMilli()
} catch (_: DateTimeParseException) {
    null
}

/** A new contact, or one to correct. The same as src/components/ContactForm.tsx. */
@Composable
fun ContactForm(
    draft: Draft,
    log: Logbook,
    defaults: LogSettings,
    activation: Activation?,
    countryOf: (String) -> String?,
    onSave: (Contact, LogSettings) -> Unit,
    onDelete: (() -> Unit)? = null,
) = Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
    var call by rememberSaveable { mutableStateOf(draft.call) }
    var mode by rememberSaveable { mutableStateOf(draft.mode ?: defaults.mode) }
    var sent by rememberSaveable { mutableStateOf(draft.sent ?: usualReport(mode)) }
    var received by rememberSaveable { mutableStateOf(draft.received ?: usualReport(mode)) }
    // One that is known only by its band, as in a file from elsewhere, keeps it.
    var frequency by rememberSaveable {
        mutableStateOf(draft.khz?.let(::showFrequency) ?: if (draft.id != null) "" else defaults.frequency)
    }
    var ownBand by rememberSaveable { mutableStateOf(draft.band) }
    var name by rememberSaveable { mutableStateOf(draft.name) }
    var place by rememberSaveable { mutableStateOf(draft.place) }
    var reference by rememberSaveable { mutableStateOf(draft.reference) }
    var notes by rememberSaveable { mutableStateOf(draft.notes) }
    var now by rememberSaveable { mutableStateOf(draft.time == null) }
    var date by rememberSaveable { mutableStateOf(draft.time?.let(::dayOf) ?: "") }
    var clock by rememberSaveable { mutableStateOf(draft.time?.let(::clockOf) ?: "") }
    var more by rememberSaveable { mutableStateOf(draft.id != null || draft.call.isNotEmpty()) }
    var checked by rememberSaveable { mutableStateOf(false) }

    val khz = readFrequency(frequency)
    val badFrequency = frequency.isNotBlank() && khz == null
    val band = if (khz != null) bandFor(khz) else ownBand
    val time = if (now) System.currentTimeMillis() else timeOf(date, clock)
    val clean = call.filterNot(Char::isWhitespace)
    val badCall = !isCallsign(clean)
    val activationId = if (draft.id != null) draft.activation else activation?.id
    val contact = Contact(
        id = draft.id ?: remember { newId() },
        // An edited contact keeps its seconds unless the time changed.
        time = draft.time?.takeIf { !now && timeOf(date, clock) == it - Math.floorMod(it, 60_000L) } ?: time ?: 0,
        call = clean,
        khz = khz,
        band = band,
        mode = mode,
        sent = sent.trim().uppercase(),
        received = received.trim().uppercase(),
        name = name.trim(),
        place = place.trim(),
        reference = reference.trim(),
        notes = notes.trim(),
        station = draft.station ?: activation?.station ?: defaults.call,
        activation = activationId,
    )

    Field("Callsign", call, Modifier.fillMaxWidth(), Kind.Capitals, if (checked && badCall) "Enter a callsign" else null) {
        call = it
    }
    About(contact.takeIf { !badCall && time != null }, log.contacts, countryOf)
    Pair {
        Field("Sent", sent, half(), Kind.Number) { sent = it }
        Field("Received", received, half(), Kind.Number) { received = it }
    }
    Pair {
        val hint = if (badFrequency) "Such as 14.060" else null
        Field(if (band.isEmpty()) "MHz" else "MHz, $band", frequency, half(), Kind.Number, hint) { frequency = it }
        Select("Mode", if (mode in MODES || mode.isEmpty()) MODES else listOf(mode) + MODES, mode, half()) { next ->
            val before = usualReport(mode)
            if (sent == before) sent = usualReport(next)
            if (received == before) received = usualReport(next)
            mode = next
        }
    }
    if (activation != null || more) {
        val theirs = activation?.programme?.place?.lowercase() ?: "park or summit"
        Field("Their $theirs", reference, Modifier.fillMaxWidth(), Kind.Capitals) { reference = it }
    }
    if (more) {
        if (khz == null) {
            val bands = (listOf("") + BANDS + ownBand).distinct()
            Select("Band", bands, ownBand, Modifier.fillMaxWidth(), empty = "Not set") { ownBand = it }
        }
        Pair {
            Field("Name", name, half(), Kind.Names) { name = it }
            Field("Place", place, half(), Kind.Names) { place = it }
        }
        Field("Notes", notes, Modifier.fillMaxWidth(), Kind.Words) { notes = it }
        if (draft.time == null) {
            SwitchRow("Use the current time", null, now) { on ->
                now = on
                date = dayOf(System.currentTimeMillis())
                clock = clockOf(System.currentTimeMillis())
            }
        }
        if (!now) {
            val hint = if (time == null) "Such as 2026-12-30 and 14:05" else null
            Pair {
                Field("Date, UTC", date, half(), Kind.Number, hint) { date = it }
                Field("Time, UTC", clock, half(), Kind.Number, hint?.let { "" }) { clock = it }
            }
        }
    }
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        if (onDelete != null) TextButton(onDelete) { Text("Delete") }
        else if (draft.call.isEmpty()) TextButton({ more = !more }) { Text(if (more) "Fewer details" else "More details") }
        Spacer(Modifier.weight(1f))
        Button({
            checked = true
            if (!badCall && time != null && !badFrequency) {
                val kept = if (draft.id == null && draft.call.isEmpty()) defaults.copy(frequency = frequency, mode = mode) else defaults
                onSave(contact, kept)
            }
        }) { Text(if (draft.id == null) "Log contact" else "Save") }
    }
}

/** The country, and whether the station was worked before. */
@Composable
private fun About(contact: Contact?, contacts: List<Contact>, countryOf: (String) -> String?) {
    if (contact == null) return
    val twice = duplicateOf(contact, contacts)
    val earlier = contacts.filter { it.id != contact.id && baseCall(it.call) == baseCall(contact.call) }
    val name = earlier.firstOrNull { it.name.isNotEmpty() }?.name
    val worked = earlier.firstOrNull()?.let { last ->
        val times = if (earlier.size == 1) "once" else "${earlier.size} times"
        val band = if (last.band.isEmpty()) "" else ", ${last.band}"
        "${if (name == null) "Worked" else "$name, worked"} $times, last on ${showDay(last.time)}$band"
    }
    val text = if (twice != null) "Already logged at ${clockOf(twice.time)} UTC on this band and mode"
    else listOfNotNull(countryOf(contact.call), worked).joinToString(". ")
    if (text.isEmpty()) return
    val colors = MaterialTheme.colorScheme
    Text(
        text,
        color = if (twice != null) colors.error else colors.onSurfaceVariant,
        style = MaterialTheme.typography.bodyMedium,
    )
}

enum class Kind { Capitals, Names, Words, Number }

@Composable
fun Field(
    label: String,
    value: String,
    modifier: Modifier,
    kind: Kind,
    error: String? = null,
    hint: String? = null,
    onChange: (String) -> Unit,
) = OutlinedTextField(
    value,
    { onChange(if (kind == Kind.Capitals) it.uppercase() else it) },
    modifier,
    label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
    isError = error != null,
    supportingText = (error ?: hint)?.takeIf(String::isNotEmpty)?.let { { Text(it) } },
    keyboardOptions = KeyboardOptions(
        capitalization = when (kind) {
            Kind.Capitals -> KeyboardCapitalization.Characters
            Kind.Names -> KeyboardCapitalization.Words
            Kind.Words -> KeyboardCapitalization.Sentences
            Kind.Number -> KeyboardCapitalization.None
        },
        autoCorrectEnabled = kind == Kind.Words,
        // Dates, times and reports have other signs than digits too.
        keyboardType = if (kind == Kind.Number) KeyboardType.Phone else KeyboardType.Text,
    ),
    singleLine = kind != Kind.Words,
)

@Composable
private fun Pair(content: @Composable RowScope.() -> Unit) =
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp), content = content)

@Composable
private fun RowScope.half() = Modifier.weight(1f)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun Select(
    label: String,
    options: List<String>,
    value: String,
    modifier: Modifier,
    empty: String = "",
    onChange: (String) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(open, { open = it }, modifier) {
        OutlinedTextField(
            value.ifEmpty { empty },
            {},
            Modifier.fillMaxWidth().menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable),
            readOnly = true,
            label = { Text(label) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
            singleLine = true,
        )
        ExposedDropdownMenu(open, { open = false }) {
            for (option in options) {
                DropdownMenuItem({ Text(option.ifEmpty { empty }) }, {
                    open = false
                    onChange(option)
                })
            }
        }
    }
}

/** A contact with a station in a conversation, as far as it is known. */
fun heardFrom(station: Station, talk: Conversation, own: String): Draft {
    val me = talk.stations.firstOrNull { it.call != null && own.isNotEmpty() && baseCall(it.call) == baseCall(own) }
    // As numbers, where 9 and 0 were cut to N and T.
    fun digits(report: String?) = report?.replace('N', '9')?.replace('T', '0')
    return Draft(
        time = talk.messages.firstOrNull { it.station == station.id }?.from?.toLong(),
        call = station.call.orEmpty(),
        name = title(station.name.orEmpty()),
        place = title(station.place.orEmpty()),
        mode = "CW",
        sent = digits(station.report),
        received = digits(me?.report),
    )
}

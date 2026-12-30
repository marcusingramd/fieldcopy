package net.fieldcopy.app

import java.io.File
import java.time.Instant
import net.fieldcopy.app.decoder.json
import net.fieldcopy.app.log.Activation
import net.fieldcopy.app.log.Contact
import net.fieldcopy.app.log.Countries
import net.fieldcopy.app.log.Logbook
import net.fieldcopy.app.log.Programme
import net.fieldcopy.app.log.activationToAdif
import net.fieldcopy.app.log.baseCall
import net.fieldcopy.app.log.counted
import net.fieldcopy.app.log.duplicateOf
import net.fieldcopy.app.log.fromAdif
import net.fieldcopy.app.log.isCallsign
import net.fieldcopy.app.log.missing
import net.fieldcopy.app.log.readFrequency
import net.fieldcopy.app.log.readReferences
import net.fieldcopy.app.log.toAdif
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private fun at(text: String) = Instant.parse(text).toEpochMilli()

/** The same as tests/log.test.ts. */
class LogTest {
    private var n = 0
    private fun id() = "${n++}"
    private fun contact() = Contact(
        id(), at("2026-12-30T14:05:09Z"), "W1ABC", 14060.0, "20 m", "CW", "599", "579", station = "K1XYZ",
    )
    private val park = Activation(
        "p", Programme.Pota, listOf("US-0001", "US-4567"), "K1XYZ/P", at("2026-12-30T14:00:00Z"),
    )

    @Test
    fun readsWhatIsTyped() {
        assertEquals(listOf(14060.0, 7035.5, null), listOf("14.060", "7035.5", "x").map(::readFrequency))
        assertEquals(listOf("US-0001", "US-4567"), readReferences(Programme.Pota, "us-0001, us-4567"))
        assertNull(readReferences(Programme.Pota, "W4C/WM-001"))
        assertEquals(listOf("W4C/WM-001"), readReferences(Programme.Sota, "w4c/wm-001"))
        val calls = listOf("W1ABC", "EA8/DL1ABC/P", "HELLO", "123", "W1/")
        assertEquals(listOf(true, true, false, false, false), calls.map(::isCallsign))
        assertEquals(listOf("DL1ABC", "W1ABC", "G4X"), listOf("EA8/DL1ABC/P", "W1ABC/7", "G4X").map(::baseCall))
    }

    @Test
    fun countsWhatAParkOrSummitNeeds() {
        val log = listOf(
            contact().copy(activation = "p"),
            contact().copy(activation = "p"),
            contact().copy(activation = "p", band = "40 m"),
            contact().copy(activation = "p", reference = "US-0009"),
            contact().copy(activation = "p", time = at("2026-12-31T00:00:01Z")),
            contact(),
        )
        assertEquals(3, counted(park, log, "2026-12-30"))
        assertEquals(1, counted(park, log, "2026-12-31"))
        assertEquals(1, counted(park.copy(programme = Programme.Sota), log, "2026-12-30"))
        assertEquals(log[0], duplicateOf(contact().copy(activation = "p"), log))
        assertNull(duplicateOf(contact().copy(mode = "SSB"), log))
    }

    @Test
    fun writesAdifAndReadsItBack() {
        val log = listOf(
            contact().copy(activation = "p", name = "José", place = "Boston", notes = "a <b:3> c", reference = "US-0009"),
            contact().copy(call = "F5ABC", mode = "FT4", khz = null, band = "70 cm"),
        )
        val text = toAdif(log, listOf(park))
        assertTrue(text, "<CALL:5>W1ABC <QSO_DATE:8>20261230 <TIME_ON:6>140509 <BAND:3>20m <FREQ:5>14.06 <MODE:2>CW" in text)
        assertTrue("<MODE:4>MFSK <SUBMODE:3>FT4" in text)
        val back = fromAdif(text, ::id)
        fun bare(c: Contact) = c.copy(id = "", activation = null)
        assertEquals(log.map { bare(it).copy(name = it.name.replace("é", "e")) }, back.contacts.map(::bare))
        assertEquals(park.references, back.activations[0].references)
        assertEquals(back.activations[0].id, back.contacts[0].activation)
        // A second time, there is nothing new.
        val known = Logbook(true, contacts = log, activations = listOf(park))
        assertEquals(emptyList<Contact>() to emptyList<Activation>(), missing(back, known))
        val none = missing(back, Logbook(true, activations = listOf(park.copy(station = "K1XYZ"))))
        assertEquals(listOf("p", null), none.first.map(Contact::activation))
    }

    @Test
    fun makesAFileForOnePark() {
        val text = activationToAdif(park, "US-4567", listOf(contact().copy(activation = "p"), contact()))
        assertEquals(2, text.split("<EOR>").size)
        assertTrue("<MY_SIG:4>POTA <MY_SIG_INFO:7>US-4567" in text)
    }

    @Test
    fun leavesOutWhatItCannotUse() {
        val read = fromAdif("<CALL:4>W1AB<QSO_DATE:8>20200101<EOR> <QSO_DATE:8>20200101<EOR> <CALL:4>W1AB<QSO_DATE:8>20201399<EOR>", ::id)
        assertEquals(1 to 2, read.contacts.size to read.skipped)
    }

    @Test
    fun savesAsTheSiteDoes() {
        val site = """{"id":"a","time":1798639509000,"call":"W1ABC","khz":14060,"band":"20 m","mode":"CW","sent":"599",
            "received":"579","name":"","place":"","reference":"","notes":"","station":"K1XYZ"}"""
        assertEquals(contact().copy(id = "a"), json.decodeFromString<Contact>(site))
        assertTrue("\"programme\":\"pota\"" in json.encodeToString(park))
    }

    @Test
    fun tellsCountries() {
        val countries = Countries(File("../../src/shack/entities.ts").readText())
        val calls = listOf("K1ABC", "VK7WW", "EA8/DL1ABC", "DL1ABC/P", "K1ABC/MM", "HELLO")
        assertEquals(listOf("Australia", null, null), listOf(1, 4, 5).map { countries.of(calls[it]) })
        assertEquals(countries.of("EA8XYZ"), countries.of(calls[2]))
        assertEquals(countries.of("DL9XYZ"), countries.of(calls[3]))
        assertTrue(countries.of(calls[0]) != null)
    }
}

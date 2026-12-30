package net.fieldcopy.app

import net.fieldcopy.app.decoder.Copy
import net.fieldcopy.app.text.Part
import net.fieldcopy.app.text.changes
import net.fieldcopy.app.text.pieces
import net.fieldcopy.app.text.unheard
import org.junit.Assert.assertEquals
import org.junit.Test

class ChangesTest {
    private fun marked(parts: List<Part>) = parts.filter(Part::changed).map { it.text.trim() }

    @Test
    fun marksWhatWasCorrected() {
        val parts = changes("TNX FE R CALL QTH BOSTPN BOSTON", "TNX FER CALL QTH BOSTON BOSTON")
        assertEquals("TNX FER CALL QTH BOSTON BOSTON", parts.joinToString("") { it.text })
        assertEquals(listOf("TNX ", "FER ", "CALL QTH ", "BOSTON ", "BOSTON"), parts.map(Part::text))
        assertEquals(listOf(false, true, false, true, false), parts.map(Part::changed))
        assertEquals(emptyList<String>(), marked(changes("CQ DE K1ABC K", "CQ DE K1ABC K")))
    }

    @Test
    fun marksCallsignsThatWereNotHeard() {
        val summary = "K1ABC (Bob) gave W2XYZ a report of 599, and\nK1ABD answered."
        val parts = unheard("W2XYZ DE K1ABC UR 599 NAME BOB", summary)
        assertEquals(summary, parts.joinToString("") { it.text })
        assertEquals(listOf("K1ABD"), marked(parts))
    }

    @Test
    fun cutsBetweenWords() {
        assertEquals(listOf("AAA BBB", "CCC"), pieces("AAA BBB  CCC ", 7))
        assertEquals(emptyList<String>(), pieces(" ", 7))
    }

    @Test
    fun joinsWithOneSpace() {
        assertEquals(Copy("CQ DE", "99999"), Copy("CQ ", "999") + Copy(" DE", "199"))
        assertEquals("DE K1ABC", Copy("CQ DE K1ABC", "99999999999").latest(9).text)
    }
}

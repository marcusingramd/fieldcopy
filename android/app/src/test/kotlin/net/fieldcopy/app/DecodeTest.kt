package net.fieldcopy.app

import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random
import kotlinx.serialization.builtins.ListSerializer
import net.fieldcopy.app.data.DecoderSettings
import net.fieldcopy.app.data.Mode
import net.fieldcopy.app.decoder.Copy
import net.fieldcopy.app.decoder.Details
import net.fieldcopy.app.decoder.Message
import net.fieldcopy.app.decoder.Native
import net.fieldcopy.app.decoder.json
import net.fieldcopy.app.ui.VALUES
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

private const val RATE = 48_000
private const val DIT = RATE * 6 / 100

/** Decodes with android/core, built for this computer. */
class DecodeTest {
    private fun morse(codes: String): ShortArray {
        val key = codes.map { if (it == '.') "10" else if (it == '-') "1110" else if (it == ' ') "00" else "0000" }.joinToString("")
        val noise = Random(1)
        return ShortArray((key.length + 40) * DIT) { i ->
            val on = key.getOrNull(i / DIT - 20) == '1'
            val tone = if (on) sin(2 * PI * 600 * i / RATE) * 6000 else 0.0
            (tone + noise.nextInt(-300, 300)).toInt().toShort()
        }
    }

    private fun decode(mode: Mode): String {
        val handle = Native.open("\"${mode.id}\"")
        assertTrue(handle != 0L)
        json.decodeFromString<Details>(Native.details(handle)!!)
        assertEquals("[]", Native.set(handle, json.encodeToString(DecoderSettings())))
        var copy = Copy()
        var pending = Copy()
        fun take(messages: String?) {
            for (message in json.decodeFromString(ListSerializer(Message.serializer()), messages!!)) {
                if (message !is Message.Result) continue
                copy += message.copy
                pending = message.pending
            }
        }
        val sound = morse("-.-. --.-/-.. ./-.- .---- .- -... -.-./-.-")
        val block = RATE / 5
        for (from in sound.indices step block) {
            val part = sound.copyOfRange(from, minOf(from + block, sound.size))
            Native.hear(handle, part, part.size, RATE)
            take(Native.tick(handle, from * 1000.0 / RATE))
        }
        assertTrue(Native.picture(handle, FloatArray(60 * VALUES)) > 0)
        take(Native.end(handle, sound.size * 1000.0 / RATE))
        Native.close(handle)
        return (copy + pending).text.trim()
    }

    @Test
    fun fast() = assertEquals("CQ DE K1ABC K", decode(Mode.Fast))

    @Test
    fun accurate() = assertEquals("CQ DE K1ABC K", decode(Mode.Accurate))
}

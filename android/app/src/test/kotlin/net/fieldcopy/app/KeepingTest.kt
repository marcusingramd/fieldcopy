package net.fieldcopy.app

import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import net.fieldcopy.app.data.DecoderSettings
import net.fieldcopy.app.data.Mode
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.data.Theme
import net.fieldcopy.app.data.backup
import net.fieldcopy.app.data.Entry
import net.fieldcopy.app.data.LogPart
import net.fieldcopy.app.data.Part
import net.fieldcopy.app.data.openBackup
import net.fieldcopy.app.data.readBackup
import net.fieldcopy.app.data.writeArchive
import net.fieldcopy.app.decoder.Copy
import net.fieldcopy.app.decoder.Heard
import net.fieldcopy.app.decoder.Message
import net.fieldcopy.app.decoder.Recording
import net.fieldcopy.app.decoder.Recordings
import net.fieldcopy.app.decoder.toPassages
import net.fieldcopy.app.learn.Experience
import net.fieldcopy.app.learn.Points
import net.fieldcopy.app.learn.Progress
import net.fieldcopy.app.learn.Scores
import net.fieldcopy.app.learn.Stats
import net.fieldcopy.app.log.Activation
import net.fieldcopy.app.log.Contact
import net.fieldcopy.app.log.Programme
import net.fieldcopy.app.sound.SoundSettings
import net.fieldcopy.app.sound.ToneKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class KeepingTest {
    private fun until(done: () -> Boolean) {
        repeat(200) { if (done()) return else Thread.sleep(20) }
        error("It took too long")
    }

    @Test
    fun recordings() {
        val folder = File("build/recordings-test").apply {
            deleteRecursively()
            mkdirs()
        }
        // One that was cut off, with half a line at its end.
        File(folder, "1000.wav").writeBytes(ByteArray(44 + 19_200))
        File(folder, "1000.notes").writeText("{\"mode\":\"accurate\"}\n{\"at\":0.9,\"text\":\"E\",\"ago\":0.1}\n{\"at\":1")
        Recordings.open(folder)
        until { Recordings.all.value != null }
        assertEquals(listOf(1.0), Recordings.all.value!!.map(Recording::seconds))

        Recordings.start(Mode.Fast, DecoderSettings(hz = 600))
        val sound = ShortArray(960) { (it - 480).toShort() }
        repeat(30) { i ->
            Recordings.hear(sound)
            if (i == 15) Recordings.note(Message.Result(Copy("CQ ", "999"), Copy(), 600.0, 20.0, 0.5))
        }
        assertEquals(3, Recordings.seconds.value)
        Recordings.stop("K")
        assertNull(Recordings.seconds.value)
        until { Recordings.all.value!!.size == 2 }
        val made = Recordings.all.value!!.first()
        assertEquals(3.0, made.seconds, 0.0)
        Recordings.split(made)
        until { Recordings.all.value!!.first().passages != null }
        val passage = Recordings.all.value!!.first().passages!!.single()
        assertEquals("CQ K", passage.text)
        Recordings.correct(made.id, listOf(passage.copy(text = "CQ KN ", checked = true)))

        val file = ByteArrayOutputStream().also { Recordings.write(Recordings.all.value!!.first(), it) }.toByteArray()
        fun number(at: Int) = ByteBuffer.wrap(file, at, 4).order(ByteOrder.LITTLE_ENDIAN).int
        assertEquals(file.size - 8, number(4))
        assertEquals(30 * 960 * 2, number(40))
        assertEquals(-480, ByteBuffer.wrap(file, 44, 2).order(ByteOrder.LITTLE_ENDIAN).short.toInt())
        val end = file.copyOfRange(44 + number(40), file.size).decodeToString()
        assertTrue(end, end.startsWith("fcpy") && "\"text\":\"CQ KN\"" in end && "\"source\":\"microphone\"" in end)
        file.inputStream().use { File("build/recording.wav").writeBytes(it.readBytes()) }

        // Into a backup and out of it again.
        val zip = ByteArrayOutputStream()
        writeArchive(zip, backup(null, null, null, null), Recordings.all.value!!)
        File("build/backup.zip").writeBytes(zip.toByteArray())
        val opened = openBackup { zip.toByteArray().inputStream() }!!
        assertEquals(listOf(Part.Recordings), opened.parts)
        assertEquals(2, opened.recordings)
        val before = Recordings.all.value!!
        Recordings.delete(made.id)
        opened.addRecordings()
        assertEquals(before, Recordings.all.value)
        assertNull(openBackup { "PK no".byteInputStream() })
        // One that the site made.
        File("build/site.zip").takeIf(File::exists)?.let { site ->
            assertEquals(listOf(Part.Progress, Part.Log, Part.Settings, Part.Recordings), openBackup { site.inputStream() }!!.parts)
        }

        Recordings.delete(made.id)
        until { folder.list()!!.toList() == listOf("1000.wav") }
    }

    @Test
    fun passages() {
        val heard = listOf(Heard(3.0, "CQ ", ago = 0.5), Heard(4.0, "DE", ago = 0.5), Heard(9.0, "K1ABC", ago = 0.5))
        val found = toPassages(heard, "", Mode.Fast, 10.0)
        assertEquals(listOf("CQ DE", "K1ABC"), found.map { it.decoded })
        assertEquals(listOf(1.3 to 3.9, 7.3 to 8.9), found.map { it.from to it.to })
    }

    private val settings = Settings(
        Mode.Conversation, DecoderSettings(7, hz = 650), false, sound = SoundSettings(25, 12, tone = ToneKind.Hum), theme = Theme.Dark,
    )
    private val progress = Progress(
        Experience.Alphabet, chars = mapOf("E" to Stats(4, 3, "1011")), codes = mapOf("CQ" to Stats(1, 1, "1")),
        scores = Scores(simple = mapOf(0 to 0.95)), points = Points(words = 120),
    )
    private val contact = Contact("a", 1_798_632_840_000, "W2XYZ", band = "20 m", activation = "b")
    private val activation = Activation("b", Programme.Pota, listOf("US-0001"), "K1XYZ", 1_798_632_000_000)

    @Test
    fun backups() {
        val text = backup(settings, progress, LogPart(listOf(contact), listOf(activation)), listOf(Entry(5, "CQ")))
        File("build/backup.json").writeText(text)
        val read = readBackup(text)!!
        assertEquals(settings.copy(history = true), read.settings!!(Settings(history = true)))
        assertEquals(progress, read.progress)
        assertEquals(LogPart(listOf(contact), listOf(activation)), read.log)
        assertEquals(listOf(Entry(5, "CQ")), read.texts)
        val some = readBackup(backup(null, null, null, listOf(Entry(5, "CQ"))))!!
        assertEquals(listOf(null, null, null), listOf(some.progress, some.settings, some.log))
    }

    @Test
    fun damagedBackups() {
        assertNull(readBackup("CQ"))
        assertNull(readBackup("{\"version\":1}"))
        val read = readBackup(
            """{"version":1,"settings":{"wpm":900,"tone":"loud","decoder":{"mode":7}},"log":{"contacts":[{"id":"x"},4]},
            "progress":{"mode":"other","chars":{"E":{"seen":-1,"correct":3,"recent":"1x"},"EE":{"seen":1}}}}""",
        )!!
        assertEquals(Settings(sound = SoundSettings(wpm = 40)), read.settings!!(Settings()))
        assertEquals(Progress(Experience.New, chars = mapOf("E" to Stats(0, 0, "1"))), read.progress)
        assertTrue(read.log!!.contacts.isEmpty())
    }
}

package net.fieldcopy.app

import kotlin.math.log2
import kotlin.math.roundToInt
import kotlin.random.Random
import net.fieldcopy.app.decoder.json
import net.fieldcopy.app.learn.ALL
import net.fieldcopy.app.learn.ALL_CODES
import net.fieldcopy.app.learn.BestSpeed
import net.fieldcopy.app.learn.CODE_LEVELS
import net.fieldcopy.app.learn.Clock
import net.fieldcopy.app.learn.CopyKind
import net.fieldcopy.app.learn.CopyRound
import net.fieldcopy.app.learn.Experience
import net.fieldcopy.app.learn.Falling
import net.fieldcopy.app.learn.FallingGame
import net.fieldcopy.app.learn.Field
import net.fieldcopy.app.learn.KeyType
import net.fieldcopy.app.learn.Keyed
import net.fieldcopy.app.learn.Keyer
import net.fieldcopy.app.learn.KeyingMode
import net.fieldcopy.app.learn.KeyingRound
import net.fieldcopy.app.learn.KeyingSettings
import net.fieldcopy.app.learn.Length
import net.fieldcopy.app.learn.Lesson
import net.fieldcopy.app.learn.Lever
import net.fieldcopy.app.learn.Mark
import net.fieldcopy.app.learn.Order
import net.fieldcopy.app.learn.Over
import net.fieldcopy.app.learn.Progress
import net.fieldcopy.app.learn.Qso
import net.fieldcopy.app.learn.QsoKind
import net.fieldcopy.app.learn.ROUND
import net.fieldcopy.app.learn.SPEED_ROUND
import net.fieldcopy.app.learn.Sender
import net.fieldcopy.app.learn.SpeedRound
import net.fieldcopy.app.learn.Timing
import net.fieldcopy.app.learn.Token
import net.fieldcopy.app.learn.Track
import net.fieldcopy.app.learn.betterSpeed
import net.fieldcopy.app.learn.buildRound
import net.fieldcopy.app.learn.codeOf
import net.fieldcopy.app.learn.compare
import net.fieldcopy.app.learn.copiedCount
import net.fieldcopy.app.learn.decode
import net.fieldcopy.app.learn.encode
import net.fieldcopy.app.learn.handsOver
import net.fieldcopy.app.learn.keyedText
import net.fieldcopy.app.learn.nextSpeed
import net.fieldcopy.app.learn.prosignsFrom
import net.fieldcopy.app.learn.readKeyed
import net.fieldcopy.app.learn.signals
import net.fieldcopy.app.learn.tokenAt
import net.fieldcopy.app.learn.worth
import net.fieldcopy.app.sound.RATE
import net.fieldcopy.app.sound.SoundSettings
import net.fieldcopy.app.sound.Span
import net.fieldcopy.app.sound.Tone
import net.fieldcopy.app.sound.ToneKind
import net.fieldcopy.app.sound.Voice
import net.fieldcopy.app.sound.spansOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LearnTest {
    private fun Lesson.play(progress: Progress, silent: Boolean = false, answer: (Int) -> Boolean = { true }): Progress {
        var now = progress
        var asked = 0
        while (step != null) {
            val x = step!!
            if (!x.teach) {
                val wrong = if (track == Track.Codes) x.choices.first { it != x.answer } else "#"
                now = respond(if (answer(asked++)) x.answer else wrong, silent)!!(now)
            }
            advance()
        }
        return now.scored(track, level, score)
    }

    @Test
    fun morse() {
        assertEquals("... --- ... / . -", encode(" sos  et "))
        assertEquals("SOS ET", decode("... --- ... / . -"))
        assertEquals("A\uFFFD", decode("·– ......."))
        assertEquals(listOf(".-.-."), signals("<AR>"))
        assertEquals(ALL.length, ALL.map(::codeOf).toSet().size)
    }

    @Test
    fun levels() {
        for (order in Order.entries) assertEquals(ALL.toSet(), order.levels.joinToString("").toSet())
        assertEquals(ALL_CODES, CODE_LEVELS.flatMap { it.items })
        assertEquals(ALL_CODES.size, ALL_CODES.map { it.id }.toSet().size)
        assertTrue(CODE_LEVELS.all { it.items.size in 3..4 })
    }

    @Test
    fun timing() {
        // PARIS and the gap after it take three seconds at 20 WPM.
        val spans = spansOf("PARIS PARIS", SoundSettings(wpm = 20, effectiveWpm = 20), 0.0)
        assertEquals(3.0 * RATE, spans[spans.size / 2].from.toDouble(), 2.0)
        val slow = spansOf("PARIS PARIS", SoundSettings(wpm = 20, effectiveWpm = 10), 0.0)
        assertEquals(6.0 * RATE, slow[slow.size / 2].from.toDouble(), 2.0)
        assertEquals(slow[0].to, spans[0].to)
        assertEquals(0.06, SoundSettings().duration("E"), 1e-9)
    }

    @Test
    fun tones() {
        for (kind in ToneKind.entries) {
            val voice = Voice(kind, 600.0, 0.4, listOf(Span(4800, 14400)))
            val out = FloatArray(19200)
            voice.add(out)
            assertTrue(voice.ended)
            assertTrue("$kind", out.take(4800).all { it == 0f } && out.drop(14400).all { it == 0f })
            val loud = out.slice(6000 until 13000).maxOf { kotlin.math.abs(it) }
            assertTrue("$kind $loud", loud in 0.1f..0.6f)
            // It starts softly, without a click.
            assertTrue("$kind", kotlin.math.abs(out[4801]) < 0.01f)
        }
        val held = Voice(ToneKind.Clean, 600.0, 0.4).apply { down = true }
        held.add(FloatArray(480))
        assertFalse(held.ended)
        held.cut()
        held.add(FloatArray(480))
        assertTrue(held.ended && held.interrupted)
    }

    @Test
    fun lesson() {
        val lesson = Lesson(Track.Simple, 0, Progress(), Random(1))
        assertEquals(listOf("E", "T"), listOf(lesson.step!!.id).also { lesson.advance() } + lesson.step!!.id)
        val done = Lesson(Track.Simple, 0, Progress(), Random(1)).play(Progress())
        assertEquals(1.0, done.scores.simple[0])
        assertTrue(done.isMastered('E') && done.isMastered('T'))
        assertTrue(done.isUnlocked(Order.Simple, 1) && !done.isUnlocked(Order.Simple, 2))
        // Nothing to teach the second time.
        assertFalse(Lesson(Track.Simple, 0, done, Random(1)).step!!.teach)
    }

    @Test
    fun missesComeBackAndTheBarStays() {
        val lesson = Lesson(Track.Koch, 0, Progress(), Random(2))
        repeat(2) { lesson.advance() }
        val asked = lesson.step!!.id
        lesson.respond(if (asked == "K") "M" else "K", false)
        assertTrue(lesson.wrong)
        assertEquals(0, lesson.position)
        assertNull(lesson.respond(asked, false))
        lesson.advance()
        val failed = Lesson(Track.Koch, 0, Progress(), Random(2))
        failed.play(Progress()) { it % 4 != 0 }
        assertEquals(failed.total, failed.position)
        assertFalse(failed.passed)
    }

    @Test
    fun silentAnswersDoNotCount() {
        val done = Lesson(Track.Simple, 0, Progress(), Random(1)).play(Progress(), silent = true)
        assertEquals(setOf("E", "T"), done.chars.keys)
        assertEquals(0, done.mastered)
    }

    @Test
    fun codes() {
        val lesson = Lesson(Track.Codes, 1, Progress(), Random(3))
        assertEquals("Prosigns level 2", lesson.name)
        val done = lesson.play(Progress())
        assertTrue(done.isCodeLevelDone(1))
        assertTrue(CODE_LEVELS[1].items.all(done::isLearned))
        for (seed in 0..20) {
            val x = Lesson(Track.Codes, 4, Progress(), Random(seed))
            while (x.step?.teach == true) x.advance()
            assertEquals(4, x.step!!.choices.toSet().size)
            assertTrue(x.step!!.answer in x.step!!.choices)
        }
    }

    @Test
    fun words() {
        assertEquals(listOf(true, false, true), compare("CAT", "CT"))
        assertEquals(1, copiedCount("CAT", "CAXX"))
        val new = Progress(experience = Experience.New)
        assertTrue(buildRound(new, CopyKind.Words, Random(1)).all { word -> word.all { it in "ET" } })
        val all = Progress(experience = Experience.Alphabet)
        assertEquals(ROUND, buildRound(all, CopyKind.Words, Random(1)).toSet().size)
        assertTrue(buildRound(all, CopyKind.Callsigns, Random(1)).all { Regex("[A-Z0-9]+[0-9][A-Z]{2,3}").matches(it) })
    }

    @Test
    fun copyRound() {
        val all = Progress(experience = Experience.Alphabet)
        val round = CopyRound(CopyKind.Words, all, 10, Random(4))
        var expected = 0.0
        var asked = 0
        while (round.word != null) {
            val word = round.word!!
            if (asked == 1) round.hearAgain()
            (if (asked == 0) "#" else word).forEach(round::add)
            if (asked in 1..9) expected += word.length * log2(36.0) / if (asked == 1) 2 else 1
            round.submit(false)
            round.advance()
            asked++
        }
        // The missed one came back, without points.
        assertEquals(ROUND + 1, asked)
        assertEquals(ROUND - 1, round.right)
        assertTrue(expected.roundToInt() >= round.points.roundToInt() && round.points > expected * 0.7)
    }

    @Test
    fun speed() {
        assertEquals(14, nextSpeed(12, listOf(true, true)))
        assertEquals(13, nextSpeed(12, listOf(false, true)))
        assertEquals(10, nextSpeed(12, listOf(true, false)))
        assertEquals(BestSpeed(12, 36), betterSpeed(BestSpeed(20, 2), BestSpeed(12, 36)))
        val round = SpeedRound(Progress(experience = Experience.Alphabet), 10, Random(5))
        repeat(SPEED_ROUND) {
            if (round.speed <= 15) round.word!!.forEach(round::add)
            round.submit(false)
            round.advance()
        }
        assertNull(round.word)
        assertTrue("${round.reached}", round.reached in 14..16)
    }

    @Test
    fun falling() {
        var progress = Progress(experience = Experience.Alphabet)
        val heard = mutableListOf<Falling>()
        val game = FallingGame({ progress }, { SoundSettings() }, { progress = it(progress) }, heard::add, Random(6))
        repeat(20) { game.tick(0.05) }
        assertEquals(1, heard.size)
        assertEquals(heard[0].id, game.respond(heard[0].char)!!.id)
        assertEquals(worth(36, 10), game.points, 1e-9)
        assertEquals(1, progress.chars.getValue("${heard[0].char}").correct)
        // Nothing falls, so a key costs nothing.
        game.respond('E')
        assertEquals(5, game.lives)
        repeat(4000) { game.tick(0.05) }
        assertTrue(game.over)
        assertTrue(game.missed.isNotEmpty())
    }

    @Test
    fun readsWhatTheWebsiteSaves() {
        val text = """{"experience":"alphabet","mode":"koch","chars":{"K":{"seen":9,"correct":9,"recent":"111111111"},
            "~":{"seen":1,"correct":1,"recent":"1"}},"codes":{},"scores":{"simple":{"0":0.95},"koch":{},"codes":{}},
            "points":{"falling":120,"words":0,"callsigns":0,"keyedCharacters":0,"keyedWords":0,"contact":0,"contest":0,
            "pileup":0},"speed":{"wpm":18,"characters":36}}"""
        val progress = json.decodeFromString<Progress>(text).cleaned()
        assertEquals(Order.Koch, progress.mode)
        assertEquals(setOf("K"), progress.chars.keys)
        assertTrue(progress.isMastered('K') && progress.isDone(Order.Simple, 0))
        assertEquals(progress, json.decodeFromString<Progress>(json.encodeToString(progress)))
        assertTrue(json.encodeToString(progress).contains(""""simple":{"0":0.95}"""))
    }

    /** Time that only passes when told to. */
    private class Hands(val type: KeyType, val keying: KeyingSettings = KeyingSettings(type = type, wpm = 20)) : Clock, Keyed {
        private data class Alarm(val at: Double, val action: () -> Unit)

        private val alarms = mutableListOf<Alarm>()
        override var now = 1.0
        val text = StringBuilder()
        var timing = Timing()
        val keyer = Keyer(this, { keying }, { quiet }, this)

        override fun after(seconds: Double, action: () -> Unit): () -> Unit {
            val alarm = Alarm(now + seconds, action).also(alarms::add)
            return { alarms -= alarm }
        }

        fun pass(seconds: Double) {
            val until = now + seconds
            while (true) {
                val next = alarms.filter { it.at <= until }.minByOrNull { it.at } ?: break
                alarms -= next
                now = next.at
                next.action()
            }
            now = until
        }

        override fun onChar(code: String, marks: List<Mark>) {
            text.append(keyedText(listOf(readKeyed(code))))
        }

        override fun onWord() {
            text.append(' ')
        }

        override fun onLength(kind: Length, seconds: Double) {
            timing = timing.add(kind, seconds, keying.ditLength)
        }
    }

    @Test
    fun straightKey() {
        val hands = Hands(KeyType.Straight)
        for (word in listOf("PARIS", "<BT>", "73")) {
            for (code in signals(word)) {
                for (symbol in code) {
                    hands.keyer.press(Lever.Straight)
                    hands.pass(if (symbol == '-') 0.18 else 0.06)
                    hands.keyer.release(Lever.Straight)
                    hands.pass(0.06)
                }
                hands.pass(0.12)
            }
            hands.pass(0.24)
        }
        hands.pass(1.0)
        assertEquals("PARIS <BT> 73 ", hands.text.toString())
        assertEquals(20.0, hands.timing.wpm!!, 0.1)
        assertEquals(0.42, hands.timing.typical(Length.Word)!!, 0.001)
    }

    @Test
    fun paddles() {
        val hands = Hands(KeyType.Paddles)
        // Squeezed, they alternate: C.
        hands.keyer.press(Lever.Dah)
        hands.pass(0.01)
        hands.keyer.press(Lever.Dit)
        hands.pass(0.55)
        hands.keyer.release(Lever.Dah)
        hands.keyer.release(Lever.Dit)
        hands.pass(0.25)
        // Held, it repeats: S.
        hands.keyer.press(Lever.Dit)
        hands.pass(0.25)
        hands.keyer.release(Lever.Dit)
        hands.pass(1.0)
        assertEquals("CS ", hands.text.toString())
    }

    @Test
    fun keyingRound() {
        val round = KeyingRound(KeyingMode.Characters, Progress(experience = Experience.Alphabet), { KeyingSettings() }, Random(7))
        round.onChar("........", emptyList())
        assertEquals("........", round.mistake)
        while (!round.over) {
            round.onChar(codeOf(round.prompt!![0]), emptyList())
            assertTrue(round.complete)
            round.advance()
        }
        assertEquals(95, round.percent)
        assertEquals(19 * worth(36, 12), round.points.toDouble(), 0.5)
    }

    private fun Qso.run(vararg texts: String) = texts.fold(Qso.Reply(this, emptyList())) { r, text -> r.qso.respond(text) }

    @Test
    fun oneContact() {
        val (qso, overs) = Qso.begin(QsoKind.Contact, "K1XYZ", Random(5))
        val o = qso.others[0]
        assertTrue("DE ${o.call}" in overs[0].text)
        // Spaces in the wrong places don't matter.
        val first = qso.run("${o.call} DE K1 XY Z K")
        assertTrue("NAME ${o.name}" in first.overs[0].text)
        assertEquals("R NAME ${o.name} ${o.name} K", first.qso.run("NAME?").overs[0].text)
        assertEquals(first.overs, first.qso.run("AGN?").overs)
        assertEquals(1, first.qso.run("QRS").qso.slower)
        assertTrue("RST?" in first.qso.run("TNX NAME TOM").overs[0].text)
        val second = first.qso.run("R UR RST 5NN NAME TOM HW? K")
        assertTrue("FB TOM" in second.overs[0].text)
        assertTrue(second.qso.run("73").qso.let { it.done && it.worked == listOf(0) })
        assertTrue("PSE UR CALL" in qso.run("K1XYA K").overs[0].text)
    }

    @Test
    fun contest() {
        var qso = Qso.begin(QsoKind.Contest, "K1XYZ", Random(9)).qso.run("CQ TEST DE K1XYZ").qso
        for (i in 0 until 5) {
            val o = qso.others[i]
            assertEquals(listOf(Over(i, o.call)), qso.last)
            val reply = qso.run("${o.call} 5NN 001")
            assertTrue(o.number in reply.overs[0].text)
            qso = reply.qso.run("TU").qso
        }
        assertTrue(qso.done && qso.worked == listOf(0, 1, 2, 3, 4))
        assertEquals(qso.others.sumOf { it.call.length + 3 }, qso.copied(qso.others.map { mapOf(Field.Call to it.call, Field.Number to it.number) }))
    }

    @Test
    fun pileup() {
        val start = Qso.begin(QsoKind.Pileup, "K1XYZ", Random(3)).qso.run("CQ DE K1XYZ K")
        assertEquals(4, start.overs.size)
        val call = start.qso.others[2].call
        val some = start.qso.run("${call.takeLast(3)}?").overs.map { it.from }
        assertTrue(2 in some && some.size < 4)
        val qso = start.qso.run("$call 5NN", "TU").qso
        assertEquals(listOf(2), qso.worked)
        assertEquals(3, qso.last.size)
        assertTrue(qso.others[0].copy(report = "599", number = "023").let { it.isRight(Field.Report, "5nn") && it.isRight(Field.Number, "23") })
    }

    @Test
    fun turns() {
        assertEquals(listOf(true, true, true, false), listOf("W1AB DE K1XY K", "UR 599 <KN>", "AGN?", "TU").map(::handsOver))
        assertEquals(listOf(false, false, false, false), listOf("K", "W1AB DE K", "UR RST", "").map(::handsOver))
    }

    private companion object {
        val quiet = object : Tone {
            override fun down(on: Boolean) {}
            override fun pulse(seconds: Double) {}
            override fun close() {}
        }
    }

    @Test
    fun tokens() {
        assertEquals(Token(1, "-.-."), tokenAt("cq", 0, false))
        assertEquals(Token(2, ""), tokenAt("A  B", 1, false))
        assertEquals(Token(4, "...-.-", true), tokenAt("<sk>", 0, false))
        // It may become BT, which is one signal.
        assertNull(tokenAt("B", 0, false))
        assertEquals(Token(1, "-..."), tokenAt("B", 0, true))
        assertEquals(Token(2, "-...-", true), tokenAt("BT ", 0, false))
        assertNull(tokenAt("<A", 0, true))
        assertEquals(Token(1, null), tokenAt("#", 0, true))
        assertEquals(listOf(3..4), prosignsFrom("CQ BT AS", 0))
    }

    @Test
    fun sending() {
        val hands = Hands(KeyType.Straight)
        val sent = mutableListOf<Pair<String, Double>>()
        val sender = Sender(hands, { hands.keying }) { code, _, after ->
            sent += code to hands.now + after
            ({})
        }
        sender.type("e")
        sender.type("et")
        hands.pass(0.1)
        // E is on its way, so it stays.
        assertEquals(false, sender.type("at"))
        assertEquals("et", sender.text)
        sender.type("et i")
        hands.pass(3.0)
        assertEquals(listOf(".", "-", ".."), sent.map { it.first })
        // Dits of 0.06 s: a letter gap of 3 after a dit, and a word gap of 7 after a dah.
        assertEquals(0.24, sent[1].second - sent[0].second, 1e-6)
        assertEquals(0.60, sent[2].second - sent[1].second, 1e-6)
        assertEquals("", sender.signal)
        assertEquals(4, sender.start)
        sender.pause(true)
        sender.restart()
        hands.pass(3.0)
        assertEquals(6, sent.size)
    }
}

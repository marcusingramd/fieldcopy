package net.fieldcopy.app

import kotlin.math.log2
import kotlin.math.roundToInt
import kotlin.random.Random
import net.fieldcopy.app.decoder.json
import net.fieldcopy.app.learn.ALL
import net.fieldcopy.app.learn.ALL_CODES
import net.fieldcopy.app.learn.BestSpeed
import net.fieldcopy.app.learn.CODE_LEVELS
import net.fieldcopy.app.learn.CopyKind
import net.fieldcopy.app.learn.CopyRound
import net.fieldcopy.app.learn.Experience
import net.fieldcopy.app.learn.Falling
import net.fieldcopy.app.learn.FallingGame
import net.fieldcopy.app.learn.Lesson
import net.fieldcopy.app.learn.Order
import net.fieldcopy.app.learn.Progress
import net.fieldcopy.app.learn.ROUND
import net.fieldcopy.app.learn.SPEED_ROUND
import net.fieldcopy.app.learn.SpeedRound
import net.fieldcopy.app.learn.Track
import net.fieldcopy.app.learn.betterSpeed
import net.fieldcopy.app.learn.buildRound
import net.fieldcopy.app.learn.codeOf
import net.fieldcopy.app.learn.compare
import net.fieldcopy.app.learn.copiedCount
import net.fieldcopy.app.learn.decode
import net.fieldcopy.app.learn.encode
import net.fieldcopy.app.learn.nextSpeed
import net.fieldcopy.app.learn.signals
import net.fieldcopy.app.learn.worth
import net.fieldcopy.app.sound.RATE
import net.fieldcopy.app.sound.SoundSettings
import net.fieldcopy.app.sound.Span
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
}

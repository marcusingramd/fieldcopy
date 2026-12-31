package net.fieldcopy.app.learn

import kotlin.math.max
import kotlin.math.sqrt
import net.fieldcopy.app.sound.Tone

/** What a keyer needs from outside. Times are in seconds. */
interface Clock {
    val now: Double

    /** Returns a way to cancel it. */
    fun after(seconds: Double, action: () -> Unit): () -> Unit
}

/** Told what was keyed. */
interface Keyed {
    /** The signal so far, and whether a tone is on. */
    fun onSignal(code: String, on: Boolean) {}

    /** A pause ended the character. */
    fun onChar(code: String, marks: List<Mark>)

    /** A longer pause ended the word. */
    fun onWord() {}

    /** The length of a tone, or of the silence before it. */
    fun onLength(kind: Length, seconds: Double) {}

    /** Whether more is clearly to come, so a slow pause should not end the character. */
    fun isUnfinished(code: String) = false
}

// Between the standard gaps of 1, 3 and 7 dits, so standard timing is read correctly.
private const val CHAR_GAP = 2.4
private const val WORD_GAP = 5.0

/** Seconds allowed when a character is clearly unfinished. */
private const val PATIENCE = 0.5

/** Turns presses into signals: a straight key by timing, paddles by an iambic keyer. */
class Keyer(private val clock: Clock, private val settings: () -> KeyingSettings, private val tone: () -> Tone, private val told: Keyed) {
    private var code = ""
    private var marks = emptyList<Mark>()
    private var cancel = {}
    private var cancelWord = {}

    /** When the character's first tone began, and when the last tone ended. */
    private var startedAt = 0.0
    private var endedAt: Double? = null
    private var wordEnded = false
    private var downAt: Double? = null

    /** Estimated dit length of a straight key, which follows the operator's own speed. */
    private var unit = 0.0
    private val held = mutableSetOf<Lever>()
    private val queued = mutableSetOf<Lever>()
    private var sending = false
    private var last = Lever.Dah
    private val dit get() = settings().ditLength

    /** Call before adding to [code]. */
    private fun toneStarts(): Double {
        val now = clock.now
        endedAt?.let {
            told.onLength(if (code.isNotEmpty()) Length.Element else if (wordEnded) Length.Word else Length.Letter, now - it)
        }
        wordEnded = false
        if (code.isEmpty()) {
            marks = emptyList()
            startedAt = now
        }
        return now
    }

    private fun toneEnded(isDah: Boolean, from: Double, length: Double) {
        endedAt = from + length
        marks = marks + Mark(from - startedAt, length)
        told.onLength(if (isDah) Length.Dah else Length.Dit, length)
    }

    fun press(lever: Lever) {
        if (lever == Lever.Straight) {
            if (downAt != null) return
            clearTimers()
            tone().down(true)
            downAt = toneStarts()
            told.onSignal(code, true)
            return
        }
        if (!held.add(lever)) return
        queued += lever
        if (!sending) next()
    }

    fun release(lever: Lever) {
        if (lever != Lever.Straight) {
            held -= lever
            return
        }
        val from = downAt ?: return
        val length = clock.now - from
        downAt = null
        tone().down(false)
        if (unit == 0.0) unit = dit
        // The dividing line sits midway, as a ratio, between a dit and a dah.
        val dah = settings().dahLength
        val isDah = length >= unit * sqrt(dah)
        val estimate = if (isDah) length / dah else length
        unit = (unit * 0.75 + estimate * 0.25).coerceIn(dit / 2, dit * 1.25)
        toneEnded(isDah, from, length)
        code += if (isDah) '-' else '.'
        told.onSignal(code, false)
        // Clipped dits do not mean the gaps are short too.
        waitForChar(max(unit, dit))
    }

    /** Sends the next element. Squeezing both paddles alternates. */
    private fun next() {
        val other = if (last == Lever.Dit) Lever.Dah else Lever.Dit
        val element = listOf(other, last).firstOrNull { it in held || it in queued }
        if (element == null) {
            sending = false
            // One dit of silence has already passed.
            return waitForChar(dit, dit)
        }
        clearTimers()
        sending = true
        last = element
        queued -= element
        val isDah = element == Lever.Dah
        val length = if (isDah) dit * settings().dahLength else dit
        tone().pulse(length)
        val from = toneStarts()
        code += if (isDah) '-' else '.'
        told.onSignal(code, true)
        cancel = clock.after(length) {
            toneEnded(isDah, from, length)
            told.onSignal(code, false)
            // From when it began, so that late timers do not add up.
            cancel = clock.after(max(0.0, from + length + dit - clock.now), ::next)
        }
    }

    private fun waitForChar(unit: Double, passed: Double = 0.0) {
        clearTimers()
        val charGap = max(CHAR_GAP * unit, if (told.isUnfinished(code)) PATIENCE else 0.0) - passed
        val wordGap = max(WORD_GAP * unit, charGap + passed + unit) - passed
        cancel = clock.after(charGap) {
            val done = code
            code = ""
            last = Lever.Dah
            told.onSignal("", false)
            told.onChar(done, marks)
        }
        cancelWord = clock.after(wordGap) {
            wordEnded = true
            told.onWord()
        }
    }

    private fun clearTimers() {
        cancel()
        cancelWord()
    }

    /** Lets go of everything and drops the unfinished character. */
    fun reset() {
        clearTimers()
        tone().down(false)
        code = ""
        downAt = null
        endedAt = null
        wordEnded = false
        held.clear()
        queued.clear()
        sending = false
        last = Lever.Dah
        told.onSignal("", false)
    }
}

/** What was keyed freely: text, a prosign, or a signal that means nothing. */
sealed interface KeyedItem {
    data class Char(val char: kotlin.Char) : KeyedItem

    data class Prosign(val code: Code) : KeyedItem

    data class Unknown(val code: String) : KeyedItem
}

fun readKeyed(code: String): KeyedItem =
    // First, because BT is the same signal as an equals sign.
    findProsign(code)?.let(KeyedItem::Prosign) ?: decodeAny(code)?.let(KeyedItem::Char) ?: KeyedItem.Unknown(code)

/** Signals that mean nothing are left out. */
fun keyedText(items: List<KeyedItem>) = items.joinToString("") {
    when (it) {
        is KeyedItem.Char -> "${it.char}"
        is KeyedItem.Prosign -> it.code.id
        is KeyedItem.Unknown -> ""
    }
}.trim()

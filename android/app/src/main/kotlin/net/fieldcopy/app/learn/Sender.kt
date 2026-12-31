package net.fieldcopy.app.learn

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlin.math.max

/** The next thing to send: a signal, a space (empty code) or something with no signal (null). */
data class Token(val length: Int, val code: String?, val prosign: Boolean = false)

/** Letters in angle brackets, which are sent as one signal. */
private val JOINED = Regex("^<[a-z]{1,4}>", RegexOption.IGNORE_CASE)
private val JOINING = Regex("<[a-z]{0,4}", RegexOption.IGNORE_CASE)

val TYPED_PROSIGNS = CodeGroup.Prosigns.items.filter { it.id.startsWith('<') }

/** Prosigns that need no brackets as a word of their own. AS does, being an ordinary word too. */
private val WORDS = TYPED_PROSIGNS.map { it.id.trim('<', '>') } - "AS"

/**
 * Reads a token from the text at [from], or null if there is nothing complete there yet. [settled] means typing has
 * stopped for now, so a word at the end is taken as it stands.
 */
fun tokenAt(text: String, from: Int, settled: Boolean): Token? {
    val rest = text.drop(from)
    if (rest.isEmpty()) return null
    val spaces = rest.takeWhile(Char::isWhitespace).length
    if (spaces > 0) return Token(spaces, "")
    JOINED.find(rest)?.let { return Token(it.value.length, signals(it.value.uppercase())[0], true) }
    // Perhaps still being typed.
    if (JOINING.matches(rest)) return null
    if (from == 0 || text[from - 1].isWhitespace()) {
        val word = rest.takeWhile { !it.isWhitespace() }.uppercase()
        val ended = settled || word.length < rest.length
        if (ended && word in WORDS) return Token(word.length, signals("<$word>")[0], true)
        if (!ended && WORDS.any { it.startsWith(word) }) return null
    }
    return Token(1, encodeAny(rest[0]))
}

/** The prosigns still to be sent from [from] on. */
fun prosignsFrom(text: String, from: Int): List<IntRange> = buildList {
    var at = from
    while (at < text.length) {
        val token = tokenAt(text, at, false)
        val length = token?.length ?: 1
        if (token?.prosign == true) add(at until at + length)
        at += length
    }
}

private const val LEAD = 0.03

/** How long before a character is due to take it from the text. Longer than LEAD, or gaps would stretch. */
private const val AHEAD = 0.09

/** How long to wait for the rest of a word that may be a prosign. */
private const val HOLD = 1.0
private const val MOST = 5000

/** Sends text character by character while it is still being typed. */
class Sender(
    private val clock: Clock,
    private val settings: () -> KeyingSettings,
    /** Sounds a signal after so many seconds, with dits of a length. Returns a way to cut it short. */
    private val sound: (code: String, dit: Double, after: Double) -> () -> Unit,
) {
    var text by mutableStateOf("")
        private set

    /** The part of the text being sent. All before it has been sent, and all after it waits. */
    var start by mutableStateOf(0)
        private set
    var end by mutableStateOf(0)
        private set
    var signal by mutableStateOf("")
        private set
    var paused by mutableStateOf(false)
        private set
    private var sent = emptyList<IntRange>()
    val prosigns get() = sent + prosignsFrom(text, end)

    private var settled = true
    private var running = false
    private var endedAt = Double.NEGATIVE_INFINITY
    private var gap = 3
    private var cut = {}
    private var cancel = {}
    private var cancelHold = {}

    /** Returns false if it changes what has been sent. */
    fun type(value: String): Boolean {
        if (value.length > MOST || value.take(end) != text.take(end)) return false
        if (value == text) return true
        text = value
        settled = false
        poke()
        cancelHold()
        cancelHold = clock.after(HOLD) {
            settled = true
            poke()
        }
        return true
    }

    /** Adds a word at the end. */
    fun add(word: String) = type(text + (if (text.isEmpty() || text.last().isWhitespace()) "" else " ") + "$word ")

    fun restart(value: String = text) {
        halt()
        text = value
        start = 0
        end = 0
        sent = emptyList()
        settled = true
        paused = false
        poke()
    }

    fun pause(on: Boolean) {
        paused = on
        poke()
    }

    /** Stops at once. */
    fun halt() {
        cancel()
        cancelHold()
        cut()
        running = false
        endedAt = Double.NEGATIVE_INFINITY
        gap = 3
        signal = ""
    }

    private fun poke() {
        if (!running && !paused) next()
    }

    /** Takes the next token, after which it can no longer be changed. */
    private fun take(): Token? {
        val token = tokenAt(text, end, settled) ?: return null
        start = end
        end += token.length
        if (token.prosign) sent = sent + listOf(start until end)
        return token
    }

    private fun next() {
        val dit = settings().ditLength
        var token = if (paused) null else take()
        while (token != null && token.code.isNullOrEmpty()) {
            if (token.code == "") gap = 7
            token = take()
        }
        val code = token?.code
        if (code == null) {
            running = false
            start = end
            signal = ""
            return
        }
        running = true
        val now = clock.now
        val from = max(now + LEAD, endedAt + gap * dit)
        cut = sound(code, dit, from - now)
        endedAt = from + code.sumOf { (if (it == '-') 4 else 2).toInt() } * dit - dit
        gap = 3
        signal = code
        cancel = clock.after(endedAt + 3 * dit - now - AHEAD, ::next)
    }
}

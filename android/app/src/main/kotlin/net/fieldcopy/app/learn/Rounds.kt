package net.fieldcopy.app.learn

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.random.Random
import net.fieldcopy.app.sound.SoundSettings

/** A word that is typed after it was heard. */
abstract class Typing(private val most: Int) {
    var typed by mutableStateOf("")
        protected set
    var submitted by mutableStateOf(false)
        protected set
    abstract val word: String?
    val correct get() = submitted && typed == word
    val wrong get() = submitted && !correct

    fun add(char: Char) {
        if (!submitted && typed.length < most) typed += char
    }

    fun remove() {
        if (!submitted) typed = typed.dropLast(1)
    }

    /** Returns what to change in the progress, or null if there is nothing to hand in. */
    abstract fun submit(silent: Boolean): ((Progress) -> Progress)?

    protected fun clear() {
        typed = ""
        submitted = false
    }
}

/** Word copy: ten words or callsigns. Each missed one comes back once, without points. */
class CopyRound(val kind: CopyKind, progress: Progress, val wpm: Int, random: Random = Random) : Typing(12) {
    private data class Prompt(val word: String, val scored: Boolean)

    data class Result(val word: String, val correct: Boolean, val points: Double, val read: Boolean)

    val pool = progress.known()
    val characters = charactersIn(progress, kind)
    private var prompts by mutableStateOf(buildRound(progress, kind, random).map { Prompt(it, true) })
    var index by mutableIntStateOf(0)
        private set
    var results by mutableStateOf(emptyList<Result>())
        private set
    private var replayed = false

    /** Whether the current word was shown, as it is in silent mode. */
    private var read = false
    override val word get() = prompts.getOrNull(index)?.word
    val right get() = results.count { it.correct }
    val points get() = results.sumOf { it.points }

    /** Points are halved for a word that was heard again before it was typed. */
    fun hearAgain() {
        if (!submitted) replayed = true
    }

    fun shown() {
        read = true
    }

    override fun submit(silent: Boolean): ((Progress) -> Progress)? {
        val now = prompts.getOrNull(index)?.takeIf { !submitted && typed.isNotEmpty() } ?: return null
        val given = typed
        submitted = true
        if (wrong && now.scored) {
            val at = min(index + 4, prompts.size)
            prompts = prompts.take(at) + now.copy(scored = false) + prompts.drop(at)
        }
        if (now.scored) {
            val shown = read || silent
            val earned = if (shown) 0.0 else copiedCount(now.word, given) * worth(characters, wpm)
            results = results + Result(now.word, correct, if (replayed) earned / 2 else earned, shown)
        }
        return { it.answered(now.word, given, silent) }
    }

    fun advance() {
        clear()
        replayed = false
        read = false
        index++
    }
}

/** Speed: words get faster as they are copied and slower when missed, which settles at the user's copying speed. */
class SpeedRound(progress: Progress, first: Int, random: Random = Random) : Typing(8) {
    val pool = progress.known()
    val characters = charactersIn(progress, CopyKind.Words)
    private val words = buildSpeedRound(progress, random)
    private var speeds by mutableStateOf(listOf(first))
    var answers by mutableStateOf(emptyList<Boolean>())
        private set
    val index get() = speeds.size - 1
    override val word get() = words.getOrNull(index)
    val speed get() = speeds.last()
    val reached get() = speedReached(speeds.dropLast(1))

    /** An empty answer counts as a miss, so a word that went by too fast can be skipped. */
    override fun submit(silent: Boolean): ((Progress) -> Progress)? {
        val now = word?.takeIf { !submitted } ?: return null
        val given = typed
        submitted = true
        answers = answers + correct
        return { it.answered(now, given, silent) }
    }

    fun advance() {
        clear()
        speeds = speeds + nextSpeed(speed, answers)
    }
}

/** A signal that falls. Its place is 0 to 1 across and down. */
data class Falling(
    val id: Int,
    val char: Char,
    val x: Float,
    val y: Float,
    /** Seconds until it lands. */
    val fall: Double,
    val state: State = State.Falling,
    /** Seconds since it was caught or landed. */
    val age: Double = 0.0,
    /** Whether it was shown, as it is in silent mode. */
    val read: Boolean = false,
) {
    enum class State(val linger: Double) { Falling(0.0), Caught(0.35), Landed(1.4) }
}

/** Falling signals. [tick] moves it on, and [hear] plays a character. */
class FallingGame(
    private val progress: () -> Progress,
    private val sound: () -> SoundSettings,
    private val change: ((Progress) -> Progress) -> Unit,
    private val hear: (Falling) -> Unit,
    private val random: Random = Random,
) {
    /** Fixed for the round, so that keys do not move. */
    val pool = progress().known()
    var signals by mutableStateOf(emptyList<Falling>())
        private set
    var caught by mutableIntStateOf(0)
        private set
    var points by mutableStateOf(0.0)
        private set
    var lives by mutableIntStateOf(5)
        private set

    /** Whether a life was lost just now. */
    var hurt by mutableStateOf(false)
        private set
    var missed by mutableStateOf(emptyList<Char>())
        private set
    val over get() = lives <= 0
    private var hurtFor = 0.0
    private var next = 0.4
    private var upcoming = progress().pickReview(pool, random)
    private var ids = 0

    private fun spawn() {
        val now = sound()
        val pace = 0.975.pow(caught)
        val length = if (now.silent) 0.0 else now.duration("$upcoming")
        val last = signals.lastOrNull()?.x ?: 0.5f
        // Always well to one side of the previous one.
        val x = (last + 0.3f + random.nextFloat() * 0.4f) % 1
        val signal = Falling(ids++, upcoming, x, 0f, max(4.0, 9 * pace) + length, read = now.silent)
        signals = signals + signal
        // Leaves time to hear one signal before the next begins.
        next = maxOf(1.5, 3.6 * pace, length + 0.6)
        upcoming = progress().pickReview(pool, random)
        hear(signal)
    }

    private fun loseLife() {
        lives--
        hurtFor = 0.6
        hurt = true
    }

    fun tick(seconds: Double) {
        if (over) return
        val silent = sound().silent
        signals = signals.mapNotNull { x ->
            if (x.state != Falling.State.Falling) {
                return@mapNotNull x.copy(age = x.age + seconds).takeIf { it.age < x.state.linger }
            }
            val y = x.y + (seconds / x.fall).toFloat()
            if (y < 1) return@mapNotNull x.copy(y = y, read = x.read || silent)
            if (x.char !in missed) missed = missed + x.char
            if (!over) {
                change { it.answered(x.char, false, silent) }
                loseLife()
            }
            x.copy(y = 1f, state = Falling.State.Landed)
        }
        if (over) return
        next -= seconds
        hurtFor -= seconds
        hurt = hurtFor > 0
        if (signals.none { it.state == Falling.State.Falling }) next = min(next, 0.5)
        if (next <= 0) spawn()
    }

    /** The falling signal nearest the ground, or the nearest of one character. */
    fun lowest(char: Char? = null) =
        signals.filter { it.state == Falling.State.Falling && (char == null || it.char == char) }.maxByOrNull { it.y }

    /** Returns the signal that was caught. A wrong key costs a life. */
    fun respond(char: Char): Falling? {
        if (over) return null
        val hit = lowest(char)
        if (hit == null) {
            if (lowest() != null) loseLife()
            return null
        }
        val now = sound()
        signals = signals.map { if (it.id == hit.id) it.copy(state = Falling.State.Caught) else it }
        caught++
        if (!hit.read && !now.silent) points += worth(pool.size, now.effectiveWpm)
        change { it.answered(char, true, now.silent) }
        return hit
    }
}

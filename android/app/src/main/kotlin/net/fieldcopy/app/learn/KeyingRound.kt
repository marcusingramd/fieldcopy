package net.fieldcopy.app.learn

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlin.math.roundToInt
import kotlin.random.Random

/** What to key. [measured] are the lengths that say something in it. */
enum class KeyingMode(val label: String, val text: String, val measured: List<Length>) {
    Characters("Characters", "Key each character shown.", listOf(Length.Dit, Length.Dah, Length.Element)),
    Words(
        "Words",
        "Key each word shown, pausing between letters.",
        listOf(Length.Dit, Length.Dah, Length.Element, Length.Letter),
    ),
    Free("Free", "Key anything you like and see it as text. Prosigns are recognized too.", Length.entries),
}

private const val CHARACTERS = 20
private const val FREE_LENGTH = 60

/** Keying characters or words that are shown, or anything at all. */
class KeyingRound(
    val mode: KeyingMode,
    progress: Progress,
    private val settings: () -> KeyingSettings,
    random: Random = Random,
    /** What is kept of what was keyed freely. */
    private val most: Int = FREE_LENGTH,
) : Keyed {
    val prompts = when (mode) {
        KeyingMode.Characters -> progress.known().let { pool -> List(CHARACTERS) { "${progress.pickReview(pool, random)}" } }
        KeyingMode.Words -> buildRound(progress, CopyKind.Words, random)
        KeyingMode.Free -> emptyList()
    }

    /** How many characters the round is made from. */
    val characters = if (mode == KeyingMode.Words) charactersIn(progress, CopyKind.Words) else progress.known().size
    private val wpm = settings().wpm
    var index by mutableIntStateOf(0)
        private set

    /** Letters of the prompt keyed so far. */
    var letter by mutableIntStateOf(0)
        private set

    /** The last wrong signal, until the letter is keyed correctly. */
    var mistake by mutableStateOf<String?>(null)
        private set
    private var results by mutableStateOf(emptyList<Pair<Char, Boolean>>())
    var items by mutableStateOf(emptyList<KeyedItem>())
        private set
    var timing by mutableStateOf(Timing())
        private set
    val prompt get() = prompts.getOrNull(index)
    val complete get() = prompt.let { it != null && letter >= it.length }
    val over get() = mode != KeyingMode.Free && prompt == null
    private val target get() = prompt?.getOrNull(letter)
    private val right get() = results.count { it.second }
    val points get() = (right * worth(characters, wpm)).roundToInt()
    val percent get() = if (results.isEmpty()) 0 else (100.0 * right / results.size).roundToInt()
    val missed get() = results.filterNot { it.second }.map { "${it.first}" }.distinct()

    override fun onChar(code: String, marks: List<Mark>) {
        if (over) return
        timing = timing.copy(code = code, marks = marks)
        if (mode == KeyingMode.Free) {
            items = (items + readKeyed(code)).takeLast(most)
            return
        }
        val target = target ?: return
        if (charOf(code) != target) {
            mistake = code
            return
        }
        results = results + (target to (mistake == null))
        mistake = null
        letter++
    }

    override fun onWord() {
        if (mode == KeyingMode.Free) items = (items + KeyedItem.Char(' ')).takeLast(most)
    }

    override fun onLength(kind: Length, seconds: Double) {
        if (over) return
        var counted = kind
        if (kind == Length.Letter || kind == Length.Word) {
            if (mode == KeyingMode.Characters) return
            // Within a word every pause is between letters. Pauses before a word or after a mistake do not count.
            if (mode == KeyingMode.Words) {
                if (letter == 0 || complete || mistake != null) return
                counted = Length.Letter
            }
        }
        timing = timing.add(counted, seconds, settings().ditLength)
    }

    override fun isUnfinished(code: String): Boolean {
        val whole = target?.let(::codeOf) ?: return false
        return whole != code && whole.startsWith(code)
    }

    fun advance() {
        index++
        letter = 0
    }

    fun clear() {
        items = emptyList()
        timing = Timing()
    }
}

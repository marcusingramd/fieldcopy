package net.fieldcopy.app.learn

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import net.fieldcopy.app.decoder.json

// The names and shapes here are those of the website's backups, so that each can read the other's.

@Serializable
data class Stats(
    val seen: Int = 0,
    val correct: Int = 0,
    /** Latest answers, oldest first: 1 correct, 0 wrong. */
    val recent: String = "",
)

/** What the user knew before starting. */
@Serializable
enum class Experience {
    @SerialName("new") New,
    @SerialName("alphabet") Alphabet,

    /** Every letter and number in the activities, with levels opening in order. */
    @SerialName("skipped") Skipped,
}

@Serializable
enum class Order(val label: String, val levels: List<String>) {
    @SerialName("simple")
    Simple(
        "Simple to complex",
        listOf("ET", "AIMN", "SURW", "DKGO", "HVFL", "PJBX", "CYZQ", "123", "456", "7890", ".,?", "/="),
    ),

    @SerialName("koch")
    Koch(
        "Koch",
        listOf("KM", "URE", "SNA", "PTL", "WI.", "JZ=", "FOY", ",VG", "5/Q", "92H", "38B", "?47", "C1D", "60X"),
    ),
}

/** The best score of each level, 0 to 1. */
@Serializable
data class Scores(
    val simple: Map<Int, Double> = emptyMap(),
    val koch: Map<Int, Double> = emptyMap(),
    val codes: Map<Int, Double> = emptyMap(),
) {
    fun of(order: Order) = if (order == Order.Simple) simple else koch
}

/** The best points in each activity. */
@Serializable
data class Points(
    val falling: Int = 0,
    val words: Int = 0,
    val callsigns: Int = 0,
    val keyedCharacters: Int = 0,
    val keyedWords: Int = 0,
    val contact: Int = 0,
    val contest: Int = 0,
    val pileup: Int = 0,
)

/** How many characters the words were made from is zero if it was not saved. */
@Serializable
data class BestSpeed(val wpm: Int = 0, val characters: Int = 0) {
    override fun toString() = if (characters == 0) "$wpm WPM" else "$wpm WPM, $characters characters"
}

@Serializable
data class Progress(
    /** Null until they have been asked. */
    val experience: Experience? = null,
    val mode: Order = Order.Simple,
    val chars: Map<String, Stats> = emptyMap(),
    /** Prosigns, Q-codes and abbreviations. */
    val codes: Map<String, Stats> = emptyMap(),
    val scores: Scores = Scores(),
    val points: Points = Points(),
    val speed: BestSpeed = BestSpeed(),
) {
    fun isMastered(char: Char): Boolean {
        val recent = chars["$char"]?.recent ?: ""
        return recent.length >= MIN_ATTEMPTS && recent.count { it == '1' } >= PASS * recent.length
    }

    val mastered get() = ALL.count(::isMastered)

    /** Learned once the last three answers were right. */
    fun isLearned(code: Code) = codes[code.id]?.recent?.endsWith("111") == true

    /** A level is done once passed, or once its characters are mastered through the other order. */
    fun isDone(order: Order, level: Int) =
        (scores.of(order)[level] ?: 0.0) >= PASS || order.levels[level].all(::isMastered)

    fun isUnlocked(order: Order, level: Int) =
        experience == Experience.Alphabet || level == 0 || isDone(order, level) || isDone(order, level - 1)

    fun isCodeLevelDone(level: Int) = (scores.codes[level] ?: 0.0) >= PASS || CODE_LEVELS[level].items.all(::isLearned)

    /** Each group can be started at any time. */
    fun isCodeLevelUnlocked(level: Int) = experience == Experience.Alphabet || CODE_LEVELS[level].number == 1 ||
        isCodeLevelDone(level) || isCodeLevelDone(level - 1)

    /** Every letter and number and whatever else was met, or for beginners only the characters met so far and the first level's. */
    fun known(): List<Char> {
        val met = ALL.filter { "$it" in chars }
        if (experience != Experience.New) return ALL.filter { it in LETTERS || it in DIGITS || it in met }.toList()
        val first = mode.levels[0]
        return if (met.length >= first.length) met.toList() else (met + first).toList().distinct()
    }

    /** Silent answers only mark a character as met, because mastery means knowing it by ear. */
    fun answered(char: Char, correct: Boolean, silent: Boolean) =
        copy(chars = chars + ("$char" to (chars["$char"] ?: Stats()).with(correct, silent)))

    fun answered(code: Code, correct: Boolean, silent: Boolean) =
        copy(codes = codes + (code.id to (codes[code.id] ?: Stats()).with(correct, silent)))

    /** After a word was typed. */
    fun answered(word: String, typed: String, silent: Boolean): Progress {
        val copied = compare(word, typed)
        return word.foldIndexed(this) { i, progress, char -> progress.answered(char, copied[i], silent) }
    }

    /** Keeps the score of a level if it is the best so far. */
    fun scored(track: Track, level: Int, score: Double): Progress {
        fun Map<Int, Double>.best() = this + (level to max(score, this[level] ?: 0.0))
        return copy(
            scores = when (track) {
                Track.Simple -> scores.copy(simple = scores.simple.best())
                Track.Koch -> scores.copy(koch = scores.koch.best())
                Track.Codes -> scores.copy(codes = scores.codes.best())
            },
        )
    }

    /** Puts right what a damaged or edited file may have. */
    fun cleaned(): Progress {
        fun Map<String, Stats>.clean(valid: (String) -> Boolean) = filterKeys(valid).mapValues { (_, x) ->
            val seen = max(0, x.seen)
            Stats(seen, x.correct.coerceIn(0, seen), x.recent.filter { it in "01" }.takeLast(RECENT))
        }
        fun Map<Int, Double>.clean() = filterKeys { it in 0..99 }.mapValues { it.value.coerceIn(0.0, 1.0) }
        val ids = ALL_CODES.mapTo(HashSet(), Code::id)
        return copy(
            chars = chars.clean { it.length == 1 && it in ALL },
            codes = codes.clean { it in ids },
            scores = Scores(scores.simple.clean(), scores.koch.clean(), scores.codes.clean()),
            points = with(points) {
                fun Int.clean() = coerceIn(0, 1_000_000)
                Points(
                    falling.clean(), words.clean(), callsigns.clean(), keyedCharacters.clean(), keyedWords.clean(),
                    contact.clean(), contest.clean(), pileup.clean(),
                )
            },
            speed = BestSpeed(speed.wpm.coerceIn(0, SPEEDS.last), speed.characters.coerceIn(0, 99)),
        )
    }

    companion object {
        const val PASS = 0.9
        private const val RECENT = 10
        private const val MIN_ATTEMPTS = 8

        private fun Stats.with(answer: Boolean, silent: Boolean) = if (silent) this else Stats(
            seen + 1,
            if (answer) correct + 1 else correct,
            (recent + if (answer) '1' else '0').takeLast(RECENT),
        )
    }
}

/** Points are whole numbers. */
fun best(before: Int, points: Double) = max(before, points.roundToInt())

/** What the user has learned, kept on this phone. */
object Study {
    private const val KEY = "progress"
    private var kept: SharedPreferences? = null
    private val state = MutableStateFlow(Progress())
    val progress: StateFlow<Progress> = state.asStateFlow()

    fun open(context: Context) {
        val opened = context.getSharedPreferences("fieldcopy", Context.MODE_PRIVATE).also { kept = it }
        val text = opened.getString(KEY, null) ?: return
        state.value = runCatching { json.decodeFromString<Progress>(text).cleaned() }.getOrDefault(Progress())
    }

    fun change(patch: (Progress) -> Progress) {
        state.update(patch)
        kept?.edit { putString(KEY, json.encodeToString(state.value)) }
    }
}

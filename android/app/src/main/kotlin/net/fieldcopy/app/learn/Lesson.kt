package net.fieldcopy.app.learn

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.random.Random

/** What a level belongs to. */
enum class Track(val label: String, val order: Order?) {
    Simple(Order.Simple.label, Order.Simple),
    Koch(Order.Koch.label, Order.Koch),
    Codes("Prosigns", null),
}

/** What is taught or asked. For a character the answer is the character itself. */
data class Step(val id: String, val answer: String, val teach: Boolean = false, val choices: List<String> = emptyList())

private const val PROMPTS = 20
private const val CODE_PROMPTS = 16
private const val CHOICES = 4

private fun <T> weighted(items: List<T>, random: Random, weight: (T) -> Double): T {
    var left = random.nextDouble() * items.sumOf(weight)
    for (item in items) {
        left -= weight(item)
        if (left <= 0) return item
    }
    return items.last()
}

/** Picks a character at random, weakest most often. */
fun Progress.pickReview(from: List<Char>, random: Random = Random) = weighted(from, random) { char ->
    chars["$char"]?.takeIf { it.seen > 0 }?.let { 1.2 - it.correct.toDouble() / it.seen } ?: 1.0
}

/** Over half the prompts are new characters; the rest review earlier ones, weakest most often. */
internal fun Progress.prompts(order: Order, level: Int, random: Random): List<Char> {
    val fresh = order.levels[level].toList()
    val review = order.levels.take(level).joinToString("").toList()
    val freshCount = if (review.isEmpty()) PROMPTS else (PROMPTS * 0.6).roundToInt()
    val left = LinkedHashMap<Char, Int>()
    repeat(PROMPTS) { i ->
        left.merge(if (i < freshCount) fresh[i % fresh.size] else pickReview(review, random), 1, Int::plus)
    }
    val prompts = mutableListOf<Char>()
    while (prompts.size < PROMPTS) {
        val last = prompts.lastOrNull()
        var options = left.keys.filter { left.getValue(it) > 0 }
        // Never three of the same in a row while there is an alternative.
        if (last != null && last == prompts.getOrNull(prompts.size - 2) && options.size > 1) options = options - last
        val next = weighted(options, random) { left.getValue(it).toDouble() }
        left[next] = left.getValue(next) - 1
        prompts += next
    }
    return prompts
}

/** A prompt with the right meaning and others from the same group. */
private fun ask(group: CodeGroup, code: Code, random: Random): Step {
    val others = group.items.map(Code::meaning).distinct() - code.meaning
    return Step(code.id, code.meaning, choices = (others.shuffled(random).take(CHOICES - 1) + code.meaning).shuffled(random))
}

/** Introduces the level's codes, then mixes them with ones from earlier levels, those not yet learned first. */
internal fun Progress.codeRound(level: Int, random: Random): List<Step> {
    val (group, number, items) = CODE_LEVELS[level]
    val teach = if (isCodeLevelDone(level)) emptyList() else items.filterNot(::isLearned)
    val earlier = CODE_LEVELS.subList(level - number + 1, level).flatMap(CodeLevel::items)
    val review = ArrayDeque(earlier.shuffled(random).sortedBy(::isLearned))
    val prompts = mutableListOf<Code>()
    while (prompts.size < CODE_PROMPTS) {
        // Each pass covers the level and one earlier code, without the same code twice in a row.
        var pass = (items + listOfNotNull(review.removeFirstOrNull())).shuffled(random)
        if (pass[0] == prompts.lastOrNull()) pass = pass.drop(1) + pass[0]
        prompts += pass
    }
    return teach.map { Step(it.id, it.meaning, teach = true) } +
        prompts.take(CODE_PROMPTS).map { ask(group, it, random) }
}

/** One go at a level. A missed prompt comes back shortly, and it ends once enough answers were right. */
class Lesson(val track: Track, val level: Int, progress: Progress, private val random: Random = Random) {
    val total = if (track == Track.Codes) CODE_PROMPTS else PROMPTS

    /** What can be typed. Codes have choices instead. */
    val pool = track.order?.levels?.take(level + 1)?.joinToString("")?.toList().orEmpty()
    private var steps by mutableStateOf(build(progress))

    /** Counts up, as two prompts in a row can be the same. */
    var index by mutableIntStateOf(0)
        private set
    var answer by mutableStateOf<String?>(null)
        private set

    /** Right answers so far. */
    var position by mutableIntStateOf(0)
        private set
    private var results by mutableStateOf(emptyList<Pair<String, Boolean>>())

    val step get() = steps.getOrNull(index)
    val correct get() = answer != null && answer == step?.answer
    val wrong get() = answer != null && !correct
    val score get() = if (results.isEmpty()) 0.0 else results.count { it.second }.toDouble() / results.size
    val passed get() = score >= Progress.PASS
    val missed get() = results.filterNot { it.second }.map { it.first }.distinct()
    val hasNext get() = passed && level + 1 < (track.order?.levels?.size ?: CODE_LEVELS.size)
    val name get() = CODE_LEVELS[level].takeIf { track == Track.Codes }?.let { "${it.group.label} level ${it.number}" } ?: "Level ${level + 1}"

    private fun build(progress: Progress): List<Step> {
        val order = track.order ?: return progress.codeRound(level, random)
        val teach = if (progress.isDone(order, level)) "" else order.levels[level].filterNot(progress::isMastered)
        return teach.map { Step("$it", "$it", teach = true) } + progress.prompts(order, level, random).map { Step("$it", "$it") }
    }

    /** Returns what to change in the progress, or null if this isn't the time for an answer. */
    fun respond(given: String, silent: Boolean): ((Progress) -> Progress)? {
        val now = step?.takeIf { !it.teach && answer == null } ?: return null
        val right = given == now.answer
        answer = given
        results = results + (now.id to right)
        if (right) position++ else {
            // The missed one returns shortly.
            val again = if (track == Track.Codes) ask(CODE_LEVELS[level].group, Code(now.id, now.answer), random) else now
            val at = min(index + 1 + if (track == Track.Codes) 2 else 3, steps.size)
            steps = steps.take(at) + again + steps.drop(at)
        }
        return { progress ->
            if (track == Track.Codes) progress.answered(Code(now.id, now.answer), right, silent)
            else progress.answered(now.id[0], right, silent)
        }
    }

    fun advance() {
        answer = null
        index++
    }
}

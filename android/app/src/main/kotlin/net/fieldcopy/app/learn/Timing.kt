package net.fieldcopy.app.learn

import kotlin.math.floor
import kotlin.math.ceil
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
enum class KeyType(val label: String) {
    @SerialName("straight") Straight("Straight key"),
    @SerialName("paddles") Paddles("Paddles"),
}

/** A key of a keyboard that is connected. Adapters for real keys and paddles act as one. */
@Serializable
data class KeyBinding(val code: Int, val label: String)

@Serializable
data class KeyingSettings(
    val type: KeyType = KeyType.Straight,
    val straight: KeyBinding = KeyBinding(62, "Space"),
    val dit: KeyBinding = KeyBinding(71, "["),
    val dah: KeyBinding = KeyBinding(72, "]"),
    val wpm: Int = 12,
    /** In dits. The textbook length is 3. */
    val dahLength: Double = 2.5,
) {
    /** In seconds. */
    val ditLength get() = 1.2 / wpm

    fun binding(lever: Lever) = when (lever) {
        Lever.Straight -> straight
        Lever.Dit -> dit
        Lever.Dah -> dah
    }

    /** Choosing the other paddle's key swaps the two. */
    fun bind(lever: Lever, to: KeyBinding) = when (lever) {
        Lever.Straight -> copy(straight = to)
        Lever.Dit -> copy(dit = to, dah = if (to.code == dah.code) dit else dah)
        Lever.Dah -> copy(dah = to, dit = if (to.code == dit.code) dah else dit)
    }

    val levers get() = if (type == KeyType.Straight) listOf(Lever.Straight) else listOf(Lever.Dit, Lever.Dah)
}

/** What is pressed: a straight key, or one side of paddles. */
enum class Lever(val label: String) { Straight("Key"), Dit("Dit"), Dah("Dah") }

/** What is measured, its standard length in dits, and how often it is in PARIS, the word that defines WPM. */
enum class Length(val label: String, val dits: Int, val count: Int, private val rest: Double = Double.MAX_VALUE) {
    Dit("Dit", 1, 10),
    Dah("Dah", 3, 4),
    Element("Gap in letter", 1, 9),
    Letter("Letter gap", 3, 4, 5.0),
    Word("Word gap", 7, 1, 3.0),
    ;

    /** Anything many times too long is a rest, not timing. */
    fun isRest(seconds: Double, dit: Double) = seconds > dits * dit * rest
}

/** One tone of a character, in seconds from its start. */
data class Mark(val start: Double, val length: Double)

data class Timing(
    /** The latest lengths of each kind, in seconds. */
    val recent: Map<Length, List<Double>> = emptyMap(),
    /** The last character keyed. */
    val code: String = "",
    val marks: List<Mark> = emptyList(),
) {
    fun add(kind: Length, seconds: Double, dit: Double) = if (kind.isRest(seconds, dit)) this else
        copy(recent = recent + (kind to (recent[kind].orEmpty() + seconds).takeLast(12)))

    /** The usual length, ignoring the odd slip. Null before there is any. */
    fun typical(kind: Length): Double? {
        val sorted = recent[kind]?.sorted() ?: return null
        val middle = sorted.size / 2.0
        return (sorted[floor(middle).toInt()] + sorted[ceil(middle).toInt() - 1]).coerceAtLeast(0.02) / 2
    }

    /** Speed as keyed, from everything measured so far. */
    val wpm: Double?
        get() {
            val known = Length.entries.mapNotNull { kind -> typical(kind)?.let { kind to it } }
            if (known.isEmpty()) return null
            return 1.2 * known.sumOf { (kind, _) -> kind.count * kind.dits } / known.sumOf { (kind, x) -> kind.count * x }
        }
}

/** How a character would be keyed at the standard timing. */
fun standardMarks(code: String, dit: Double): List<Mark> {
    var start = 0.0
    return code.map { symbol ->
        Mark(start, (if (symbol == '-') 3 else 1) * dit).also { start += it.length + dit }
    }
}

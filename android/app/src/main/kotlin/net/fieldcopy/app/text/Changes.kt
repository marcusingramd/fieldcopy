package net.fieldcopy.app.text

/** A run of words, and whether they differ from what was decoded. */
data class Part(val text: String, val changed: Boolean)

private val SPACES = Regex("\\s+")
private val EDGES = Regex("^[^\\p{L}\\p{N}?/]+|[^\\p{L}\\p{N}?/]+$")

private fun words(text: String) = text.split(SPACES).filter(String::isNotEmpty)

/** A word without the punctuation around it, as Morse has no small letters. */
private fun plain(word: String) = word.replace(EDGES, "").uppercase()

/** Marks the words of a corrected text that were not decoded that way. */
fun changes(decoded: String, corrected: String): List<Part> {
    val before = words(decoded).map(::plain)
    val after = words(corrected)
    val now = after.map(::plain)
    // The longest run of words that both have, in the same order.
    val common = Array(before.size + 1) { IntArray(now.size + 1) }
    for (i in before.indices.reversed()) {
        for (j in now.indices.reversed()) {
            common[i][j] =
                if (before[i] == now[j]) common[i + 1][j + 1] + 1 else maxOf(common[i + 1][j], common[i][j + 1])
        }
    }
    val kept = BooleanArray(now.size) { now[it].isEmpty() }
    var i = 0
    var j = 0
    while (i < before.size && j < now.size) {
        when {
            before[i] == now[j] -> {
                kept[j] = true
                i++
                j++
            }
            // One word in place of another, rather than of the next that happens to be the same.
            common[i + 1][j + 1] == common[i][j] -> {
                i++
                j++
            }
            common[i + 1][j] >= common[i][j + 1] -> i++
            else -> j++
        }
    }
    return runs(after, kept)
}

/** Marks what a summary gives with digits in it, such as a callsign or a report, that was never decoded. */
fun unheard(decoded: String, summary: String): List<Part> {
    val heard = words(decoded).map(::plain).toSet()
    val all = summary.split(Regex("(?<=\\s)(?=\\S)"))
    return all.map { word ->
        val name = plain(word.trim())
        Part(word, name.any(Char::isDigit) && name !in heard)
    }.joined()
}

private fun runs(words: List<String>, kept: BooleanArray) =
    words.mapIndexed { i, word -> Part(if (i < words.lastIndex) "$word " else word, !kept[i]) }.joined()

private fun List<Part>.joined() = fold(mutableListOf<Part>()) { all, part ->
    val last = all.lastOrNull()
    if (last?.changed == part.changed) all[all.lastIndex] = Part(last.text + part.text, part.changed) else all += part
    all
}

/** Cuts a text at spaces into parts of at most a number of characters. */
fun pieces(text: String, most: Int): List<String> {
    val all = mutableListOf<String>()
    var now = StringBuilder()
    for (word in words(text)) {
        if (now.isNotEmpty() && now.length + 1 + word.length > most) {
            all += now.toString()
            now = StringBuilder()
        }
        if (now.isNotEmpty()) now.append(' ')
        now.append(word)
    }
    if (now.isNotEmpty()) all += now.toString()
    return all
}

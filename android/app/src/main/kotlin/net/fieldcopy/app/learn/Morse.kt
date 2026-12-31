package net.fieldcopy.app.learn

private val CODES = mapOf(
    'A' to ".-", 'B' to "-...", 'C' to "-.-.", 'D' to "-..", 'E' to ".", 'F' to "..-.", 'G' to "--.", 'H' to "....",
    'I' to "..", 'J' to ".---", 'K' to "-.-", 'L' to ".-..", 'M' to "--", 'N' to "-.", 'O' to "---", 'P' to ".--.",
    'Q' to "--.-", 'R' to ".-.", 'S' to "...", 'T' to "-", 'U' to "..-", 'V' to "...-", 'W' to ".--", 'X' to "-..-",
    'Y' to "-.--", 'Z' to "--..", '1' to ".----", '2' to "..---", '3' to "...--", '4' to "....-", '5' to ".....",
    '6' to "-....", '7' to "--...", '8' to "---..", '9' to "----.", '0' to "-----", '.' to ".-.-.-", ',' to "--..--",
    '?' to "..--..", '/' to "-..-.", '=' to "-...-",
)

const val LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
const val DIGITS = "1234567890"
const val PUNCTUATION = ".,?/="
const val ALL = LETTERS + DIGITS + PUNCTUATION

private val FROM_CODE = CODES.entries.associate { (char, code) -> code to char }

fun codeOf(char: Char) = CODES[char] ?: ""

fun charOf(code: String) = FROM_CODE[code]

/** Recognized when keyed freely, but not taught. */
private val MORE = mapOf(
    ".----." to '\'', "-.-.--" to '!', "-.--.-" to ')', "---..." to ':', "-.-.-." to ';', "-....-" to '-',
    ".-..-." to '"', ".--.-." to '@',
)

private val MORE_CODES = MORE.entries.associate { (code, char) -> char to code }

/** Null if there is no signal for it. */
fun encodeAny(char: Char) = CODES[char.uppercaseChar()] ?: MORE_CODES[char]

fun decodeAny(code: String) = charOf(code) ?: MORE[code]

/** The signals in a word. `<AR>` is one signal, with its letters run together. */
fun signals(word: String): List<String> =
    if (word.length > 2 && word.startsWith('<') && word.endsWith('>')) {
        listOf(word.drop(1).dropLast(1).map(::codeOf).joinToString(""))
    } else word.map(::codeOf).filter(String::isNotEmpty)

private val SPACES = Regex("\\s+")

fun encode(text: String) = text.uppercase().trim().split(SPACES)
    .map { word -> word.map(::codeOf).filter(String::isNotEmpty).joinToString(" ") }
    .filter(String::isNotEmpty)
    .joinToString(" / ")

fun decode(morse: String) = morse
    .replace(Regex("[·•]"), ".")
    .replace(Regex("[−–—_]"), "-")
    .trim()
    .split(Regex("\\s*[/|\n]\\s*|\\s{3,}"))
    .joinToString(" ") { word ->
        word.split(SPACES).filter(String::isNotEmpty).map { charOf(it) ?: '\uFFFD' }.joinToString("")
    }

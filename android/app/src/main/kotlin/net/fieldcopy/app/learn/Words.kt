package net.fieldcopy.app.learn

import kotlin.math.log2
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.random.Random

enum class CopyKind(val label: String, val one: String) { Words("Words", "word"), Callsigns("Callsigns", "callsign") }

const val ROUND = 10

private val WORDS = """
    at am an as be by do go he if in is it me my no of on or so to up us we tee tea eat ate tie ten net met man ant
    tan mat tin nit aim men mean meat team tame name mate time item mine nine main and are but can day did for get
    had has her him his how its let may new not now off old one our out own put ran red run sat saw say see set she
    sit six sun the too top two use war was way who why win yes yet you air arm art ask bad bag bed big bit box boy
    bus buy car cat cup cut dog dry ear end eye far few fly fun gas got gun hat hot ice job key law leg lot low map
    mix oil pay pen pie rain rest rise road rose ruin sand seat send sent star stem stir suit swim tone town tree
    true turn twin user unit want warm warn wear west wire wise word work worn able also area away back ball band
    bank base bell best bird blue boat body book born both call calm camp card care case city clay club coal coat
    code cold come cook cool copy corn dark date days dead deep desk door down draw drop duck east easy edge even
    ever face fact fall farm fast feel feet file fill film find fine fire fish five flag flat flow food foot form
    four free full game gate gift girl give glad goal gold good gray grow half hand hard have head hear heat help
    here high hill hold home hope hour idea into iron join jump just keep kind king knew know lake land last late
    lead left less life lift like line list live long look lost loud love luck made mail make many mark mile milk
    mind miss moon more most move much must near neck need news next nice none north note only open over page paid
    pair park part pass past path plan play poor post pull push quiz race radio rate read real rich ride ring river
    rock roll roof room rope rule safe said sail salt same save seem self ship shop show side sign silk size skin
    slow snow soft soil some song soon sort soul south step stop such sure take talk tall tape task taxi tell test
    than that them then they thin this tide till tiny told took tool trip tube type very view vote wait walk wall
    wash wave week well went were what when wide wife wild will wind wing wish with wood yard year zero about above
    again alone along angle apple april beach began black block board brave bread break brown build carry catch
    chain chair chief child clean clear climb clock cloud coast count cover cross dance dream drink drive early
    earth eight enemy enjoy enter equal event every field fight first floor force fresh front fruit glass grand
    grass great green group happy heart heavy horse house human judge knife large laugh learn leave level light
    lucky major maybe metal might money month mouth music never night noise ocean offer often order other paint
    paper party peace phone photo piece pilot place plain plane plant point power press price print prize proud
    quick quiet reach ready right round route scale score seven shape sharp sheet shine short sight since skill
    sleep small smart smile smoke solid sound space speak speed spell spend sport stage stand start state steam
    steel stone store storm story sugar table teach thank their there thick thing think three tight today touch
    tower track trade train trust truth under until usual visit voice watch water wheel where which while white
    whole world worth write wrong young antenna signal station morse weather monitor receive operator message
""".uppercase().trim().split(Regex("\\s+")).distinct()

/** Common national ones. A callsign is a prefix, a digit, then up to three letters. */
private val PREFIXES = ("K W N AA AB KB KC KD KE WA WB G M F I DL DK EA EI HA HB JA JE LA LU LZ OE OH OK ON OZ PA " +
    "PY SM SP SV UA UR VE VA VK YO ZL ZS").split(" ")

private fun usable(word: String, chars: Set<Char>) = word.all { it in chars }

/** How many characters the words or callsigns of a round are made from. */
fun charactersIn(progress: Progress, kind: CopyKind): Int {
    val chars = progress.known()
    val letters = chars.count { it in LETTERS }
    if (kind == CopyKind.Callsigns) return letters + chars.count { it in DIGITS }
    return if (letters > 1) letters else chars.size
}

fun canCopyCallsigns(progress: Progress): Boolean {
    val chars = progress.known().toSet()
    return DIGITS.any { it in chars } && PREFIXES.any { usable(it, chars) }
}

private fun group(chars: List<Char>, random: Random) =
    String(CharArray(2 + random.nextInt(3)) { chars.random(random) })

/** Letters to make up groups from while there are too few real words. */
private fun forGroups(chars: List<Char>) = chars.filter { it in LETTERS }.let { if (it.size > 1) it else chars }

/** A round of different words, shortest first, using only characters met so far. */
fun buildRound(progress: Progress, kind: CopyKind, random: Random = Random): List<String> {
    val chars = progress.known()
    val round = LinkedHashSet<String>()
    if (kind == CopyKind.Callsigns) {
        val prefixes = PREFIXES.filter { usable(it, chars.toSet()) }
        val digits = chars.filter { it in DIGITS }
        val letters = chars.filter { it in LETTERS }
        fun callsign() = prefixes.random(random) + digits.random(random) +
            String(CharArray(2 + random.nextInt(2)) { letters.random(random) })
        // Few characters make few callsigns, so some may repeat.
        repeat(ROUND * 20) { if (round.size < ROUND) round += callsign() }
        return (round + List(ROUND - round.size) { callsign() }).sortedBy(String::length)
    }
    round += WORDS.filter { usable(it, chars.toSet()) }.shuffled(random).take(ROUND)
    val letters = forGroups(chars)
    while (round.size < ROUND) round += group(letters, random)
    return round.sortedBy(String::length)
}

/** Marks which characters of [target] were copied, allowing for missed or extra ones (longest common subsequence). */
fun compare(target: String, typed: String): List<Boolean> {
    val best = Array(target.length + 1) { IntArray(typed.length + 1) }
    for (i in target.indices.reversed()) for (j in typed.indices.reversed()) {
        best[i][j] = if (target[i] == typed[j]) best[i + 1][j + 1] + 1 else max(best[i + 1][j], best[i][j + 1])
    }
    val copied = BooleanArray(target.length)
    var i = 0
    var j = 0
    while (i < target.length && j < typed.length) when {
        target[i] == typed[j] -> {
            copied[i++] = true
            j++
        }
        best[i + 1][j] >= best[i][j + 1] -> i++
        else -> j++
    }
    return copied.toList()
}

/** What one character is worth: more when it is picked from more characters, and more at higher speeds. */
fun worth(characters: Int, wpm: Int) = log2(max(2, characters).toDouble()) * wpm / 10

/** Characters copied, less any extra ones typed, so guessing does not pay. */
fun copiedCount(target: String, typed: String) =
    max(0, compare(target, typed).count { it } - max(0, typed.length - target.length))

/** The harder of two speeds. A lower one can win if the words were made from more characters. */
fun betterSpeed(a: BestSpeed, b: BestSpeed): BestSpeed {
    if (a.wpm == 0 || b.wpm == 0) return if (a.wpm != 0) a else b
    val known = a.characters != 0 && b.characters != 0
    val x = if (known) worth(a.characters, a.wpm) else a.wpm.toDouble()
    val y = if (known) worth(b.characters, b.wpm) else b.wpm.toDouble()
    // On a tie, keep the one that says how it was measured.
    return if (y > x || (y == x && a.characters == 0)) b else a
}

const val SPEED_ROUND = 20
val SPEEDS = 5..40

/** Short words of similar length, so speed is what makes them harder. */
fun buildSpeedRound(progress: Progress, random: Random = Random): List<String> {
    val chars = progress.known()
    val words = WORDS.filter { it.length in 3..5 && usable(it, chars.toSet()) }.shuffled(random).take(SPEED_ROUND)
    val letters = forGroups(chars)
    return words + List(SPEED_ROUND - words.size) { group(letters, random) }
}

/** A little below the best so far, or the speed already in use. */
fun startSpeed(best: Int, current: Int) = max(SPEEDS.first, if (best != 0) best - 3 else current)

/** Climbs quickly until the first miss, then one up for a hit and two down for a miss. */
fun nextSpeed(speed: Int, answers: List<Boolean>): Int {
    val step = if (answers.lastOrNull() != true) -2 else if (answers.all { it }) 2 else 1
    return (speed + step).coerceIn(SPEEDS)
}

/** The average over the second half, once the speed has settled. */
fun speedReached(speeds: List<Int>) = speeds.takeLast(SPEED_ROUND / 2).average().roundToInt()

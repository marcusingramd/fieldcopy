package net.fieldcopy.app.learn

import kotlin.math.min
import kotlin.random.Random

/** A practice contact with made-up stations. */
enum class QsoKind(val label: String, val text: String, val count: Int, val fields: List<Field>, val turn: Double) {
    Contact(
        "One contact",
        "A station calls CQ. Answer, exchange a report and your name, and say goodbye.",
        1,
        listOf(Field.Call, Field.Report, Field.Name, Field.Place),
        3.0,
    ),
    Contest(
        "Contest",
        "Call CQ and work five stations. Each sends its callsign, then a report and a number.",
        5,
        listOf(Field.Call, Field.Number),
        1.8,
    ),
    Pileup(
        "Pile-up",
        "Call CQ and four stations answer at once. Pick them out one at a time and note their state.",
        4,
        listOf(Field.Call, Field.State),
        1.8,
    ),
}

enum class Field(val label: String) {
    Call("Callsign"), Report("Report"), Name("Name"), Place("Place"), Number("Number"), State("State")
}

/** A made-up station. */
data class Other(
    val call: String,
    val name: String,
    val place: String,
    /** The report it gives. */
    val report: String,
    /** What it sends in a contest. */
    val number: String,
    val state: String,
    /** How it sounds: its pitch beside the user's, its share of the chosen speed, how loud and how late. */
    val hz: Double = 0.0,
    val pace: Double = 1.0,
    val level: Double = 1.0,
    val late: Double = 0.0,
) {
    operator fun get(field: Field) = when (field) {
        Field.Call -> call
        Field.Report -> report
        Field.Name -> name
        Field.Place -> place
        Field.Number -> number
        Field.State -> state
    }

    fun isRight(field: Field, value: String) = tidy(field, value) == tidy(field, this[field])

    /** As it counts: 5NN is 599, and 012 is 12. */
    private fun tidy(field: Field, value: String): String {
        val clean = value.uppercase().filterNot(Char::isWhitespace)
        if (field != Field.Report && field != Field.Number) return clean
        return clean.replace('N', '9').replace(Regex("[TO]"), "0").replace(Regex("^0+(?=.)"), "")
    }
}

/** Something sent by a station, or by the user if there is no station. */
data class Over(val from: Int?, val text: String)

/** What the stations wait for. */
enum class QsoStep { Cq, Call, Report, End, Done }

private fun list(text: String) = text.trim().split(Regex("\\s+"))

private val NAMES = list(
    """JOHN BOB BILL JIM MIKE DAVE TOM STEVE PAUL MARK PETER HANS UWE JAN LARS OLE SVEN IVAN ALEX NICK JOSE LUIS MARIO
    PIERRE KEN ANNA MARIA SUE MARY JANE LINDA EVA RON DON RAY JOE JACK GARY KEVIN BRIAN ERIC DAN ED AL SAM MAX LEO FRED
    FRANK KARL""",
)
private val HOMES = listOf(
    "W K N KB KD WA AB" to "BOSTON CHICAGO DALLAS DENVER SEATTLE MIAMI ATLANTA RENO OMAHA TULSA",
    "G M0 2E0 G4" to "LONDON LEEDS YORK BRISTOL KENT DEVON",
    "DL DK DJ" to "BERLIN HAMBURG BONN DRESDEN ULM",
    "F" to "PARIS LYON NICE LILLE",
    "I IK IZ" to "ROME MILANO TORINO BARI",
    "EA" to "MADRID VIGO SEVILLA",
    "SM" to "MALMO STOCKHOLM",
    "OH" to "TURKU OULU",
    "PA" to "UTRECHT BREDA",
    "OK" to "PRAGUE BRNO",
    "VE" to "TORONTO OTTAWA CALGARY",
    "JA" to "TOKYO OSAKA KYOTO",
    "VK" to "SYDNEY PERTH BRISBANE",
    "ZL" to "AUCKLAND",
).map { (prefixes, places) -> list(prefixes) to list(places) }

/** States by the number in a callsign. */
private val STATES = listOf(
    "CO MN IA", "MA ME CT", "NY NJ", "PA MD", "VA NC GA FL", "TX OK LA", "CA", "WA OR AZ", "MI OH WV", "IL IN WI",
).map(::list)
private val OFFSETS = listOf(-170.0, 130.0, -60.0, 230.0)
private val REPORT = Regex("[1-5][1-9N][0-9NT]")
private val SIGNAL = Regex("<[A-Z]+>")

private fun wantsAgain(text: String) = Regex("\\?|AGN|RPT|QSM").containsMatchIn(text)

/** Without spaces, as those are where most sending goes wrong. */
private fun squash(text: String) = text.replace(Regex("<[A-Z]+>|[^A-Z0-9/]"), "")

private fun distance(a: String, b: String): Int {
    var row = IntArray(b.length + 1) { it }
    for (i in 1..a.length) {
        val next = IntArray(b.length + 1)
        next[0] = i
        for (j in 1..b.length) {
            next[j] = minOf(row[j] + 1, next[j - 1] + 1, row[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
        }
        row = next
    }
    return row[b.length]
}

/** Whether the last word hands over, so there is no need to wait. */
fun handsOver(text: String): Boolean {
    val words = list(text)
    val last = words.last()
    if (Regex("<(?:KN|SK|AR|BK)>").matches(last) || last.endsWith('?')) return true
    // A lone K can also be the start of a callsign.
    return words.size > 1 && last in setOf("K", "KN", "BK", "TU") && words[words.size - 2] !in setOf("DE", "K")
}

/** A contact so far. */
data class Qso(
    val kind: QsoKind,
    val me: String,
    val others: List<Other>,
    val step: QsoStep,
    /** The station in contact, if there is one. */
    val current: Int? = null,
    /** The stations worked, in order. */
    val worked: List<Int> = emptyList(),
    /** What was sent last, for sending it again. */
    val last: List<Over> = emptyList(),
    /** Characters of callsigns that the user sent correctly. */
    val sent: Int = 0,
    /** How many times they were asked to slow down. */
    val slower: Int = 0,
) {
    data class Reply(val qso: Qso, val overs: List<Over>)

    val done get() = step == QsoStep.Done
    private val waiting get() = others.indices - worked.toSet()
    private val same get() = Reply(this, last)
    private val nothing get() = Reply(this, emptyList())

    private fun say(vararg overs: Over) = say(overs.toList())

    private fun say(overs: List<Over>) = Reply(copy(last = overs), overs)

    /** From one station, without changing what is sent again. */
    private fun aside(from: Int, text: String) = Reply(this, listOf(Over(from, text)))

    /** Those who still want a contact call: the next one in a contest, or all at once. */
    private fun calling(): Reply {
        if (waiting.isEmpty()) return Reply(copy(step = QsoStep.Done, current = null, last = emptyList()), emptyList())
        val now = if (kind == QsoKind.Contest) waiting.take(1) else waiting
        return copy(step = QsoStep.Call, current = null).say(now.map { Over(it, others[it].call) })
    }

    /** What the other stations send after the user has sent [text]. */
    fun respond(text: String): Reply {
        val said = squash(text)
        if (said.isEmpty() && '?' !in text) return nothing
        if ("QRS" in said && last.isNotEmpty()) return Reply(copy(slower = min(3, slower + 1)), last)
        return if (kind == QsoKind.Contact) inContact(text, said) else calledBy(text, said)
    }

    private fun inContact(text: String, said: String): Reply {
        val other = others[0]
        val over = "$me DE ${other.call}"
        // Without the callsigns, whose digits could look like a report.
        val rest = said.replace(me, " ").replace(other.call, " ")
        val hasReport = REPORT.containsMatchIn(rest)
        return when (step) {
            QsoStep.Call -> when {
                me in said -> copy(
                    step = QsoStep.Report,
                    sent = sent + me.length + if (other.call in said) other.call.length else 0,
                ).say(
                    Over(
                        0,
                        "$over R TNX FER CALL <BT> UR RST ${other.report} ${other.report} <BT> NAME ${other.name} " +
                            "${other.name} <BT> QTH ${other.place} ${other.place} <BT> HW? $over K",
                    ),
                )
                wantsAgain(text) || said.length < 3 -> same
                else -> aside(0, "PSE UR CALL AGN? DE ${other.call} K")
            }
            QsoStep.Report -> {
                if (!hasReport && wantsAgain(text)) {
                    val parts = listOf(
                        "NAME|NM|OP" to "NAME ${other.name} ${other.name}",
                        "QTH|PLACE" to "QTH ${other.place} ${other.place}",
                        "RST|RPRT" to "RST ${other.report} ${other.report}",
                        "CALL" to "CALL ${other.call} ${other.call}",
                    ).filter { (asked, _) -> Regex(asked).containsMatchIn(rest) }.map { it.second }
                    return if (parts.isEmpty()) same else aside(0, "R ${parts.joinToString(" <BT> ")} K")
                }
                if (!hasReport) return aside(0, "R UR RST? MY RST? K")
                val name = Regex("\\b(?:NAME|NM|OP)\\s+(?:IS\\s+|HR\\s+)*([A-Z]{2,12})\\b").find(text)?.groupValues?.get(1)
                copy(step = QsoStep.End).say(Over(0, "R R FB ${name ?: "OM"} TNX FER QSO <BT> 73 ES GL <AR> $over <SK>"))
            }
            QsoStep.End ->
                if (wantsAgain(text)) same
                else copy(step = QsoStep.Done, worked = listOf(0)).say(Over(0, "E E"))
            else -> nothing
        }
    }

    private fun calledBy(text: String, said: String): Reply {
        fun exchange(o: Other) = if (kind == QsoKind.Contest) o.number else o.state
        return when (step) {
            QsoStep.Cq -> calling()
            QsoStep.Call -> {
                val found = waiting.find { others[it].call in said }
                if (found != null) {
                    val o = others[found]
                    val reported = REPORT.containsMatchIn(said.replace(o.call, " ").replace(me, " "))
                    // The callsign without a report yet.
                    if (!reported) return say(Over(found, if (kind == QsoKind.Contest) "RR NR?" else "R R UR RST? K"))
                    return copy(current = found, step = QsoStep.Report, sent = sent + o.call.length)
                        .say(Over(found, if (kind == QsoKind.Contest) "R 5NN ${o.number}" else "R R UR 5NN 5NN ${o.state} ${o.state} K"))
                }
                // Part of a callsign, or one with a mistake in it.
                val other = Regex("[1-5][1-9N][0-9NT]|AGN|RPT|PSE|CQ|DE|TEST|QRZ|TU|UR")
                val parts = text.replace(SIGNAL, " ").split(Regex("[^A-Z0-9/]+")).filter { it.length > 1 && !other.matches(it) }
                val meant = waiting.filter { i ->
                    val call = others[i].call
                    parts.any { it in call || (it.length > 3 && distance(it, call) < 2) }
                }
                if (meant.isEmpty()) calling() else say(meant.map { Over(it, "${others[it].call} ${others[it].call}") })
            }
            QsoStep.Report -> {
                val at = current!!
                if (wantsAgain(text) && !Regex("TU|73|QRZ").containsMatchIn(said)) {
                    return aside(at, exchange(others[at]).let { "$it $it" })
                }
                copy(worked = worked + at).calling()
            }
            else -> nothing
        }
    }

    /** What to send next, without giving away what the other station sent. */
    val hint
        get() = when (step) {
            QsoStep.Cq -> if (kind == QsoKind.Contest) "CQ TEST DE $me K" else "CQ CQ DE $me K"
            QsoStep.Call -> when (kind) {
                QsoKind.Contact -> "(their call) DE $me K"
                QsoKind.Contest -> "(their call) 5NN ${"${worked.size + 1}".padStart(3, '0')}"
                QsoKind.Pileup -> "(one call) 5NN"
            }
            QsoStep.Report -> if (kind == QsoKind.Contact) "R UR RST 599 NAME (your name) K" else "TU"
            QsoStep.End -> "TU 73 <SK>"
            QsoStep.Done -> ""
        }
    val tip
        get() = when (kind) {
            QsoKind.Contact -> "Send AGN? to hear it again, or QRS for slower."
            QsoKind.Contest -> "Send ? to hear it again."
            QsoKind.Pileup -> "If you only copied part of a call, send that part and ?"
        }

    /** Characters of what the user wrote down that are right. */
    fun copied(entries: List<Map<Field, String>>) = worked.withIndex().sumOf { (row, i) ->
        kind.fields.sumOf { if (others[i].isRight(it, entries[row][it] ?: "")) others[i][it].length else 0 }
    }

    companion object {
        private fun makeOther(kind: QsoKind, random: Random): Other {
            // Several at once are from one country, as they usually are for a park.
            val (prefixes, places) = if (kind == QsoKind.Pileup || random.nextDouble() < 0.4) HOMES[0] else HOMES.random(random)
            val prefix = prefixes.random(random)
            val digit = if (prefix.last().isDigit()) "" else "${random.nextInt(10)}"
            val call = prefix + digit + String(CharArray(if (random.nextDouble() < 0.35) 2 else 3) { LETTERS.random(random) })
            return Other(
                call,
                NAMES.random(random),
                places.random(random),
                "5${listOf(5, 6, 7, 7, 8, 9, 9).random(random)}9",
                "${1 + (random.nextDouble().let { it * it } * 900).toInt()}".padStart(3, '0'),
                STATES[call.first(Char::isDigit).digitToInt()].random(random),
                pace = if (kind == QsoKind.Contact) 1.0 else 0.9 + random.nextDouble() * 0.25,
            )
        }

        fun begin(kind: QsoKind, me: String, random: Random = Random): Reply {
            val others = mutableListOf<Other>()
            while (others.size < kind.count) {
                val other = makeOther(kind, random)
                if ((others.map(Other::call) + me).any { distance(it, other.call) < 3 }) continue
                others += if (kind != QsoKind.Pileup) other else other.copy(
                    hz = OFFSETS[others.size],
                    level = 0.55 + random.nextDouble() * 0.45,
                    late = random.nextDouble() * 1.5,
                )
            }
            // In the first kind someone else calls CQ.
            if (kind != QsoKind.Contact) return Reply(Qso(kind, me, others, QsoStep.Cq), emptyList())
            return Qso(kind, me, others, QsoStep.Call, current = 0)
                .say(Over(0, "CQ CQ CQ DE ${others[0].call} ${others[0].call} K"))
        }
    }
}

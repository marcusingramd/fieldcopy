package net.fieldcopy.app.learn

/** Also what is sent, such as `<AR>` or QTH. Angle brackets mean the letters are sent as one signal, with no gaps. */
data class Code(val id: String, val meaning: String)

enum class CodeGroup(val label: String, val text: String, list: String) {
    Prosigns(
        "Prosigns",
        "Short signals that keep a contact running smoothly. Letters with a line above are sent as one signal.",
        """
        <AR> End of message
        <SK> End of contact
        K Go ahead, anyone
        <KN> Go ahead, named station only
        R Received
        <BT> New section
        <AS> Wait
        <BK> Back to you
        <SN> Understood
        <KA> Start of message
        <CL> Closing down
        <HH> Mistake, correction follows
        <SOS> Distress call
        """,
    ),
    QCodes(
        "Q-codes",
        "Three-letter codes that stand for common phrases. Add a question mark to turn most of them into a question.",
        """
        QTH My location is
        QSL I confirm receipt
        QRZ Who is calling me?
        QSO A contact
        QRM Interference from other stations
        QRN Static noise
        QSB Your signal is fading
        QRS Send more slowly
        QRQ Send faster
        QRL This frequency is busy
        QSY Change frequency
        QRP Reduce power
        QRO Increase power
        QRV I am ready
        QRX Stand by, I will call you again
        QRT Stop sending
        """,
    ),
    Abbreviations(
        "Abbreviations",
        "Shortened words and phrases you will hear in most contacts.",
        """
        CQ Calling any station
        DE From, or this is
        73 Best regards
        TU Thank you
        UR Your, or you are
        RST Signal report
        5NN 599, a perfect signal report
        ES And
        FB Excellent
        OM A friendly name for an operator
        GM Good morning
        GA Good afternoon
        GE Good evening
        GN Good night
        HW How do you copy?
        AGN Again
        PSE Please
        TNX Thank you
        RIG Radio equipment
        ANT Antenna
        PWR Power
        WX Weather
        DX Long distance
        HI Laughter
        HR Here
        NR Number
        OP Operator
        STN Station
        SIG Signal
        ABT About
        VY Very
        FER For
        CPY Copy
        CFM Confirm
        WKD Worked, or contacted
        GL Good luck
        CUL See you later
        88 Love and kisses
        YL A female operator
        XYL Wife
        """,
    ),
    ;

    val items = list.trimIndent().trim().lines().map { Code(it.substringBefore(' '), it.substringAfter(' ')) }
}

val ALL_CODES = CodeGroup.entries.flatMap(CodeGroup::items)

private val PROSIGNS = ALL_CODES.filter { it.id.startsWith('<') }.associateBy { signals(it.id)[0] }

/** The prosign a signal stands for. The mistake signal is eight dits, but few people count them. */
fun findProsign(code: String) = PROSIGNS[if (code.length >= 7 && code.all { it == '.' }) "........" else code]

private const val LEVEL_SIZE = 4

/** Its number is its place in the group. */
data class CodeLevel(val group: CodeGroup, val number: Int, val items: List<Code>)

val CODE_LEVELS = CodeGroup.entries.flatMap { group ->
    val size = group.items.size
    val count = (size + LEVEL_SIZE - 1) / LEVEL_SIZE
    // Split evenly, so the last level is not left with a single code.
    fun edge(i: Int) = (i * size + count - 1) / count
    List(count) { CodeLevel(group, it + 1, group.items.subList(edge(it), edge(it + 1))) }
}

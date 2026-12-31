package net.fieldcopy.app.ui.learn

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import net.fieldcopy.app.R
import net.fieldcopy.app.learn.Keyed
import net.fieldcopy.app.learn.KeyedItem
import net.fieldcopy.app.learn.Mark
import net.fieldcopy.app.learn.Over
import net.fieldcopy.app.learn.Points
import net.fieldcopy.app.learn.Qso
import net.fieldcopy.app.learn.QsoKind
import net.fieldcopy.app.learn.handsOver
import net.fieldcopy.app.learn.keyedText
import net.fieldcopy.app.learn.readKeyed
import net.fieldcopy.app.learn.signals
import net.fieldcopy.app.learn.worth
import net.fieldcopy.app.log.isCallsign
import net.fieldcopy.app.sound.LocalPlayer
import net.fieldcopy.app.sound.Part
import net.fieldcopy.app.sound.Player
import net.fieldcopy.app.sound.SoundSettings
import net.fieldcopy.app.ui.Chips
import net.fieldcopy.app.ui.Choice
import net.fieldcopy.app.ui.Field
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.Kind
import net.fieldcopy.app.ui.SwitchRow
import net.fieldcopy.app.ui.Symbol
import net.fieldcopy.app.ui.theme.mono
import net.fieldcopy.app.ui.theme.success
import net.fieldcopy.app.learn.Field as Copied

/** Letters and digits. */
private const val CHARACTERS = 36

private fun Points.of(kind: QsoKind) = when (kind) {
    QsoKind.Contact -> contact
    QsoKind.Contest -> contest
    QsoKind.Pileup -> pileup
}

private fun Points.with(kind: QsoKind, points: Int) = when (kind) {
    QsoKind.Contact -> copy(contact = max(contact, points))
    QsoKind.Contest -> copy(contest = max(contest, points))
    QsoKind.Pileup -> copy(pileup = max(pileup, points))
}

/** How a contact is practiced. */
private data class QsoOptions(
    val kind: QsoKind = QsoKind.Contact,
    val typing: Boolean = false,
    /** Whether what the others send is shown. */
    val open: Boolean = false,
    val guide: Boolean = true,
)

private enum class Sending { Them, Me }

/** A contact as it goes on. */
private class QsoRound(val options: QsoOptions, me: String, private val player: Player, private val sound: () -> SoundSettings, private val wait: (Long, () -> Unit) -> Job) {
    private val first = Qso.begin(options.kind, me)
    var qso by mutableStateOf(first.qso)
        private set
    var lines by mutableStateOf(emptyList<Over>())
        private set
    var items by mutableStateOf(emptyList<KeyedItem>())
    var entries by mutableStateOf(List(options.kind.count) { emptyMap<Copied, String>() })
    var sending by mutableStateOf<Sending?>(null)
        private set
    private var pending: Job? = null

    fun begin() = hear(first.overs)

    fun hear(overs: List<Over> = qso.last, again: Boolean = false) {
        if (overs.isEmpty()) return
        if (!again) lines = lines + overs
        val slow = 0.85.pow(qso.slower)
        sending = Sending.Them
        pending?.cancel()
        // Shown, so there is only a moment to wait.
        if (sound().silent) pending = wait(600) { sending = null }
        else player.playTogether(
            overs.map { (from, text) ->
                val o = qso.others[from!!]
                Part(text, o.hz, o.level, 0.4 + o.late, o.pace * max(slow, 0.75), o.pace * slow)
            },
            sound(),
        ) { sending = null }
    }

    /** The user's turn is over. */
    fun finish(text: String, written: Boolean = false) {
        items = emptyList()
        if (text.isEmpty()) return
        if (!written) lines = lines + Over(null, text)
        val next = qso.respond(text)
        qso = next.qso
        hear(next.overs)
    }

    fun type(draft: String, wpm: Int) {
        val text = draft.trim().uppercase().replace(Regex("\\s+"), " ")
        if (text.isEmpty()) return
        if (sound().silent) return finish(text)
        lines = lines + Over(null, text)
        pending?.cancel()
        sending = Sending.Me
        player.play(text, sound().copy(wpm = wpm, effectiveWpm = wpm)) {
            sending = null
            finish(text, written = true)
        }
    }

    /** Keying breaks in on a station that is sending. */
    fun interrupt() {
        pending?.cancel()
        player.stop()
        sending = null
    }

    /** Shown from the start, or once the station has been worked. */
    fun shows(from: Int) = options.open || qso.done || from in qso.worked

    fun points(sound: SoundSettings, keying: Int) = if (sound.silent || options.open) 0 else (
        qso.copied(entries) * worth(CHARACTERS, min(sound.wpm, sound.effectiveWpm)) +
            if (options.typing) 0.0 else qso.sent * worth(CHARACTERS, keying)
        ).roundToInt()
}

@Composable
fun QsoScreen(study: Studying, onExit: () -> Unit) {
    val player = LocalPlayer.current
    val scope = rememberCoroutineScope()
    val latest by rememberUpdatedState(study)
    var options by remember { mutableStateOf(QsoOptions()) }
    var call by remember { mutableStateOf(study.settings.log.call) }
    var bad by remember { mutableStateOf(false) }
    var current by remember { mutableStateOf<QsoRound?>(null) }
    /** The points, once it is over. */
    var points by remember { mutableStateOf<Int?>(null) }
    DisposableEffect(Unit) { onDispose(player::stop) }
    val start = {
        val own = call.trim().uppercase()
        bad = !isCallsign(own)
        if (!bad) {
            study.change { it.copy(log = it.log.copy(call = own)) }
            points = null
            current = QsoRound(options, own, player, { latest.sound }) { ms, action ->
                scope.launch {
                    delay(ms)
                    action()
                }
            }
        }
    }

    val round = current
    if (round == null) return ActivityFrame(study, onExit) {
        StartPage(
            "Contacts",
            options.kind.text,
            QsoKind.entries.map { "Best ${it.label.lowercase().removePrefix("one ")}" to scoreText(study.progress.points.of(it)) },
            onStart = start,
            options = { Chips(QsoKind.entries, options.kind, QsoKind::label) { options = options.copy(kind = it) } },
        ) {
            val error = "Enter a callsign. If you have none, make one up, such as W1ABC."
            Field("Your callsign", call, Modifier.fillMaxWidth(), Kind.Capitals, if (bad) error else null) { call = it }
            Choice("Send with", listOf(false to "Key", true to "Keyboard"), options.typing) { options = options.copy(typing = it) }
            SwitchRow("Show what to send", null, options.guide) { options = options.copy(guide = it) }
            SwitchRow("Show what they send", "Without points.", options.open) { options = options.copy(open = it) }
            Fold("Speed") { SpeedSettings(study) }
            Fold("Your key") { KeyOptions(study) }
        }
    }

    val end = {
        player.stop()
        val reached = round.points(study.sound, study.keying.wpm)
        study.learn { it.copy(points = it.points.with(round.options.kind, reached)) }
        points = reached
    }
    val over = points
    if (over != null) return ActivityFrame(study, onExit) { QsoResult(round, over, study, { current = null }, start) }
    key(round) { QsoPlay(round, study, onExit, end) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun QsoPlay(round: QsoRound, study: Studying, onExit: () -> Unit, onEnd: () -> Unit) {
    val qso = round.qso
    val typing = round.options.typing
    LaunchedEffect(round) {
        delay(300)
        round.begin()
    }
    val told = remember(round) {
        object : Keyed {
            override fun onChar(code: String, marks: List<Mark>) {
                round.items += readKeyed(code)
            }

            override fun onWord() {
                val text = keyedText(round.items)
                if (handsOver(text)) round.finish(text) else if (round.items.isNotEmpty()) round.items += KeyedItem.Char(' ')
            }
        }
    }
    val key = rememberKey(study, !typing && !qso.done, told)
    LaunchedEffect(key.on) { if (key.on) round.interrupt() }
    LaunchedEffect(round.items, key.on, key.code) {
        if (round.items.isEmpty() || key.on || key.code.isNotEmpty()) return@LaunchedEffect
        // After this long without keying it is the other station's turn.
        delay((max(round.options.kind.turn, 14 * study.keying.ditLength) * 1000).toLong())
        round.finish(keyedText(round.items))
    }
    val focus = remember { FocusRequester() }
    val keys = if (typing) Modifier else Modifier.keys(key, study.keying, focus)
    val writing = WindowInsets.isImeVisible
    val log = @Composable { modifier: Modifier -> QsoLog(round, modifier) { if (!typing) focus.requestFocus() } }
    val controls = @Composable {
        // The keyboard needs the room.
        if (!writing || typing) Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (!writing) Guide(round, onEnd)
            if (!qso.done) {
                if (typing) TypeRow(round, study.keying.wpm)
                else {
                    Row(Modifier.fillMaxWidth().heightIn(min = 16.dp), Arrangement.Center) { Dashes(key.code, 8.dp) }
                    KeyPads(key, study.keying.type, 112.dp)
                }
            }
        }
    }
    ActivityFrame(study, onExit, keys, wide = true) {
        BoxWithConstraints(Modifier.fillMaxSize()) {
            if (maxWidth >= 720.dp) Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Column(Modifier.weight(3f).fillMaxHeight(), Arrangement.spacedBy(12.dp)) {
                    Talk(round, study.sound.silent, Modifier.weight(1f))
                    controls()
                }
                log(Modifier.weight(2f))
            } else Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Talk(round, study.sound.silent, Modifier.weight(1f))
                log(Modifier.heightIn(max = 220.dp))
                controls()
            }
        }
    }
}

private fun inMorse(text: String) = text.split(' ')
    .joinToString(" / ") { signals(it).joinToString(" ") }.replace('.', '·').replace('-', '−')

@Composable
private fun Talk(round: QsoRound, silent: Boolean, modifier: Modifier) {
    val list = rememberLazyListState()
    val keyed = round.items.isNotEmpty()
    val count = round.lines.size + if (keyed) 1 else 0
    LaunchedEffect(count, round.items) { if (count > 0) list.animateScrollToItem(count - 1) }
    Surface(modifier.fillMaxWidth(), MaterialTheme.shapes.large, MaterialTheme.colorScheme.surfaceContainerLow) {
        LazyColumn(state = list, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            itemsIndexed(round.lines) { i, (from, text) ->
                Bubble(from == null) {
                    when {
                        from == null || round.shows(from) -> Text(text, style = it)
                        silent -> Text(inMorse(text), style = it)
                        else -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Symbol(R.drawable.ic_volume_up, "Heard", Modifier.size(20.dp))
                            Text(if (round.sending == Sending.Them && i == round.lines.size - 1) "Sending" else "• • •")
                        }
                    }
                }
            }
            if (keyed) item { Bubble(true) { KeyedLine(round.items, style = it) } }
        }
    }
}

@Composable
private fun Bubble(mine: Boolean, content: @Composable (TextStyle) -> Unit) =
    Row(Modifier.fillMaxWidth(), if (mine) Arrangement.End else Arrangement.Start) {
        val colors = MaterialTheme.colorScheme
        Surface(
            Modifier.padding(start = if (mine) 40.dp else 0.dp, end = if (mine) 0.dp else 40.dp),
            if (mine) RoundedCornerShape(20.dp, 4.dp, 20.dp, 20.dp) else RoundedCornerShape(4.dp, 20.dp, 20.dp, 20.dp),
            if (mine) colors.primaryContainer else colors.surfaceContainerHighest,
        ) {
            Row(Modifier.padding(12.dp, 8.dp)) { content(TextStyle(fontFamily = mono, fontSize = 15.sp, lineHeight = 22.sp)) }
        }
    }

/** What the user wrote down: those worked and the next, latest first. */
@Composable
private fun QsoLog(round: QsoRound, modifier: Modifier, onDone: () -> Unit) =
    Surface(modifier.fillMaxWidth(), MaterialTheme.shapes.large, MaterialTheme.colorScheme.surfaceContainer) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(12.dp), Arrangement.spacedBy(4.dp)) {
            Text("Your log", style = MaterialTheme.typography.titleMedium)
            for (row in min(round.qso.worked.size, round.entries.size - 1) downTo 0) {
                for (fields in round.options.kind.fields.chunked(2)) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (field in fields) OutlinedTextField(
                        round.entries[row][field] ?: "",
                        { new ->
                            round.entries = round.entries.mapIndexed { i, x -> if (i == row) x + (field to new.uppercase()) else x }
                        },
                        Modifier.weight(1f),
                        label = { Text(if (round.entries.size > 1) "${row + 1}. ${field.label}" else field.label, maxLines = 1) },
                        textStyle = MaterialTheme.typography.bodyLarge.copy(fontFamily = mono),
                        keyboardOptions = KeyboardOptions(KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions {
                            defaultKeyboardAction(ImeAction.Done)
                            onDone()
                        },
                        singleLine = true,
                    )
                }
            }
        }
    }

@Composable
private fun Guide(round: QsoRound, onEnd: () -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    val qso = round.qso
    if (qso.done) Text(
        if (qso.kind == QsoKind.Contact) "Contact finished" else "All stations worked",
        style = MaterialTheme.typography.titleMedium,
    ) else if (round.options.guide) {
        Text("Send ${qso.hint}", fontFamily = mono, fontWeight = FontWeight.Medium, fontSize = 15.sp)
        Hint(qso.tip)
    }
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp, Alignment.End)) {
        if (qso.done) Button(onEnd) { Text("Check log") } else {
            TextButton({ round.hear(again = true) }, enabled = qso.last.isNotEmpty() && round.sending == null) { Text("Hear again") }
            FilledTonalButton(onEnd) { Text("Check log") }
        }
    }
}

@Composable
private fun TypeRow(round: QsoRound, wpm: Int) = Row(
    Modifier.fillMaxWidth(),
    Arrangement.spacedBy(8.dp),
    Alignment.CenterVertically,
) {
    var draft by remember { mutableStateOf("") }
    val send = {
        if (round.sending != Sending.Me) {
            round.type(draft, wpm)
            draft = ""
        }
    }
    OutlinedTextField(
        draft,
        { draft = it.uppercase() },
        Modifier.weight(1f),
        label = { Text("Type what to send") },
        keyboardOptions = KeyboardOptions(KeyboardCapitalization.Characters, autoCorrectEnabled = false, imeAction = ImeAction.Send),
        keyboardActions = KeyboardActions { send() },
        singleLine = true,
    )
    Button(send, enabled = round.sending != Sending.Me) { Text("Send") }
}

@Composable
private fun ColumnScope.QsoResult(round: QsoRound, points: Int, study: Studying, onChange: () -> Unit, onAgain: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Stage {
        Text("$points", style = bigStyle)
        Text("Points", style = MaterialTheme.typography.titleLarge)
        Hint(
            when {
                round.options.open -> "No points when the text is shown"
                study.sound.silent -> "No points in silent mode"
                else -> "Best ${study.progress.points.of(round.options.kind)}"
            },
        )
        if (round.qso.worked.isEmpty()) Hint("No contacts finished")
        round.qso.worked.forEachIndexed { row, i ->
            val other = round.qso.others[i]
            Surface(Modifier.widthIn(max = 640.dp).fillMaxWidth(), MaterialTheme.shapes.large, colors.surfaceContainer) {
                Column(Modifier.padding(16.dp, 12.dp), Arrangement.spacedBy(12.dp)) {
                    for (fields in round.options.kind.fields.chunked(2)) Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        for (field in fields) {
                            val typed = round.entries[row][field]?.trim().orEmpty()
                            val right = other.isRight(field, typed)
                            Column(Modifier.weight(1f)) {
                                Text(field.label, color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        painterResource(if (right) R.drawable.ic_check else R.drawable.ic_close),
                                        if (right) "Right" else "Wrong",
                                        Modifier.size(20.dp),
                                        if (right) colors.success else colors.error,
                                    )
                                    Text(other[field], style = MaterialTheme.typography.titleMedium)
                                    if (!right && typed.isNotEmpty()) Text(typed, color = colors.error, textDecoration = TextDecoration.LineThrough)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    Buttons(Modifier.padding(top = 12.dp)) {
        FilledTonalButton(onChange) { Text("Change") }
        Button(onAgain) { Text("Go again") }
    }
}

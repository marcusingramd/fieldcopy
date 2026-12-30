package net.fieldcopy.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt
import kotlinx.coroutines.flow.drop
import net.fieldcopy.app.R
import net.fieldcopy.app.decoder.Conversation
import net.fieldcopy.app.decoder.Label
import net.fieldcopy.app.decoder.Station
import net.fieldcopy.app.decoder.Turn
import net.fieldcopy.app.decoder.Word
import net.fieldcopy.app.decoder.title
import net.fieldcopy.app.ui.theme.copyStyle
import net.fieldcopy.app.ui.theme.mono

private val CLOCK = DateTimeFormatter.ofPattern("HH:mm:ss").withZone(ZoneOffset.UTC)

private fun numbers(wpm: Double?, hz: Double?) =
    listOfNotNull(wpm?.let { "${it.roundToInt()}\u00a0WPM" }, hz?.let { "${it.roundToInt()}\u00a0Hz" })

@Composable
private fun Avatar(station: Station, size: Dp) {
    val colors = MaterialTheme.colorScheme
    val (back, front) = when (station.id % 3) {
        0 -> colors.primaryContainer to colors.onPrimaryContainer
        1 -> colors.tertiaryContainer to colors.onTertiaryContainer
        else -> colors.secondaryContainer to colors.onSecondaryContainer
    }
    Box(Modifier.size(size).clip(CircleShape).background(back), Alignment.Center) {
        val text = station.call?.substringBefore('/')?.takeLast(2) ?: "${station.id + 1}"
        Text(text, color = front, style = MaterialTheme.typography.labelLarge)
    }
}

/** Who has been heard, with what is known of each. */
@Composable
fun Stations(talk: Conversation, own: String, wide: Boolean, onLog: (Station) -> Unit) {
    val heard = remember(talk) { talk.stations.filter { x -> talk.messages.any { it.station == x.id } } }
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(heard, Station::id) { x ->
            Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surfaceContainer) {
                val log = x.call != null && x.call != own
                Row(
                    Modifier.padding(12.dp, 10.dp, if (log) 0.dp else 16.dp, 10.dp).widthIn(min = 120.dp),
                    Arrangement.spacedBy(if (wide) 10.dp else 8.dp),
                    Alignment.CenterVertically,
                ) {
                    Avatar(x, if (wide) 40.dp else 32.dp)
                    Column {
                        Text(x.label, style = callStyle(x))
                        val about = listOfNotNull(x.name, x.place).joinToString(", ", transform = ::title)
                        if (about.isNotEmpty()) Small(about, strong = true)
                        // Every message has these numbers too, so two stations fit next to each other on a phone.
                        val report = listOfNotNull(x.report?.let { "Report\u00a0$it" })
                        val measured = if (wide || report.isEmpty()) numbers(x.wpm, x.hz) else emptyList()
                        Small((report + measured).joinToString(", "))
                    }
                    if (log) IconButton({ onLog(x) }) { Symbol(R.drawable.ic_add, "Log ${x.call}") }
                }
            }
        }
    }
}

@Composable
private fun callStyle(station: Station) = MaterialTheme.typography.titleSmall.let {
    if (station.call == null) it else it.copy(fontFamily = mono)
}

@Composable
private fun Small(text: String, strong: Boolean = false) = Text(
    text,
    Modifier.widthIn(max = 200.dp),
    color = if (strong) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
    maxLines = 1,
    overflow = TextOverflow.Ellipsis,
    style = MaterialTheme.typography.bodySmall,
)

/** Who said what, as a chat that follows the latest unless it was scrolled back. */
@Composable
fun Chat(talk: Conversation, plain: Boolean, onPlain: (Boolean) -> Unit, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    Surface(modifier, MaterialTheme.shapes.large, colors.surfaceContainerLow) {
        Column {
            Surface(color = colors.surfaceContainer) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .toggleable(plain, role = Role.Switch, onValueChange = onPlain)
                        .padding(16.dp, 4.dp),
                    Arrangement.spacedBy(12.dp, Alignment.End),
                    Alignment.CenterVertically,
                ) {
                    Text("Write out abbreviations", style = MaterialTheme.typography.labelLarge)
                    Switch(plain, onCheckedChange = null)
                }
            }
            val list = rememberLazyListState()
            var follow by remember { mutableStateOf(true) }
            LaunchedEffect(list) {
                snapshotFlow { list.isScrollInProgress }.drop(1).collect { moving ->
                    if (!moving) follow = !list.canScrollForward
                }
            }
            LaunchedEffect(talk, plain) {
                if (follow && talk.messages.isNotEmpty()) list.scrollToItem(talk.messages.size - 1, Int.MAX_VALUE / 2)
            }
            SelectionContainer {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    list,
                    PaddingValues(12.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    itemsIndexed(talk.messages, { _, m -> m.id }) { i, m ->
                        val words = if (plain) talk.plain.getOrNull(i) ?: m.words else m.words
                        Bubble(m, talk.stations[m.station], words, plain)
                    }
                }
            }
        }
    }
}

@Composable
private fun Bubble(message: Turn, station: Station, words: List<Word>, plain: Boolean) =
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Avatar(station, 32.dp)
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.Bottom) {
                Text(station.label, style = callStyle(station))
                station.name?.let { Small(title(it), strong = true) }
                val time = CLOCK.format(Instant.ofEpochMilli(message.from.toLong()))
                Small((listOf("$time\u00a0UTC") + numbers(message.wpm, message.hz)).joinToString(", "))
            }
            Surface(
                shape = RoundedCornerShape(4.dp, 20.dp, 20.dp, 20.dp),
                color = MaterialTheme.colorScheme.surfaceContainerHighest,
            ) {
                val style = if (plain) MaterialTheme.typography.bodyLarge else copyStyle.copy(fontSize = 15.sp, lineHeight = 22.sp)
                Text(said(words), Modifier.padding(14.dp, 8.dp), style = style)
            }
        }
    }

/** Marks what the decoder was unsure of, and what it corrected. */
@Composable
private fun said(words: List<Word>) = buildAnnotatedString {
    val colors = MaterialTheme.colorScheme
    words.forEachIndexed { i, word ->
        if (i > 0 && word.text !in listOf(".", ",", "?")) append(' ')
        val call = word.label == Label.From || word.label == Label.To
        val style = SpanStyle(
            fontWeight = if (word.label == Label.Other) null else FontWeight.SemiBold,
            fontFamily = if (call) mono else null,
        )
        withStyle(style) { doubted(word.text, word.sure, colors.tertiary, colors.error) }
    }
}

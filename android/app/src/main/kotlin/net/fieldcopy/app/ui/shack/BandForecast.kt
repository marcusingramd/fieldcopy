package net.fieldcopy.app.ui.shack

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt
import net.fieldcopy.app.shack.LEVELS
import net.fieldcopy.app.shack.STRENGTHS
import net.fieldcopy.app.shack.levelOf

/** The same steps as on the map. */
@Composable
private fun shades(): (Int) -> Color {
    val colors = MaterialTheme.colorScheme
    val steps = STRENGTHS.map { colors.primary.copy(alpha = it).compositeOver(colors.surfaceContainerHighest) }
    return { if (it < 0) colors.surfaceContainerHighest else steps[it] }
}

/** With a band, it is for the map. */
@Composable
internal fun ForecastLegend(band: String?, modifier: Modifier = Modifier) = FlowRow(
    modifier,
    Arrangement.spacedBy(6.dp),
    itemVerticalAlignment = Alignment.CenterVertically,
) {
    val shade = shades()
    val style = MaterialTheme.typography.bodySmall
    val color = MaterialTheme.colorScheme.onSurfaceVariant
    Text("${if (band != null) "Days $band should reach" else "Days it should work"}:", color = color, style = style)
    Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
        Text("${LEVELS.first()}%", Modifier.padding(end = 4.dp), color = color, style = style)
        for (i in LEVELS.indices) Box(Modifier.size(16.dp, 12.dp).background(shade(i), RoundedCornerShape(2.dp)))
        Text("${LEVELS.last()}%", Modifier.padding(start = 4.dp), color = color, style = style)
    }
}

internal fun hourText(hour: Int) = "${"$hour".padStart(2, '0')}:00 UTC"

private val ROW = 28.dp

/** Each band by hour of the day, with the one that is on the map marked. */
@Composable
internal fun ForecastChart(chart: Map<String, List<Float>>, band: String, hour: Int, now: Int, onChoose: (String, Int) -> Unit) =
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        val colors = MaterialTheme.colorScheme
        val small = MaterialTheme.typography.labelSmall
        val shade = shades()
        val choose by rememberUpdatedState(onChoose)
        val names = chart.keys.toList()
        Row {
            Box(Modifier.width(40.dp))
            for (h in 0 until 24 step 6) Text(
                "$h".padStart(2, '0'),
                Modifier.weight(1f),
                color = if (now in h until h + 1) colors.onSurface else colors.onSurfaceVariant,
                fontWeight = if (now == h) FontWeight.Bold else null,
                style = small,
            )
        }
        Row {
            Column(Modifier.width(40.dp)) {
                for (name in names) Box(Modifier.height(ROW), Alignment.CenterStart) {
                    Text(name, color = colors.onSurfaceVariant, style = small)
                }
            }
            Canvas(
                Modifier.weight(1f).height(ROW * names.size)
                    .semantics {
                        // The same can be chosen above.
                        contentDescription = "Days that each band should work, by hour. " + names.joinToString(". ") { name ->
                            val best = chart.getValue(name).withIndex().maxBy { it.value }
                            "$name, best at ${hourText(best.index)} with ${best.value.roundToInt()}%"
                        }
                    }
                    .pointerInput(names) {
                        detectTapGestures { at ->
                            val row = (at.y / ROW.toPx()).toInt().coerceIn(names.indices)
                            choose(names[row], (at.x / size.width * 24).toInt().coerceIn(0, 23))
                        }
                    },
            ) {
                val gap = 2.dp.toPx()
                val cell = Size(size.width / 24 - gap, ROW.toPx() - gap)
                val round = CornerRadius(3.dp.toPx())
                names.forEachIndexed { row, name ->
                    chart.getValue(name).forEachIndexed { h, percent ->
                        val at = Offset(h * (cell.width + gap) + gap / 2, row * (cell.height + gap) + gap / 2)
                        drawRoundRect(shade(levelOf(percent)), at, cell, round)
                        if (name == band && h == hour) drawRoundRect(colors.onSurface, at, cell, round, Stroke(2.dp.toPx()))
                    }
                }
            }
        }
        chart[band]?.let { hours ->
            Text(
                "$band at ${hourText(hour)}: ${hours[hour].roundToInt()}% of days",
                Modifier.fillMaxWidth(),
                style = MaterialTheme.typography.titleSmall,
            )
        }
    }

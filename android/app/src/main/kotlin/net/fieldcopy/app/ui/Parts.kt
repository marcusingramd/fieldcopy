package net.fieldcopy.app.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt
import net.fieldcopy.app.R
import net.fieldcopy.app.text.Part

@Composable
fun Symbol(@DrawableRes id: Int, label: String? = null, modifier: Modifier = Modifier) =
    Icon(painterResource(id), label, modifier)

@Composable
fun Hint(text: String, modifier: Modifier = Modifier) = Text(
    text,
    modifier,
    color = MaterialTheme.colorScheme.onSurfaceVariant,
    style = MaterialTheme.typography.bodyMedium,
)

@Composable
fun Notice(text: String, error: Boolean, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    Surface(
        modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = if (error) colors.errorContainer else colors.tertiaryContainer,
    ) {
        Row(
            Modifier.padding(16.dp, 12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Symbol(if (error) R.drawable.ic_error else R.drawable.ic_warning)
            Text(text, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
fun <T> Choice(label: String, options: List<Pair<T, String>>, value: T, onChange: (T) -> Unit) =
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            options.forEachIndexed { i, (option, name) ->
                SegmentedButton(
                    selected = option == value,
                    onClick = { onChange(option) },
                    shape = SegmentedButtonDefaults.itemShape(i, options.size),
                ) {
                    Text(name, maxLines = 1)
                }
            }
        }
    }

@Composable
fun SwitchRow(label: String, hint: String?, checked: Boolean, onChange: (Boolean) -> Unit) = Row(
    Modifier.fillMaxWidth().toggleable(checked, role = Role.Switch, onValueChange = onChange).padding(vertical = 4.dp),
    horizontalArrangement = Arrangement.spacedBy(16.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    Column(Modifier.weight(1f)) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        if (hint != null) Hint(hint)
    }
    Switch(checked, onCheckedChange = null)
}

@Composable
fun NumberSlider(
    label: String,
    unit: String,
    value: Int,
    range: IntRange,
    step: Int,
    onChange: (Int) -> Unit,
) = ValueSlider(label, if (unit.isEmpty()) "$value" else "$value $unit", value, range, step, onChange)

/** [shown] is the value in words. */
@Composable
fun ValueSlider(label: String, shown: String, value: Int, range: IntRange, step: Int, onChange: (Int) -> Unit) = Column {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        Text(shown, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    Slider(
        value.toFloat(),
        onValueChange = { onChange((it / step).roundToInt() * step) },
        modifier = Modifier.semantics {
            contentDescription = label
            stateDescription = shown
        },
        valueRange = range.first.toFloat()..range.last.toFloat(),
    )
}

/** Text with the marked words in another color. */
@Composable
fun marked(parts: List<Part>) = buildAnnotatedString {
    val colors = MaterialTheme.colorScheme
    val mark = SpanStyle(color = colors.onTertiaryContainer, background = colors.tertiaryContainer)
    for (part in parts) {
        val text = part.text.trimEnd()
        if (part.changed) withStyle(mark) { append(text) } else append(text)
        append(part.text.substring(text.length))
    }
}

/** One of a few choices. */
@Composable
fun <T> Chips(options: List<T>, value: T, label: (T) -> String, enabled: (T) -> Boolean = { true }, onChange: (T) -> Unit) =
    FlowRow(Modifier.selectableGroup(), Arrangement.spacedBy(8.dp)) {
        for (option in options) FilterChip(
            option == value,
            { onChange(option) },
            { Text(label(option)) },
            enabled = enabled(option),
            leadingIcon = if (option == value) ({ Symbol(R.drawable.ic_check, null, Modifier.size(18.dp)) }) else null,
        )
    }

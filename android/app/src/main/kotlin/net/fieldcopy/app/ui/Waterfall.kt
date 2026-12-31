package net.fieldcopy.app.ui

import android.graphics.Bitmap
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Must match src-tauri/decoder/src/picture.rs. */
const val ROWS = 140
const val VALUES = ROWS + 1
private const val STEP = 9600f / 512
private const val LOWEST = 10 * STEP

private const val MIN_HZ = 200
private const val MAX_HZ = 2800
private val ALL = MIN_HZ..MAX_HZ
private const val COLUMNS = 480
private const val RANGE_DB = 45f
private const val ZOOM_HZ = 250
private const val MARK_HZ = 90
private const val SILENT = -75f

/** The pitches to show around a signal. Stays where it is until the signal nears the edge. */
internal fun around(hz: Int, now: IntRange): IntRange {
    val middle = (now.first + now.last) / 2
    if (now.last - now.first == ZOOM_HZ * 2 && abs(hz - middle) < ZOOM_HZ * 0.6) return now
    val low = (hz - ZOOM_HZ).coerceIn(MIN_HZ, MAX_HZ - ZOOM_HZ * 2)
    return low..low + ZOOM_HZ * 2
}

/** What the picture was drawn from, kept while other screens are open. */
class Sound {
    /** Every pitch, so that what has passed can be shown at any zoom. Written around in a circle. */
    internal val bitmap: Bitmap = Bitmap.createBitmap(COLUMNS, ROWS, Bitmap.Config.ARGB_8888)
    private val values = FloatArray(60 * VALUES)
    private val pixels = IntArray(ROWS)
    private var top = -60f

    /** The next column to write. */
    var at by mutableIntStateOf(0)
        private set

    /** Changes with the bitmap, which can't tell that it has to be drawn again. */
    var drawn by mutableIntStateOf(0)
        private set

    /** Loudness from 0 to 1. */
    var level by mutableStateOf(0f)
        private set

    /** Whether there has been no sound at all for a while. */
    var silent by mutableStateOf(false)
        private set
    private var quiet = 0

    fun read(picture: (FloatArray) -> Int, color: Int) {
        val count = picture(values)
        if (count == 0) return
        for (column in 0 until count) {
            val from = column * VALUES
            val loudness = values[from]
            quiet = if (loudness > SILENT) 0 else quiet + 1
            top = max(top - 0.05f, -90f)
            for (i in 1..ROWS) top = max(top, values[from + i])
            for (i in 0 until ROWS) {
                val strength = max(0f, 1 - (top - values[from + 1 + i]) / RANGE_DB)
                val alpha = (strength * strength * 255).toInt()
                pixels[ROWS - 1 - i] = (alpha shl 24) or (color and 0xFFFFFF)
            }
            bitmap.setPixels(pixels, 0, 1, (at + column) % COLUMNS, 0, 1, ROWS)
            level = max(level - 0.02f, ((loudness - SILENT) / 65).coerceIn(0f, 1f))
        }
        at = (at + count) % COLUMNS
        drawn++
        silent = quiet > 180
    }

    fun clear() {
        bitmap.eraseColor(0)
        drawn++
        level = 0f
        silent = false
        quiet = 0
    }
}

/** Sound over time, low pitches at the bottom. Morse shows as a broken line. Touching it picks a pitch. */
@Composable
fun Waterfall(
    sound: Sound,
    listening: Boolean,
    picture: (FloatArray) -> Int,
    hz: Int?,
    onPick: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MaterialTheme.colorScheme
    val color = colors.primary.toArgb()
    var zoomed by remember { mutableStateOf(true) }
    var near by remember { mutableStateOf(ALL) }
    val next = if (!listening) ALL else if (hz == null) near else around(hz, near)
    if (next != near) near = next
    val view = if (zoomed) next else ALL
    val shown by rememberUpdatedState(view)
    val pick by rememberUpdatedState(onPick)

    LaunchedEffect(listening, color) {
        if (!listening) return@LaunchedEffect sound.clear()
        while (true) withFrameNanos { sound.read(picture, color) }
    }

    Box(
        modifier
            .clip(MaterialTheme.shapes.large)
            .background(colors.surfaceContainerHigh)
            .pointerInput(Unit) {
                detectTapGestures { at ->
                    val pitch = shown.last - at.y / size.height * (shown.last - shown.first)
                    pick((pitch / 10).roundToInt() * 10)
                }
            }
            .clearAndSetSemantics {},
    ) {
        Box(Modifier.fillMaxSize().drawBehind {
            if (sound.drawn == 0) return@drawBehind
            val image = sound.bitmap.asImageBitmap()
            fun row(pitch: Int) = ROWS - (pitch - LOWEST) / STEP
            val from = max(0, row(view.last).roundToInt())
            val rows = min(ROWS, row(view.first).roundToInt()) - from
            val old = COLUMNS - sound.at
            val cut = (size.width * old / COLUMNS).roundToInt()
            fun part(first: Int, count: Int, x: Int, width: Int) {
                if (count > 0 && width > 0) drawImage(
                    image,
                    IntOffset(first, from),
                    IntSize(count, rows),
                    IntOffset(x, 0),
                    IntSize(width, size.height.roundToInt()),
                    filterQuality = FilterQuality.Medium,
                )
            }
            part(sound.at, old, 0, cut)
            part(0, sound.at, cut, size.width.roundToInt() - cut)
            if (listening && hz != null) {
                for (edge in listOf(hz - MARK_HZ, hz + MARK_HZ)) {
                    val y = (view.last - edge).toFloat() / (view.last - view.first) * size.height
                    drawLine(colors.onSurfaceVariant, Offset(0f, y), Offset(size.width, y), 1.dp.toPx())
                }
            }
        })
        if (listening) {
            Limit("${view.last} Hz", colors.onSurfaceVariant, Modifier.align(Alignment.TopStart))
            Limit("${view.first} Hz", colors.onSurfaceVariant, Modifier.align(Alignment.BottomStart))
            if (next != ALL) TextButton({ zoomed = !zoomed }, Modifier.align(Alignment.TopEnd)) {
                Text(if (zoomed) "Show all" else "Zoom in")
            }
        }
    }
}

@Composable
private fun Limit(text: String, color: Color, modifier: Modifier) =
    Text(text, modifier.padding(10.dp, 6.dp), color = color, style = MaterialTheme.typography.labelSmall)

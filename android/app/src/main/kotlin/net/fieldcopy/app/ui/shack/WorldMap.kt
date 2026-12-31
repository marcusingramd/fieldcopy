package net.fieldcopy.app.ui.shack

import android.graphics.Bitmap
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlin.math.min
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import net.fieldcopy.app.R
import net.fieldcopy.app.shack.HORIZON
import net.fieldcopy.app.shack.MAP_TALL
import net.fieldcopy.app.shack.MAP_TOP
import net.fieldcopy.app.shack.Place
import net.fieldcopy.app.shack.Point
import net.fieldcopy.app.shack.Reach
import net.fieldcopy.app.shack.STRENGTHS
import net.fieldcopy.app.shack.Spot
import net.fieldcopy.app.shack.View
import net.fieldcopy.app.shack.World
import net.fieldcopy.app.shack.cos
import net.fieldcopy.app.shack.levelOf
import net.fieldcopy.app.shack.overhead
import net.fieldcopy.app.shack.shortestPath
import net.fieldcopy.app.shack.sin
import net.fieldcopy.app.shack.viewOf
import net.fieldcopy.app.shack.wrap
import net.fieldcopy.app.shack.zoomBy

internal val SUN = Color(0xFFFFC53D)

/** The night and the reach are drawn once for the whole map, with this many dots for each degree. */
private const val DOTS = 4
private const val WIDE = 360 * DOTS
private const val TALL = MAP_TALL.toInt() * DOTS

private inline fun picture(color: (lat: Double, x: Int) -> Int): ImageBitmap {
    val dots = IntArray(WIDE * TALL)
    for (y in 0 until TALL) {
        val lat = 90 - MAP_TOP - (y + 0.5) / DOTS
        for (x in 0 until WIDE) dots[y * WIDE + x] = color(lat, x)
    }
    return Bitmap.createBitmap(dots, WIDE, TALL, Bitmap.Config.ARGB_8888).asImageBitmap()
}

private fun lonOf(x: Int) = (x + 0.5) / DOTS - 180

/** Darker as the sun is lower, to the end of twilight, with the gray line in color. */
private fun nightAt(sun: Point, line: Color): ImageBitmap {
    val across = DoubleArray(WIDE) { cos(lonOf(it) - sun.lon) * cos(sun.lat) }
    val (start, civil, end) = listOf(HORIZON, -6.0, -18.0).map(::sin)
    val gray = line.copy(alpha = 120 / 255f).toArgb()
    var row = Double.NaN
    var up = 0.0
    var out = 0.0
    return picture { lat, x ->
        if (lat != row) {
            row = lat
            up = sin(lat) * sin(sun.lat)
            out = cos(lat)
        }
        val low = up + out * across[x]
        when {
            low > start -> 0
            low > civil -> gray
            else -> (80 + 50 * min(1.0, (civil - low) / (civil - end))).toInt() shl 24
        }
    }
}

/** How often a band gets through from the pin, in steps of one color. */
private fun reachOf(reach: Reach, color: Color): ImageBitmap {
    val steps = STRENGTHS.map { color.copy(alpha = it).toArgb() }
    return picture { lat, x ->
        val level = levelOf(reach.at(lat, lonOf(x)))
        if (level < 0) 0 else steps[level]
    }
}

/** How close a finger must be to a spot. */
private val NEAR = 24.dp

/** Drawn with more detail from here on. */
private const val FINE = 1.8

/** The world with day and night. Drags once it is zoomed in, and zooms with two fingers. */
@Composable
internal fun WorldMap(
    time: Long,
    station: Point?,
    target: Point?,
    /** Where the reach is from. */
    pin: Point?,
    reach: Reach?,
    spots: List<Spot>,
    /** Whether a spot's station is in the log. */
    worked: (Spot) -> Boolean,
    place: Place,
    onPlace: (Place) -> Unit,
    onSpot: (Spot) -> Unit,
    onPoint: (Point) -> Unit,
    onPin: (Point) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MaterialTheme.colorScheme
    val context = LocalContext.current
    val sun = remember(time) { overhead(time) }
    val night by produceState<ImageBitmap?>(null, sun, colors.tertiary) {
        value = withContext(Dispatchers.Default) { nightAt(sun, colors.tertiary) }
    }
    val area by produceState<ImageBitmap?>(null, reach, colors.primary) {
        value = reach?.let { withContext(Dispatchers.Default) { reachOf(it, colors.primary) } }
    }
    /** While it moves, it is drawn with less detail. */
    var still by remember { mutableStateOf(true) }
    LaunchedEffect(place) {
        delay(150)
        still = true
    }
    val detailed = place.zoom >= FINE
    val rough by produceState(World.rough) { value = World.load(context, false) }
    val fine by produceState(World.fine, detailed) { if (detailed) value = World.load(context, true) }
    val outlines = if (detailed && still) fine ?: rough else rough

    val placed = remember(spots) { spots.filter { it.at != null }.groupBy { it.at!! } }
    val rings = placed.mapValues { (_, all) -> all.all(worked) }
    var moving by remember { mutableStateOf<Point?>(null) }
    val shownPin = moving ?: pin
    val path = remember(pin, target) { if (pin != null && target != null) shortestPath(pin, target) else emptyList() }
    val marker = painterResource(R.drawable.ic_location_on_fill)

    val zoomed by rememberUpdatedState(place)
    val nowPin by rememberUpdatedState(pin)
    val nowPlaced by rememberUpdatedState(placed)
    val move by rememberUpdatedState(onPlace)
    val spotted by rememberUpdatedState(onSpot)
    val pointed by rememberUpdatedState(onPoint)
    val pinned by rememberUpdatedState(onPin)

    Canvas(
        modifier.clipToBounds().semantics {
            contentDescription = "World map with day and night and ${placed.values.sumOf { it.size }} stations"
        }.pointerInput(Unit) {
            /** Pixels in a degree. */
            fun scale(view: View) = size.width / view.width
            fun view() = viewOf(zoomed, size.width.toDouble() / size.height)
            fun on(p: Point) = view().let { v -> Offset(((p.lon + 180 - v.left) * scale(v)).toFloat(), ((90 - p.lat - v.top) * scale(v)).toFloat()) }
            fun under(at: Offset) = view().let { v ->
                Point((90 - v.top - at.y / scale(v)).coerceIn(-80.0, 85.0), wrap(v.left + at.x / scale(v) - 180))
            }
            awaitEachGesture {
                val down = awaitFirstDown()
                val tip = nowPin?.let(::on)
                val held = tip != null && Rect(tip.x - 24.dp.toPx(), tip.y - 44.dp.toPx(), tip.x + 24.dp.toPx(), tip.y + 4.dp.toPx())
                    .contains(down.position)
                if (held) down.consume()
                var dragged = Offset.Zero
                var moved = false
                while (true) {
                    val event = awaitPointerEvent()
                    // The page scrolls instead.
                    if (event.changes.any { it.isConsumed }) {
                        moving = null
                        return@awaitEachGesture
                    }
                    val pan = event.calculatePan()
                    dragged += pan
                    val several = event.changes.count { it.pressed } > 1
                    if (!moved && (several || dragged.getDistance() > viewConfiguration.touchSlop)) moved = true
                    if (held) {
                        if (moved) {
                            val to = under(tip!! + dragged)
                            moving = Point(to.lat.coerceIn(-79.0, 84.0), to.lon)
                        }
                        event.changes.forEach { it.consume() }
                    } else if (moved && (several || zoomed.zoom > 1)) {
                        val now = view()
                        val middle = event.calculateCentroid()
                        val next = if (several && middle != Offset.Unspecified) {
                            zoomBy(now, event.calculateZoom().toDouble(), now.left + middle.x / scale(now), now.top + middle.y / scale(now))
                        } else now.place
                        val by = 360 / next.zoom / size.width
                        still = false
                        move(next.copy(x = next.x - pan.x * by, y = next.y - pan.y * by))
                        event.changes.forEach { if (it.positionChanged()) it.consume() }
                    }
                    if (event.changes.none { it.pressed }) break
                }
                if (held) {
                    moving?.let(pinned)
                    moving = null
                } else if (!moved) {
                    val at = down.position
                    val near = nowPlaced.entries.minByOrNull { (on(it.key) - at).getDistance() }
                    if (near != null && (on(near.key) - at).getDistance() <= NEAR.toPx()) spotted(near.value.first())
                    else pointed(under(at))
                }
            }
        },
    ) {
        val view = viewOf(place, (size.width / size.height).toDouble())
        val scale = (size.width / view.width).toFloat()
        val shown = Rect(view.left.toFloat(), view.top.toFloat(), (view.left + view.width).toFloat(), (view.top + view.height).toFloat())
        withTransform({
            scale(scale, scale, Offset.Zero)
            translate(-shown.left, -shown.top)
        }) {
            // Cut off where the map ends, as a full screen can be taller.
            clipRect(0f, MAP_TOP.toFloat(), 360f, (MAP_TOP + MAP_TALL).toFloat()) {
                drawRect(colors.surfaceContainerHighest, Offset(0f, MAP_TOP.toFloat()), Size(360f, MAP_TALL.toFloat()))
                outlines?.land?.forEach { (shape, box) -> if (box.overlaps(shown)) drawPath(shape, colors.outlineVariant) }
                for (image in listOf(night, area)) if (image != null) {
                    withTransform({
                        translate(0f, MAP_TOP.toFloat())
                        scale(1f / DOTS, 1f / DOTS, Offset.Zero)
                    }) { drawImage(image) }
                }
                // Over the colors, which would hide them.
                val border = Stroke(0.75.dp.toPx() / scale)
                val ink = colors.onSurface.copy(alpha = 0.3f)
                outlines?.run { land + borders }?.forEach { (shape, box) ->
                    if (box.overlaps(shown)) drawPath(shape, ink, style = border)
                }
            }
        }

        fun on(p: Point) = Offset(((p.lon + 180 - view.left) * scale).toFloat(), ((90 - p.lat - view.top) * scale).toFloat())
        drawCircle(SUN, 8.dp.toPx(), on(sun))
        drawCircle(Color(0xFF7A4F00), 8.dp.toPx(), on(sun), style = Stroke(1.5.dp.toPx()))
        for (part in path) {
            val line = Path()
            part.forEachIndexed { i, p -> on(p).let { if (i == 0) line.moveTo(it.x, it.y) else line.lineTo(it.x, it.y) } }
            drawPath(line, colors.onSurface, style = Stroke(2.dp.toPx(), join = StrokeJoin.Round))
        }
        for ((at, ring) in rings) {
            // A ring if every station there was worked.
            drawCircle(if (ring) colors.primary else colors.surface, 5.5.dp.toPx(), on(at))
            drawCircle(if (ring) colors.surface else colors.primary, (if (ring) 3 else 4).dp.toPx(), on(at))
        }
        if (target != null) drawCircle(colors.onSurface, 8.dp.toPx(), on(target), style = Stroke(3.dp.toPx()))
        if (station != null) {
            val at = on(station)
            for ((half, color) in listOf(6.dp.toPx() to colors.surface, 4.5.dp.toPx() to colors.onSurface)) {
                drawRoundRect(color, at - Offset(half, half), Size(2 * half, 2 * half), CornerRadius(2.dp.toPx()))
            }
        }
        if (shownPin != null) {
            val side = 32.dp.toPx()
            val at = on(shownPin)
            // The tip is a little above the edge of the picture.
            translate(at.x - side / 2, at.y - side * 0.92f) {
                with(marker) { draw(Size(side, side), colorFilter = ColorFilter.tint(colors.error)) }
            }
        }
    }
}

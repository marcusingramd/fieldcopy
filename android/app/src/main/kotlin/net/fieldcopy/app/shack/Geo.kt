package net.fieldcopy.app.shack

import java.time.Instant
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.sqrt

// The same as src/shack/geo.ts, sun.ts and view.ts.

/** Degrees north and east. */
data class Point(val lat: Double, val lon: Double)

private const val RADIANS = PI / 180
private const val EARTH_KM = 6371.0
const val AROUND_KM = 2 * PI * EARTH_KM

internal fun sin(degrees: Double) = kotlin.math.sin(degrees * RADIANS)
internal fun cos(degrees: Double) = kotlin.math.cos(degrees * RADIANS)
internal fun asin(x: Double) = kotlin.math.asin(x.coerceIn(-1.0, 1.0)) / RADIANS
private fun acos(x: Double) = kotlin.math.acos(x.coerceIn(-1.0, 1.0)) / RADIANS
private fun atan2(y: Double, x: Double) = kotlin.math.atan2(y, x) / RADIANS
fun wrap(lon: Double) = (lon + 180).mod(360.0) - 180

private fun angle(a: Point, b: Point) =
    2 * asin(hypot(sin((b.lat - a.lat) / 2), sqrt(cos(a.lat) * cos(b.lat)) * sin((b.lon - a.lon) / 2)))

fun distanceKm(a: Point, b: Point) = angle(a, b) * RADIANS * EARTH_KM

/** Degrees clockwise from north. */
fun bearing(a: Point, b: Point): Double {
    val turn = b.lon - a.lon
    val degrees = atan2(sin(turn) * cos(b.lat), cos(a.lat) * sin(b.lat) - sin(a.lat) * cos(b.lat) * cos(turn))
    return degrees.mod(360.0)
}

/** Points along the shortest way, in parts that do not cross the edge of the map. */
fun shortestPath(a: Point, b: Point, steps: Int = 90): List<List<Point>> {
    val whole = angle(a, b)
    if (whole < 0.01 || whole > 179.9) return emptyList()
    val parts = mutableListOf(mutableListOf<Point>())
    for (i in 0..steps) {
        val p = sin(whole * (1 - i.toDouble() / steps)) / sin(whole)
        val q = sin(whole * i / steps) / sin(whole)
        val x = p * cos(a.lat) * cos(a.lon) + q * cos(b.lat) * cos(b.lon)
        val y = p * cos(a.lat) * sin(a.lon) + q * cos(b.lat) * sin(b.lon)
        val point = Point(atan2(p * sin(a.lat) + q * sin(b.lat), hypot(x, y)), atan2(y, x))
        val last = parts.last().lastOrNull()
        if (last != null && abs(last.lon - point.lon) > 180) {
            // Drawn up to the edge on both sides.
            val side = if (last.lon > 0) 180.0 else -180.0
            val lat = last.lat + (point.lat - last.lat) * (side - last.lon) / (point.lon + 2 * side - last.lon)
            parts.last() += Point(lat, side)
            parts += mutableListOf(Point(lat, -side))
        }
        parts.last() += point
    }
    return parts
}

private val LOCATOR = Regex("[A-R]{2}[0-9]{2}(?:[A-X]{2})?", RegexOption.IGNORE_CASE)
fun isLocator(text: String) = LOCATOR.matches(text)

/** The Maidenhead locator of a point, in six characters. */
fun toLocator(at: Point): String {
    val x = (wrap(at.lon) + 180).coerceAtMost(359.999)
    val y = (at.lat + 90).coerceIn(0.0, 179.999)
    fun letter(n: Double, first: Char) = first + floor(n).toInt()
    return buildString {
        append(letter(x / 20, 'A'), letter(y / 10, 'A'))
        append((x % 20 / 2).toInt()).append((y % 10).toInt())
        append(letter(x % 2 * 12, 'a'), letter(y % 1 * 24, 'a'))
    }
}

private fun StringBuilder.append(a: Char, b: Char) = append(a).append(b)

/** The middle of a locator's square. */
fun fromLocator(text: String): Point {
    val n = text.uppercase().map { if (it.isDigit()) it - '0' else it - 'A' }
    val fine = n.size == 6
    return Point(
        n[1] * 10 + n[3] + (if (fine) (n[5] + 0.5) / 24 else 0.5) - 90,
        n[0] * 20 + n[2] * 2 + (if (fine) (n[4] + 0.5) / 12 else 1.0) - 180,
    )
}

/** Degrees, with minutes and seconds if they are given. */
private fun degrees(text: String, most: Int): Double? {
    val parts = text.replace(Regex("[°'′\"″]"), " ").trim().split(Regex("\\s+"))
    val fits = parts.withIndex().all { (i, x) -> Regex(if (i > 0) "\\d+(\\.\\d+)?" else "[+-]?\\d+(\\.\\d+)?").matches(x) }
    if (parts.size > 3 || !fits) return null
    val numbers = parts.map(String::toDouble) + listOf(0.0, 0.0)
    if (numbers[1] >= 60 || numbers[2] >= 60) return null
    val size = abs(numbers[0]) + numbers[1] / 60 + numbers[2] / 3600
    return if (size > most) null else if (parts[0].startsWith('-')) -size else size
}

private val LETTERED = Regex("([^NSEW]+)([NS])[\\s,;]*([^NSEW]+)([EW])")
private val PLAIN = Regex("([^,;]+)[,;]([^,;]+)")
private val SPACED = Regex("(\\S+)\\s+(\\S+)")

/** Reads latitude and longitude, such as 51.5, -0.12 or 51°30'N 0°7'W. */
fun readPoint(text: String): Point? {
    val clean = text.trim().uppercase()
    val lettered = LETTERED.matchEntire(clean)?.groupValues
    val plain = (PLAIN.matchEntire(clean) ?: SPACED.matchEntire(clean))?.groupValues
    val (north, east) = if (lettered != null) lettered[1] to lettered[3] else if (plain != null) plain[1] to plain[2] else return null
    val lat = degrees(north, 90) ?: return null
    val lon = degrees(east, 180) ?: return null
    return Point(if (lettered?.get(2) == "S") -lat else lat, if (lettered?.get(4) == "W") -lon else lon)
}

private const val DAY = 24 * 60 * 60 * 1000.0
private val EPOCH = Instant.parse("2000-01-01T12:00:00Z").toEpochMilli()

/** Where the sun is overhead, to within a few hundredths of a degree. */
fun overhead(time: Long): Point {
    val days = (time - EPOCH) / DAY
    val mean = 357.529 + 0.98560028 * days
    val long = 280.459 + 0.98564736 * days + 1.915 * sin(mean) + 0.02 * sin(2 * mean)
    val tilt = 23.439 - 0.00000036 * days
    val ascension = atan2(cos(tilt) * sin(long), cos(long))
    val sidereal = 15 * (18.697374558 + 24.06570982441908 * days)
    return Point(asin(sin(tilt) * sin(long)), wrap(ascension - sidereal))
}

/** Degrees of the sun above the horizon. */
fun height(at: Point, sun: Point) = asin(sin(at.lat) * sin(sun.lat) + cos(at.lat) * cos(sun.lat) * cos(at.lon - sun.lon))

/** The upper edge of the sun touches the horizon here, as the air bends its light. */
const val HORIZON = -0.833

/** The next sunrise, or sunset, or null when there is none within a day. */
fun nextSun(at: Point, now: Long, rising: Boolean): Long? {
    val side = if (rising) -1 else 1
    // Towards the time at which the sun is where it rises or sets, which moves a little by then.
    var time: Double? = null
    repeat(6) {
        val sun = overhead(time?.toLong() ?: now)
        val x = (sin(HORIZON) - sin(at.lat) * sin(sun.lat)) / (cos(at.lat) * cos(sun.lat))
        if (abs(x) > 1) return null
        val turn = wrap(sun.lon - (at.lon - side * acos(x)))
        time = time?.let { it + turn / 360 * DAY } ?: (now + turn.mod(360.0) / 360 * DAY)
    }
    return time!!.let { if (it < now) it + DAY else it }.toLong()
}

/** The part of the map that is shown, in degrees from its top left corner. */
data class View(val left: Double, val top: Double, val width: Double, val height: Double) {
    /** The middle of what is shown, which can differ from the place that was asked for near the sides. */
    val place get() = Place(360 / width, left + width / 2, top + height / 2)
}

/** Without the ends of the Arctic and Antarctic. */
const val MAP_TOP = 5.0
const val MAP_TALL = 165.0
const val MOST_ZOOM = 16.0

/** The middle of the view, and how many times larger it is than the whole width. */
data class Place(val zoom: Double, val x: Double, val y: Double)

val START = Place(1.0, 180.0, 87.5)

/** The view for a map of this shape, kept on the map. `shape` is its width over its height. */
fun viewOf(place: Place, shape: Double): View {
    val width = 360 / place.zoom
    val height = width / shape
    return View(
        (place.x - width / 2).coerceIn(0.0, 360 - width),
        if (height >= MAP_TALL) MAP_TOP + (MAP_TALL - height) / 2
        else (place.y - height / 2).coerceIn(MAP_TOP, MAP_TOP + MAP_TALL - height),
        width,
        height,
    )
}

/** Larger or smaller, with one point staying where it is. */
fun zoomBy(view: View, by: Double, x: Double = view.place.x, y: Double = view.place.y): Place {
    val now = view.place
    val zoom = (now.zoom * by).coerceIn(1.0, MOST_ZOOM)
    val scale = now.zoom / zoom
    return Place(zoom, x + (now.x - x) * scale, y + (now.y - y) * scale)
}

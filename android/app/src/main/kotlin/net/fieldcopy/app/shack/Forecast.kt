package net.fieldcopy.app.shack

import android.content.Context
import java.util.zip.GZIPInputStream
import kotlin.math.ceil
import kotlin.math.floor
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** The bands that P.533 covers, from 2 to 30 MHz, by the frequency that is used for each. */
val MHZ = linkedMapOf(
    "80 m" to 3.55,
    "60 m" to 5.355,
    "40 m" to 7.03,
    "30 m" to 10.12,
    "20 m" to 14.05,
    "17 m" to 18.09,
    "15 m" to 21.05,
    "12 m" to 24.9,
    "10 m" to 28.05,
)

/** From this many percent of days, the next color, and how strong each one is. */
val LEVELS = listOf(10, 30, 50, 70, 90)
val STRENGTHS = listOf(0.2f, 0.36f, 0.52f, 0.7f, 0.9f)

/** The place in LEVELS, or -1 below the first. */
fun levelOf(percent: Float) = LEVELS.indexOfLast { percent >= it }

/** What the forecasts depend on. */
data class Conditions(
    /** From 1. */
    val month: Int,
    val sunspots: Int,
    /** In dB over 1 kW, with the antenna's gain. */
    val power: Double,
    /** The signal needed, in dB over the noise in 1 Hz. */
    val needed: Double,
)

/** The places that the map is worked out for, in degrees. */
private const val NORTH = 85
private const val SOUTH = -80
private const val STEP = 5

/** The percent of days on which a signal gets through to each place on the map, a step in degrees apart. */
class Reach(val step: Int, private val values: FloatArray) {
    private val w = across(step)
    private val h = down(step)

    private fun at(i: Int, j: Int) = values[j * w + i.mod(w)]

    /** The value anywhere, between the four places around it. */
    fun at(lat: Double, lon: Double): Float {
        val x = (lon + 180) / step
        val y = ((NORTH - lat) / step).coerceIn(0.0, h - 1.0)
        val i = floor(x).toInt()
        val j = floor(y).toInt().coerceAtMost(h - 2)
        val (fx, fy) = (x - i).toFloat() to (y - j).toFloat()
        return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy
    }

    companion object {
        fun across(step: Int) = ceil(360.0 / step).toInt()
        fun down(step: Int) = (NORTH - SOUTH) / step + 1
    }
}

object NativeForecast {
    init {
        System.loadLibrary("fieldcopy")
    }

    @JvmStatic
    external fun load(month: Int, data: ByteArray): Boolean

    /** [places] has latitudes and longitudes in turn. Returns null if no month is loaded. */
    @JvmStatic
    external fun chances(
        sunspots: Int, power: Double, needed: Double, lat: Double, lon: Double, places: FloatArray, hour: Int, mhz: Double,
    ): FloatArray?
}

/** The band forecast by the ITU's P.533, worked out on the phone. */
object Forecast {
    /** Held for one short part of the work at a time, so that a newer request doesn't wait for all of an older one. */
    private val lock = Mutex()
    private var loaded = 0

    private suspend fun chances(context: Context, c: Conditions, from: Point, places: FloatArray, hour: Int, mhz: Double) =
        lock.withLock {
            if (loaded != c.month) {
                val name = "month%02d.bin".format(java.util.Locale.ROOT, c.month)
                val data = context.assets.open(name).use { GZIPInputStream(it).readBytes() }
                loaded = if (NativeForecast.load(c.month, data)) c.month else 0
            }
            NativeForecast.chances(c.sunspots, c.power, c.needed, from.lat, from.lon, places, hour, mhz)
                ?: FloatArray(places.size / 2)
        }

    /** For each band, the percent of days for each hour. */
    suspend fun chart(context: Context, c: Conditions, from: Point, to: Point): Map<String, List<Float>> =
        withContext(Dispatchers.Default) {
            val place = floatArrayOf(to.lat.toFloat(), to.lon.toFloat())
            MHZ.mapValues { (_, mhz) ->
                List(24) { hour ->
                    ensureActive()
                    chances(context, c, from, place, hour, mhz)[0]
                }
            }
        }

    /** The whole map, a rough one first. */
    suspend fun reach(context: Context, c: Conditions, from: Point, band: String, hour: Int, onReady: (Reach) -> Unit) {
        for (step in listOf(STEP * 3, STEP)) {
            val reach = withContext(Dispatchers.Default) {
                val rows = List(Reach.down(step)) { row ->
                    ensureActive()
                    val places = FloatArray(2 * Reach.across(step)) { i ->
                        (if (i % 2 == 0) NORTH - row * step else i / 2 * step - 180).toFloat()
                    }
                    chances(context, c, from, places, hour, MHZ.getValue(band))
                }
                Reach(step, rows.fold(FloatArray(0), FloatArray::plus))
            }
            onReady(reach)
        }
    }
}

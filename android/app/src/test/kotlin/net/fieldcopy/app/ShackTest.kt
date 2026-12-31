package net.fieldcopy.app

import androidx.test.core.app.ApplicationProvider
import java.time.Instant
import kotlin.math.abs
import kotlinx.coroutines.runBlocking
import net.fieldcopy.app.data.ForecastMode
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.data.ShackSettings
import net.fieldcopy.app.data.Units
import net.fieldcopy.app.data.backup
import net.fieldcopy.app.data.readBackup
import net.fieldcopy.app.learn.Progress
import net.fieldcopy.app.log.Contact
import net.fieldcopy.app.log.Countries
import net.fieldcopy.app.log.workedBands
import net.fieldcopy.app.shack.Conditions
import net.fieldcopy.app.shack.Forecast
import net.fieldcopy.app.shack.Point
import net.fieldcopy.app.shack.START
import net.fieldcopy.app.shack.Source
import net.fieldcopy.app.shack.bearing
import net.fieldcopy.app.shack.distanceKm
import net.fieldcopy.app.shack.fromLocator
import net.fieldcopy.app.shack.levelOf
import net.fieldcopy.app.shack.modeOf
import net.fieldcopy.app.shack.nextSun
import net.fieldcopy.app.shack.overhead
import net.fieldcopy.app.shack.parseCluster
import net.fieldcopy.app.shack.parsePota
import net.fieldcopy.app.shack.parseSota
import net.fieldcopy.app.shack.parseSunspotForecast
import net.fieldcopy.app.shack.parseSunspots
import net.fieldcopy.app.shack.readPlace
import net.fieldcopy.app.shack.readPoint
import net.fieldcopy.app.shack.shortestPath
import net.fieldcopy.app.shack.toLocator
import net.fieldcopy.app.shack.viewOf
import net.fieldcopy.app.shack.zoomBy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** As tests/shack.test.ts and tests/forecast.test.ts. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ShackTest {
    private val context = ApplicationProvider.getApplicationContext<android.content.Context>()
    private val countries by lazy { Countries.load(context) }
    private val london = Point(51.5, -0.12)
    private val newYork = Point(40.71, -74.01)
    private fun time(text: String) = Instant.parse(text).toEpochMilli()

    @Test
    fun places() {
        assertEquals(5570.0, distanceKm(london, newYork), 50.0)
        assertEquals(288.0, bearing(london, newYork), 0.5)
        assertEquals("FN31pr", toLocator(Point(41.7148, -72.7272)))
        assertEquals("PM95sr", toLocator(fromLocator("PM95sr")))
        assertEquals(Point(0.5, 1.0), fromLocator("JJ00"))
        val parts = shortestPath(Point(35.0, 139.0), Point(37.0, -122.0))
        assertEquals(listOf(180.0, -180.0), listOf(parts[0].last().lon, parts[1][0].lon))
        assertEquals(1, shortestPath(london, newYork).size)
        assertEquals(51.5, readPoint("51°30'N 0°7'W")!!.lat, 1e-9)
        assertEquals(Point(-33.9, 151.2), readPoint("-33.9, 151.2"))
        assertNull(readPoint("91, 0"))
        assertNull(readPoint("Paris"))
    }

    @Test
    fun sun() {
        assertEquals(23.44, overhead(time("2026-06-21T12:00:00Z")).lat, 0.05)
        val start = time("2026-06-21T00:00:00Z")
        assertTrue(abs(nextSun(london, start, true)!! - time("2026-06-21T03:43:00Z")) < 120_000)
        assertTrue(abs(nextSun(london, start, false)!! - time("2026-06-21T20:21:00Z")) < 120_000)
        assertNull(nextSun(Point(78.0, 15.0), start, true))
    }

    @Test
    fun zooming() {
        val whole = viewOf(START, 360 / 165.0)
        assertEquals(1.0, zoomBy(whole, 0.5).zoom, 1e-9)
        val near = viewOf(zoomBy(whole, 4.0, 300.0, 60.0), 360 / 165.0)
        // The point stays where it was in the view.
        assertEquals(300 / 360.0, (300 - near.left) / near.width, 1e-9)
    }

    @Test
    fun finding() = runBlocking {
        fun name(call: String) = countries.of(call)
        assertEquals("Canary Islands", name("EA8/DL1ABC"))
        assertEquals("Hawaii", name("KH6XYZ"))
        assertNull(name("G4ABC/MM"))
        suspend fun read(text: String) = readPlace(context, countries, text)
        assertEquals("Paris" to "France", read("paris")!!.let { it.name to it.where })
        assertEquals("TX, United States", read("Paris, tex")?.where ?: read("Paris, tx")?.where)
        assertEquals("FM18", read("fm18")!!.name)
        assertTrue(read("k1abc")!!.rough)
        assertEquals("IO91wm", read("51.5, -0.12")!!.name)
        assertNull(read("zzzzzz"))
    }

    @Test
    fun spots() {
        val spots = parseCluster(
            "K8PG^7035.5^W1AW/5^ARRL 250 tnx^0550 2026-12-30^L^E^NA^40M^United States^291\n" +
                "K8PG^7035.4^W1AW/5^^0540 2026-12-30^L^E^NA^40M^United States^291\n" +
                "R6AS^7074.0^R8CGE^<TR> FT8 -14 dB^0548 2026-12-30^L^E^AS^40M^Russia (Asiatic)^15\n<html>\n",
            countries,
        )
        assertEquals(listOf("W1AW/5 CW United States", "R8CGE FT8 Asiatic Russia"), spots.map { "${it.call} ${it.mode} ${it.where}" })
        assertEquals(time("2026-12-30T05:50:00Z"), spots[0].time)
        assertEquals("", modeOf(14200.0, ""))

        fun pota(comments: String) = parsePota(
            """[{"spotId":1,"activator":"JL1VNI/1","frequency":"7002","mode":"CW","reference":"JP-1264","name":"Koganei",
                "spotTime":"2026-12-30T05:40:19","latitude":35.7,"longitude":139.5,"comments":$comments}]""",
        )
        assertEquals(emptyList<Any>(), pota("\"QRT TNX\""))
        assertEquals(7002.0, pota("null").single().khz, 0.0)

        fun sota(time: String, khz: String, type: String) =
            """{"activatorCallsign":"JM1OZP/1","summitCode":"JA/YN-092","summitName":"Madarayama","mode":"CW",
                "timeStamp":"2026-12-30T05:$time:00Z","frequency":$khz,"type":"$type"}"""
        val spot = sota("30", "7.0231", "NORMAL")
        assertEquals(7023.1, parseSota("[$spot]").single().khz, 0.0)
        assertEquals(emptyList<Any>(), parseSota("[${sota("50", "null", "QRT")},$spot]"))

        assertEquals(80, parseSunspots("#---\n2026 12 02  114     80      310      2    -999      *  13  1\n"))
        assertNull(parseSunspots(""))
        assertEquals(mapOf("2026-12" to 81.2), parseSunspotForecast("""[{"time-tag": "2026-12", "predicted_ssn": 81.2}]"""))
    }

    /** Against the ITU's own program. */
    @Test
    fun forecast() = runBlocking {
        class Case(
            val month: Int, val sunspots: Int, val power: Double, val needed: Double,
            val lat: Double, val lon: Double, val toLat: Double, val toLon: Double,
            val hour: Int, val band: String, val percent: Double,
        )
        val cases = listOf(
            Case(1, 60, -10.0, 24.0, -61.2623, -49.7414, -49.6375, 110.6084, 1, "20 m", 21.3),
            Case(2, 140, -10.0, 38.0, 17.3818, 91.3635, 4.0668, -90.5972, 1, "20 m", 38.33),
            Case(3, 60, 2.0, 24.0, -12.301, -29.3452, -32.8114, 122.8937, 1, "15 m", 63.83),
            Case(3, 140, -10.0, 24.0, -56.5777, -18.3205, -39.0756, 161.7848, 7, "20 m", 20.53),
            Case(4, 5, -20.0, 24.0, -19.4382, -44.6177, -46.0325, -163.3273, 7, "40 m", 17.12),
            Case(4, 140, -20.0, 24.0, 13.8961, -132.3086, 62.3917, -9.2888, 7, "40 m", 26.11),
        )
        for (c in cases) {
            val conditions = Conditions(c.month, c.sunspots, c.power, c.needed)
            val chart = Forecast.chart(context, conditions, Point(c.lat, c.lon), Point(c.toLat, c.toLon))
            // The band's frequency here differs a little from the one in the case.
            assertEquals(c.percent, chart.getValue(c.band)[c.hour].toDouble(), 2.0)
        }
        assertEquals(listOf(-1, 0, 3, 4), listOf(5f, 10f, 89f, 100f).map(::levelOf))
    }

    @Test
    fun keeping() {
        val shack = ShackSettings("FM18", Units.Miles, Source.Sota, "40 m", false, false, "15 m", ForecastMode.Ft8, 5, 7)
        val text = backup(Settings(shack = shack), Progress(), emptyList(), emptyList())
        assertEquals(shack, readBackup(text)!!.settings(Settings()).shack)
        val contacts = listOf(Contact("1", 0, "EA8/DL1ABC", band = "40 m"), Contact("2", 0, "DL1ABC/P", band = "20 m"))
        assertEquals(mapOf("DL1ABC" to setOf("40 m", "20 m")), workedBands(contacts))
    }
}

package net.fieldcopy.app.shack

import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset
import kotlin.math.roundToLong
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.serializer
import net.fieldcopy.app.data.httpGet
import net.fieldcopy.app.log.Countries

// The same as src/shack/feeds.ts.

@Serializable
data class Spot(
    val id: String,
    /** In milliseconds since 1970. */
    val time: Long,
    val call: String,
    val khz: Double,
    val mode: String,
    /** The country, park or summit. */
    val where: String,
    /** The number of a park or summit. */
    val reference: String? = null,
    val lat: Double? = null,
    val lon: Double? = null,
) {
    val at get() = if (lat != null && lon != null) Point(lat, lon) else null
}

@Serializable
data class SpaceWeather(
    val flux: Int? = null,
    val sunspots: Int? = null,
    val k: Double? = null,
    val a: Int? = null,
    val xray: String? = null,
    val wind: Int? = null,
    /** From 0 to 5. */
    val blackout: Int? = null,
    val storm: Int? = null,
) {
    /** Whether bands may be worse than in the forecast. */
    val disturbed get() = (k ?: 0.0) >= 5 || (blackout ?: 0) > 0 || (storm ?: 0) > 0
}

@Serializable
enum class Source(val label: String) {
    @SerialName("dx") Dx("DX"),
    @SerialName("pota") Pota("POTA"),
    @SerialName("sota") Sota("SOTA"),
}

private class Band(val name: String, val from: Int, val morseEnds: Int, val to: Int)

/** In kHz. */
private val SPOTTED = listOf(
    Band("160 m", 1800, 1840, 2000),
    Band("80 m", 3500, 3570, 4000),
    Band("60 m", 5250, 5357, 5450),
    Band("40 m", 7000, 7040, 7300),
    Band("30 m", 10100, 10130, 10150),
    Band("20 m", 14000, 14070, 14350),
    Band("17 m", 18068, 18095, 18168),
    Band("15 m", 21000, 21070, 21450),
    Band("12 m", 24890, 24915, 24990),
    Band("10 m", 28000, 28070, 29700),
    Band("6 m", 50000, 50100, 54000),
    Band("2 m", 144000, 144110, 148000),
)
val SPOTTED_BANDS = SPOTTED.map { it.name }

private val OTHER_MODES =
    Regex("\\b(FT8|FT4|JS8|RTTY|PSK\\d*|SSTV|SSB|USB|LSB|FM|MSK\\d*|Q65|VARA\\w*|DIGI|FST4\\w*)\\b", RegexOption.IGNORE_CASE)
private val MORSE = Regex("\\bCW\\b", RegexOption.IGNORE_CASE)

/** Cluster spots do not say the mode, so it is told from the comment or the frequency. */
fun modeOf(khz: Double, comment: String): String {
    val said = OTHER_MODES.find(comment)?.value?.uppercase()
    if (said != null) return if (said == "USB" || said == "LSB") "SSB" else said
    if (MORSE.containsMatchIn(comment)) return "CW"
    return if (SPOTTED.any { khz >= it.from && khz < it.morseEnds }) "CW" else ""
}

private fun utc(text: String) = runCatching { Instant.parse(if (text.endsWith('Z')) text else "${text}Z").toEpochMilli() }.getOrNull()

/** One for each station, the latest. */
private fun latest(spots: List<Spot>) =
    spots.filter { it.call.isNotEmpty() && it.khz > 0 }.sortedByDescending { it.time }.distinctBy { it.id }

private val WHEN = Regex("(\\d\\d)(\\d\\d) (\\d{4}-\\d\\d-\\d\\d)")

/** Lines such as K8PG^7035.5^W1AW/5^tnx^0550 2026-12-30^L^E^NA^40M^United States^291, with who heard it first. */
fun parseCluster(text: String, countries: Countries): List<Spot> = latest(
    text.lines().mapNotNull { line ->
        val parts = line.trim().split('^')
        if (parts.size < 11) return@mapNotNull null
        val (hour, minute, day) = WHEN.matchEntire(parts[4])?.destructured ?: return@mapNotNull null
        val time = runCatching { LocalDate.parse(day).atTime(LocalTime.of(hour.toInt(), minute.toInt())) }.getOrNull()
        val khz = parts[1].toDoubleOrNull()
        if (time == null || khz == null) return@mapNotNull null
        val call = parts[2]
        val place = countries.byId(parts[10].toIntOrNull() ?: -1) ?: countries.place(call)
        val band = SPOTTED.firstOrNull { khz >= it.from && khz <= it.to }?.name
        Spot(
            "$call $band", time.toInstant(ZoneOffset.UTC).toEpochMilli(), call, khz, modeOf(khz, parts[3]),
            place?.name ?: parts[9], null, place?.at?.lat, place?.at?.lon,
        )
    },
)

private val lenient = Json { ignoreUnknownKeys = true }
private val ENDED = Regex("\\bQRT\\b", RegexOption.IGNORE_CASE)

@Serializable
private data class PotaSpot(
    val activator: String,
    val frequency: String,
    val mode: String = "",
    val reference: String,
    val spotTime: String,
    val comments: String? = null,
    val name: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
)

fun parsePota(text: String): List<Spot> = latest(
    lenient.decodeFromString<List<PotaSpot>>(text).filter { !ENDED.containsMatchIn(it.comments.orEmpty()) }.mapNotNull {
        Spot(
            it.activator, utc(it.spotTime) ?: return@mapNotNull null, it.activator, it.frequency.toDoubleOrNull() ?: 0.0,
            it.mode.uppercase(), it.name ?: it.reference, it.reference, it.latitude, it.longitude,
        )
    },
)

@Serializable
private data class SotaSpot(
    val timeStamp: String,
    val activatorCallsign: String,
    val frequency: Double? = null,
    val mode: String? = null,
    val summitCode: String,
    val summitName: String? = null,
    val comments: String? = null,
    val type: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
)

fun parseSota(text: String): List<Spot> {
    val ended = mutableSetOf<String>()
    val all = lenient.decodeFromString<List<SotaSpot>>(text).mapNotNull { s -> utc(s.timeStamp)?.let { it to s } }
    return latest(
        all.sortedByDescending { it.first }.mapNotNull { (time, s) ->
            val call = s.activatorCallsign.uppercase()
            // The latest comes first, so what follows an end is over.
            if (s.type == "QRT" || ENDED.containsMatchIn(s.comments.orEmpty())) ended += call
            if (call in ended || s.frequency == null) return@mapNotNull null
            Spot(
                call, time, call, (s.frequency * 10000).roundToLong() / 10.0, s.mode.orEmpty().uppercase(),
                s.summitName ?: s.summitCode, s.summitCode, s.latitude, s.longitude,
            )
        },
    )
}

private val DAILY = Regex("^\\d{4} \\d\\d \\d\\d +-?\\d+ +(-?\\d+)")

/** The last line of NOAA's daily figures: date, flux, sunspots. */
fun parseSunspots(text: String) =
    DAILY.find(text.trim().lines().last())?.groupValues?.get(1)?.toIntOrNull()?.takeIf { it >= 0 }

@Serializable
private data class Predicted(@SerialName("time-tag") val month: String, @SerialName("predicted_ssn") val sunspots: Double)

/** NOAA's forecast of the sunspot number, smoothed over a year, for each month such as 2026-12. */
fun parseSunspotForecast(text: String) =
    lenient.decodeFromString<List<Predicted>>(text).take(24).associate { it.month to it.sunspots }

private const val NOAA = "https://services.swpc.noaa.gov/"

private operator fun JsonElement?.get(key: String): JsonElement? = this?.jsonObject?.get(key)
private val JsonElement?.text: String? get() = (this as? JsonPrimitive)?.contentOrNull
private val JsonElement?.number: Double? get() = text?.toDoubleOrNull()?.takeIf(Double::isFinite)

private suspend fun spaceWeather(): SpaceWeather = coroutineScope {
    fun <T> part(path: String, read: (String) -> T?): Deferred<T?> = async {
        try {
            read(httpGet(NOAA + path))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }
    fun <T> json(path: String, read: (JsonElement) -> T?): Deferred<T?> = part(path) { read(lenient.parseToJsonElement(it)) }
    fun JsonElement.newest() = (this as JsonArray)[0]
    val flux = json("products/summary/10cm-flux.json") { it.newest()["flux"].number?.toInt() }
    val sunspots = part("text/daily-solar-indices.txt", ::parseSunspots)
    val k = json("products/noaa-planetary-k-index.json") { (it as JsonArray).lastOrNull() }
    val xray = json("json/goes/primary/xray-flares-latest.json") { it.newest()["current_class"].text }
    val wind = json("products/summary/solar-wind-speed.json") { it.newest()["proton_speed"].number?.toInt() }
    val scales = json("products/noaa-scales.json") { it["0"] }
    val now = scales.await()
    SpaceWeather(
        flux.await(), sunspots.await(), k.await()["Kp"].number, k.await()["a_running"].number?.toInt(), xray.await(),
        wind.await(), now["R"]["Scale"].number?.toInt(), now["G"]["Scale"].number?.toInt(),
    ).also { check(it != SpaceWeather()) { "No connection" } }
}

data class Latest<T>(
    val data: T? = null,
    /** When it was fetched. */
    val at: Long? = null,
    val failed: Boolean = false,
)

@Serializable
private data class Kept<T>(val data: T, val at: Long)

private const val MINUTE = 60_000L

/** Fetches something every so often, and keeps the last of it for when there is no connection. */
class Feed<T>(private val name: String, private val every: Long, type: KSerializer<T>, private val load: suspend () -> T) {
    private val type = Kept.serializer(type)
    private val latest = MutableStateFlow(Latest<T>())
    val state: StateFlow<Latest<T>> = latest.asStateFlow()

    /** Runs while the page is seen. */
    suspend fun follow(folder: File) {
        val file = File(folder, "$name.json")
        if (latest.value.data == null) withContext(Dispatchers.IO) {
            runCatching { lenient.decodeFromString(type, file.readText()) }
                .onSuccess { latest.value = Latest(it.data, it.at) }
        }
        while (true) {
            val at = latest.value.at
            // A clock that was set back must not stop it.
            if (at != null) delay((at + every - System.currentTimeMillis()).coerceIn(0, every))
            try {
                val data = load()
                val now = System.currentTimeMillis()
                latest.value = Latest(data, now)
                withContext(Dispatchers.IO) {
                    runCatching {
                        folder.mkdirs()
                        file.writeText(lenient.encodeToString(type, Kept(data, now)))
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                latest.update { it.copy(failed = true) }
                delay(MINUTE)
            }
        }
    }
}

class Feeds(private val countries: suspend () -> Countries) {
    private fun spots(name: String, url: String, parse: suspend (String) -> List<Spot>) =
        Feed(name, MINUTE, serializer<List<Spot>>()) { httpGet(url).let { withContext(Dispatchers.Default) { parse(it) } } }

    private val clusters = mutableMapOf<String, Feed<List<Spot>>>()
    private val pota = spots("pota", "https://api.pota.app/spot/activator", ::parsePota)
    private val sota = spots("sota", "https://api-db2.sota.org.uk/api/spots/50/all/all", ::parseSota)

    /** The latest 200, of all bands or of one. */
    private fun cluster(band: String) = clusters.getOrPut(band) {
        val only = if (band in SPOTTED_BANDS) "&band=${band.replace(" m", "M")}" else ""
        spots("dx-$band".trimEnd('-').replace(' ', '-'), "https://www.hamqth.com/dxc_csv.php?limit=200$only") {
            parseCluster(it, countries())
        }
    }

    fun spotsOf(source: Source, band: String) = when (source) {
        Source.Dx -> cluster(band)
        Source.Pota -> pota
        Source.Sota -> sota
    }

    val sunspots = Feed("sunspots", 24 * 60 * MINUTE, serializer<Map<String, Double>>()) {
        parseSunspotForecast(httpGet("${NOAA}json/solar-cycle/predicted-solar-cycle.json"))
    }
    val weather = Feed("weather", 10 * MINUTE, serializer<SpaceWeather>(), ::spaceWeather)
}

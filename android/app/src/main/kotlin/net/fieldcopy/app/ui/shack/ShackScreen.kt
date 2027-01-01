package net.fieldcopy.app.ui.shack

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import java.io.File
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import net.fieldcopy.app.R
import net.fieldcopy.app.data.ForecastMode
import net.fieldcopy.app.data.Settings
import net.fieldcopy.app.data.ShackSettings
import net.fieldcopy.app.data.Units
import net.fieldcopy.app.log.Contact
import net.fieldcopy.app.log.Countries
import net.fieldcopy.app.log.bandFor
import net.fieldcopy.app.log.baseCall
import net.fieldcopy.app.log.clockOf
import net.fieldcopy.app.log.dayOf
import net.fieldcopy.app.log.workedBands
import net.fieldcopy.app.shack.AROUND_KM
import net.fieldcopy.app.shack.Conditions
import net.fieldcopy.app.shack.Feed
import net.fieldcopy.app.shack.Feeds
import net.fieldcopy.app.shack.Forecast
import net.fieldcopy.app.shack.Found
import net.fieldcopy.app.shack.HORIZON
import net.fieldcopy.app.shack.Latest
import net.fieldcopy.app.shack.MAP_TALL
import net.fieldcopy.app.shack.MHZ
import net.fieldcopy.app.shack.MOST_ZOOM
import net.fieldcopy.app.shack.Point
import net.fieldcopy.app.shack.Reach
import net.fieldcopy.app.shack.SPOTTED_BANDS
import net.fieldcopy.app.shack.START
import net.fieldcopy.app.shack.Source
import net.fieldcopy.app.shack.SpaceWeather
import net.fieldcopy.app.shack.Spot
import net.fieldcopy.app.shack.bearing
import net.fieldcopy.app.shack.distanceKm
import net.fieldcopy.app.shack.find
import net.fieldcopy.app.shack.height
import net.fieldcopy.app.shack.nextSun
import net.fieldcopy.app.shack.overhead
import net.fieldcopy.app.shack.tidy
import net.fieldcopy.app.shack.toLocator
import net.fieldcopy.app.shack.viewOf
import net.fieldcopy.app.shack.zoomBy
import net.fieldcopy.app.ui.Hint
import net.fieldcopy.app.ui.Notice
import net.fieldcopy.app.ui.Page
import net.fieldcopy.app.ui.PageButton
import net.fieldcopy.app.ui.Choice
import net.fieldcopy.app.ui.Select
import net.fieldcopy.app.ui.SwitchRow
import net.fieldcopy.app.ui.Symbol
import net.fieldcopy.app.ui.Title
import net.fieldcopy.app.ui.ValueSlider
import net.fieldcopy.app.ui.theme.mono

interface ShackActions {
    fun change(patch: (Settings) -> Settings)
    /** Finds where the phone is, or null. */
    fun locate(done: (Point?) -> Unit)
    fun log(spot: Spot)
}

/** What comes from the internet. */
class ShackData(val spots: Latest<List<Spot>>, val weather: Latest<SpaceWeather>, val sunspots: Map<String, Double>?)

@Composable
private fun <T> follow(feed: Feed<T>, folder: File): Latest<T> {
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(feed) { owner.repeatOnLifecycle(Lifecycle.State.STARTED) { feed.follow(folder) } }
    val latest by feed.state.collectAsStateWithLifecycle()
    return latest
}

@Composable
fun rememberShackData(settings: ShackSettings, feeds: Feeds, folder: File) = ShackData(
    follow(feeds.spotsOf(settings.source, settings.band), folder),
    follow(feeds.weather, folder),
    follow(feeds.sunspots, folder).data,
)

private const val SECOND = 1000L
private const val MINUTE = 60 * SECOND

/** The time, on the turn of each second or minute. */
@Composable
private fun rememberNow(every: Long): Long {
    val now by produceState(System.currentTimeMillis()) {
        while (true) {
            delay(every - System.currentTimeMillis() % every)
            value = System.currentTimeMillis()
        }
    }
    return now
}

private fun ago(time: Long, now: Long): String {
    val minutes = max(0, (now - time) / MINUTE)
    return if (minutes < 60) "$minutes min" else if (minutes < 48 * 60) "${minutes / 60} h" else "${minutes / 60 / 24} days"
}

private val WATTS = listOf(5, 10, 25, 50, 100, 200, 400, 1000)
private val ANTENNAS = listOf(0 to "Vertical or low wire", 2 to "Dipole", 7 to "Beam")

/** P.533 is based on the older sunspot number, which is about 0.7 of the one in use since 2015. */
private const val OLDER = 0.7

/** About the middle of the solar cycle, for when NOAA's forecast can't be had. */
private const val TYPICAL = 80.0

private data class Target(val found: Found, val spot: String? = null)

private enum class Part(val label: String) { Spots("Spots"), Forecast("Forecast"), Weather("Space weather") }

private enum class Asked { Station, Place }

/** What is on the air and where, as src/pages/Shack.tsx. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShackScreen(settings: ShackSettings, data: ShackData, countries: Countries, contacts: List<Contact>, actions: ShackActions) {
    val context = LocalContext.current
    val now = rememberNow(MINUTE)
    val change = { patch: (ShackSettings) -> ShackSettings -> actions.change { it.copy(shack = patch(it.shack)) } }
    val station = remember(settings.station, countries) { countries.find(settings.station) }
    var target by remember { mutableStateOf<Target?>(null) }
    /** Where the pin was moved, or null while it is at the station. */
    var moved by remember { mutableStateOf<Point?>(null) }
    val pin = moved ?: station?.at
    /** The hour that the forecast is for, or null for the current one. */
    var chosenHour by remember { mutableStateOf<Int?>(null) }
    var part by rememberSaveable { mutableStateOf(Part.Spots) }
    var asked by remember { mutableStateOf<Asked?>(null) }
    var full by rememberSaveable { mutableStateOf(false) }

    val worked = remember(contacts) { workedBands(contacts) }
    val spots = remember(data.spots.data, settings.morse, settings.band) {
        data.spots.data.orEmpty().filter {
            (!settings.morse || it.mode == "CW") && (settings.band.isEmpty() || bandFor(it.khz) == settings.band)
        }
    }

    val utc = Instant.ofEpochMilli(now).atOffset(ZoneOffset.UTC)
    val hour = chosenHour ?: utc.hour
    val band = settings.reachBand.takeIf { it in MHZ } ?: "20 m"
    val sunspots = (data.sunspots?.get(dayOf(now).take(7)) ?: TYPICAL) * OLDER
    val conditions = Conditions(
        utc.monthValue, max(1, sunspots.roundToInt()), 10 * log10(settings.watts / 1000.0) + settings.gain, settings.mode.needed,
    )
    val to = target?.found?.at
    val chart by produceState<Map<String, List<Float>>?>(null, conditions, pin, to) {
        if (pin != null && to != null) value = Forecast.chart(context, conditions, pin, to)
    }
    val reach by produceState<Reach?>(null, conditions, pin, if (settings.reach) band to hour else null) {
        if (pin != null && settings.reach) Forecast.reach(context, conditions, pin, band, hour) { value = it } else value = null
    }

    val length = { km: Double ->
        val miles = settings.units == Units.Miles
        "${NumberFormat.getInstance().format((if (miles) km / 1.609344 else km).roundToInt())} ${if (miles) "mi" else "km"}"
    }
    /** How far away the target is, and in which direction. */
    val way = if (pin != null && target != null) {
        val rough = target!!.found.rough || (moved == null && station?.rough == true)
        "${if (rough) "About " else ""}${length(distanceKm(pin, to!!))} at ${degreesText(bearing(pin, to))}"
    } else null
    val choose = { spot: Spot ->
        spot.at?.let { at ->
            val where = if (spot.reference != null) "${spot.where} (${spot.reference})" else spot.where
            target = Target(Found(spot.call, at, where, rough = spot.reference == null), spot.id)
        }
        Unit
    }

    val map = @Composable { large: Boolean ->
        MapPanel(
            if (chosenHour == null) now else utc.withHour(hour).withMinute(0).toInstant().toEpochMilli(),
            station?.at, to, pin, reach, spots, { baseCall(it.call) in worked }, band, large, { full = it },
            choose, { target = Target(Found(toLocator(it), it)) }, { moved = it },
        ) { if (way != null) Text("${target!!.found.name}: $way", style = MaterialTheme.typography.titleSmall) }
    }
    val about: LazyListScope.() -> Unit = {
        item(key = "clocks") { Clocks(station?.at, now) }
        item(key = "map") { map(false) }
        if (station == null) item(key = "station") {
            FilledTonalButton({ asked = Asked.Station }, Modifier.padding(16.dp, 0.dp, 16.dp, 8.dp)) { Text("Enter your station") }
        }
        target?.let { chosen ->
            item(key = "target") { TargetCard(chosen.found, pin, way, now, length) { target = null } }
        }
    }
    val forecast: LazyListScope.() -> Unit = {
        item(key = "forecast") {
            Column(Modifier.padding(16.dp), Arrangement.spacedBy(16.dp)) {
                ForecastPart(
                    settings, band, hour, utc.hour, chart.takeIf { to != null }, target?.found?.name,
                    if (moved != null) toLocator(moved!!) else settings.station, now, data.weather.data?.disturbed == true, change,
                ) { chosenHour = it }
                if (moved != null || (pin != null && target != null)) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (target != null) OutlinedButton({ moved = to }) { Text("Move pin to ${target!!.found.name}") }
                    if (moved != null && station != null) OutlinedButton({ moved = null }) { Text("Move pin to your station") }
                }
            }
        }
    }
    val spotList: LazyListScope.() -> Unit = {
        item(key = "filters") { Filters(settings, data.spots, now, change) }
        if (spots.isEmpty()) item(key = "none") {
            val text = if (data.spots.data != null) "No spots right now." else if (data.spots.failed) "" else "Loading…"
            Hint(text, Modifier.padding(16.dp))
        }
        items(spots, { "spot ${it.id}" }) { spot ->
            val bands = worked[baseCall(spot.call)]
            val chosen = target?.spot == spot.id
            SpotRow(spot, now, chosen, bands?.contains(bandFor(spot.khz)), way.takeIf { chosen }, { choose(spot) }) { actions.log(spot) }
        }
    }
    val weather: LazyListScope.() -> Unit = {
        item(key = "weather") { Weather(data.weather, now) }
        item(key = "sources") { Sources() }
    }

    Column(Modifier.fillMaxSize()) {
        TopAppBar(
            title = { Title("Shack") },
            actions = {
                TextButton({ asked = Asked.Station }) {
                    if (settings.station.isEmpty()) Text("Your station") else Text(settings.station, fontFamily = mono)
                }
                IconButton({ asked = Asked.Place }) { Symbol(R.drawable.ic_search, "Find a place") }
                PageButton(Page.Settings)
            },
        )
        BoxWithConstraints {
            if (maxWidth >= 840.dp) Row {
                LazyColumn(Modifier.weight(7f), contentPadding = PaddingValues(bottom = 16.dp)) {
                    about()
                    forecast()
                }
                Column(Modifier.weight(5f)) {
                    // The forecast is beside them.
                    Parts(if (part == Part.Weather) part else Part.Spots, listOf(Part.Spots, Part.Weather)) { part = it }
                    LazyColumn(contentPadding = PaddingValues(bottom = 80.dp)) { if (part == Part.Weather) weather() else spotList() }
                }
            } else LazyColumn(contentPadding = PaddingValues(bottom = 80.dp)) {
                about()
                stickyHeader(key = "parts") { Parts(part, Part.entries) { part = it } }
                when (part) {
                    Part.Spots -> spotList()
                    Part.Forecast -> forecast()
                    Part.Weather -> weather()
                }
            }
        }
    }
    if (full) Dialog({ full = false }, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Surface(Modifier.fillMaxSize()) { Box(Modifier.safeDrawingPadding()) { map(true) } }
    }
    if (asked != null) ModalBottomSheet({ asked = null }, sheetState = rememberModalBottomSheetState(true)) {
        Column(Modifier.padding(24.dp, 0.dp, 24.dp, 24.dp), Arrangement.spacedBy(16.dp)) {
            if (asked == Asked.Station) StationForm(settings, countries, actions, change) { asked = null }
            else {
                Text("Find a place", style = MaterialTheme.typography.headlineSmall)
                PlaceField(countries, buttons = { submit -> Button(submit) { Text("Find") } }) { _, found ->
                    target = Target(found)
                    asked = null
                }
            }
        }
    }
}

private fun degreesText(degrees: Double) = "${"${degrees.roundToInt() % 360}".padStart(3, '0')}°"

@Composable
private fun Parts(value: Part, parts: List<Part>, onChange: (Part) -> Unit) = PrimaryTabRow(parts.indexOf(value)) {
    for (part in parts) Tab(
        part == value,
        { onChange(part) },
        text = { Text(part.label) },
        unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

/** A figure over its name. */
@Composable
private fun Figure(value: String, name: String, style: TextStyle, modifier: Modifier = Modifier) = Column(modifier) {
    Text(value, style = style, maxLines = 1)
    Text(name, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
}

@Composable
private fun Clocks(station: Point?, minute: Long) = Row(
    Modifier.fillMaxWidth().padding(16.dp, 4.dp, 16.dp, 12.dp),
    Arrangement.SpaceBetween,
    Alignment.Bottom,
) {
    val now = Instant.ofEpochMilli(rememberNow(SECOND))
    val small = TextStyle(fontFamily = mono, fontSize = 18.sp, lineHeight = 28.sp)
    val day = DateTimeFormatter.ofPattern("EEE d MMM", Locale.getDefault())
    Figure(
        DateTimeFormatter.ofPattern("HH:mm:ss").format(now.atOffset(ZoneOffset.UTC)),
        "UTC, ${day.format(now.atOffset(ZoneOffset.UTC))}",
        TextStyle(fontFamily = mono, fontSize = 28.sp, lineHeight = 32.sp),
    )
    val zone = ZoneId.systemDefault()
    Figure(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).format(now.atZone(zone)), "Local", small)
    if (station != null) for ((name, rising) in listOf("Sunrise" to true, "Sunset" to false)) {
        val time = remember(station, minute) { nextSun(station, minute, rising) }
        Figure(time?.let(::clockOf) ?: "–", name, small)
    }
}

/** The map with what is under it. */
@Composable
internal fun MapPanel(
    time: Long,
    station: Point?,
    target: Point?,
    pin: Point?,
    reach: Reach?,
    spots: List<Spot>,
    worked: (Spot) -> Boolean,
    band: String,
    full: Boolean,
    onFull: (Boolean) -> Unit,
    onSpot: (Spot) -> Unit,
    onPoint: (Point) -> Unit,
    onPin: (Point) -> Unit,
    chosen: @Composable () -> Unit,
) = Column {
    var shape by remember { mutableStateOf(360 / MAP_TALL) }
    var place by remember { mutableStateOf(START) }
    BoxWithConstraints(if (full) Modifier.weight(1f) else Modifier.padding(horizontal = 16.dp).clip(MaterialTheme.shapes.large)) {
        val own = if (full) (maxWidth / maxHeight).toDouble() else 360 / MAP_TALL
        LaunchedEffect(own) {
            shape = own
            // Fills a tall screen instead of being a thin strip on it.
            val cover = (360 / MAP_TALL / own).coerceIn(1.0, 6.0)
            if (cover > 1) place = START.copy(zoom = cover, x = if (pin != null) pin.lon + 180 else START.x)
        }
        WorldMap(
            time, station, target, pin, reach, spots, worked, place, { place = it }, onSpot, onPoint, onPin,
            if (full) Modifier.fillMaxSize() else Modifier.fillMaxWidth().aspectRatio((360 / MAP_TALL).toFloat()),
        )
    }
    val zoom = { by: Double -> place = zoomBy(viewOf(place, shape), by) }
    Row(Modifier.padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) { if (reach != null) ForecastLegend(band) }
        IconButton({ zoom(1 / 1.6) }, enabled = place.zoom > 1) { Symbol(R.drawable.ic_remove, "Zoom out") }
        IconButton({ zoom(1.6) }, enabled = place.zoom < MOST_ZOOM) { Symbol(R.drawable.ic_add, "Zoom in") }
        IconButton({ onFull(!full) }) {
            if (full) Symbol(R.drawable.ic_fullscreen_exit, "Exit full screen") else Symbol(R.drawable.ic_fullscreen, "Full screen")
        }
    }
    if (full) Column(Modifier.padding(16.dp, 0.dp, 16.dp, 12.dp), Arrangement.spacedBy(8.dp)) {
        chosen()
        Marks(spots.any(worked), station != null)
    }
}

/** What the marks on the map mean. */
@Composable
private fun Marks(worked: Boolean, station: Boolean) = FlowRow(
    horizontalArrangement = Arrangement.spacedBy(16.dp),
    verticalArrangement = Arrangement.spacedBy(4.dp),
) {
    val colors = MaterialTheme.colorScheme
    @Composable
    fun mark(name: String, modifier: Modifier) = Row(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(12.dp).then(modifier))
        Text(name, color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
    }
    fun filled(color: Color, shape: Shape) = Modifier.background(color, shape)
    mark("Spots", filled(colors.primary, CircleShape))
    if (worked) mark("Worked", Modifier.border(3.dp, colors.primary, CircleShape))
    if (station) mark("Your station", filled(colors.onSurface, RoundedCornerShape(2.dp)))
    mark("Sun overhead", filled(SUN, CircleShape))
    mark("Gray line", filled(colors.tertiary.copy(alpha = 0.6f), RoundedCornerShape(2.dp)))
}

@Composable
private fun TargetCard(target: Found, pin: Point?, way: String?, now: Long, length: (Double) -> String, onClose: () -> Unit) = Surface(
    Modifier.fillMaxWidth().padding(16.dp, 0.dp, 16.dp, 8.dp),
    MaterialTheme.shapes.large,
    MaterialTheme.colorScheme.secondaryContainer,
) {
    Row(Modifier.padding(16.dp, 12.dp, 4.dp, 12.dp)) {
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Text(target.name, fontFamily = if (target.city) null else mono, style = MaterialTheme.typography.titleMedium)
            val small = MaterialTheme.typography.bodyMedium
            if (target.where != null) Text(target.where, style = small)
            if (way != null && pin != null) {
                Text(way, style = MaterialTheme.typography.titleSmall)
                Text("Long path: ${length(AROUND_KM - distanceKm(pin, target.at))} at ${degreesText(bearing(pin, target.at) + 180)}", style = small)
            }
            val sun = height(target.at, overhead(now))
            val light = if (sun > HORIZON) "day" else if (sun > -6) "gray line" else "night"
            Text("${toLocator(target.at).take(if (target.rough) 4 else 6)}, $light", style = small)
        }
        IconButton(onClose) { Symbol(R.drawable.ic_close, "Close") }
    }
}

/** When something was fetched, or that it can't be. */
@Composable
private fun Updated(latest: Latest<*>, now: Long, modifier: Modifier = Modifier) {
    val at = latest.at
    val text = when {
        latest.failed && at != null -> "No connection, last updated ${ago(at, now)} ago"
        latest.failed -> "No connection"
        at != null -> "${clockOf(at)} UTC"
        else -> return
    }
    Text(text, modifier, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Filters(settings: ShackSettings, spots: Latest<List<Spot>>, now: Long, change: ((ShackSettings) -> ShackSettings) -> Unit) =
    Column(Modifier.padding(16.dp, 12.dp, 16.dp, 8.dp), Arrangement.spacedBy(4.dp)) {
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            Source.entries.forEachIndexed { i, source ->
                SegmentedButton(
                    source == settings.source,
                    { change { it.copy(source = source) } },
                    SegmentedButtonDefaults.itemShape(i, Source.entries.size),
                ) { Text(source.label) }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box {
                var open by remember { mutableStateOf(false) }
                FilterChip(
                    settings.band.isNotEmpty(),
                    { open = true },
                    { Text(settings.band.ifEmpty { "All bands" }) },
                    trailingIcon = { Symbol(R.drawable.ic_arrow_drop_down) },
                )
                DropdownMenu(open, { open = false }) {
                    for (band in listOf("") + SPOTTED_BANDS) DropdownMenuItem({ Text(band.ifEmpty { "All bands" }) }, {
                        open = false
                        change { it.copy(band = band) }
                    })
                }
            }
            FilterChip(
                settings.morse,
                { change { it.copy(morse = !it.morse) } },
                { Text("Morse only") },
                leadingIcon = if (settings.morse) ({ Symbol(R.drawable.ic_check, null, Modifier.size(18.dp)) }) else null,
            )
            Spacer(Modifier.weight(1f))
            if (!spots.failed) Updated(spots, now)
        }
        if (spots.failed) Updated(spots, now)
    }

/** [worked] is null if the station isn't in the log, and otherwise whether it was on this band. */
@Composable
private fun SpotRow(spot: Spot, now: Long, chosen: Boolean, worked: Boolean?, way: String?, onChoose: () -> Unit, onLog: () -> Unit) =
    Column(Modifier.background(if (chosen) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent)) {
        Column(
            Modifier.clickable(onClick = onChoose).semantics { selected = chosen }.fillMaxWidth().padding(16.dp, 8.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(spot.call, fontFamily = mono, style = MaterialTheme.typography.bodyLarge)
                if (worked != null) Symbol(
                    if (worked) R.drawable.ic_check_circle else R.drawable.ic_check,
                    if (worked) "Worked on this band" else "Worked on another band",
                    Modifier.padding(start = 6.dp).size(18.dp),
                )
                Spacer(Modifier.weight(1f))
                Text(String.format(Locale.ROOT, "%.1f", spot.khz), fontFamily = mono, style = MaterialTheme.typography.bodyLarge)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                val small = MaterialTheme.typography.bodySmall
                val where = if (spot.reference != null) "${spot.reference}, ${spot.where}" else spot.where
                Text(where, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis, style = small)
                Text(listOf(spot.mode, ago(spot.time, now)).filter(String::isNotEmpty).joinToString(", "), style = small)
            }
            if (way != null) Text(way, Modifier.padding(top = 4.dp), style = MaterialTheme.typography.titleSmall)
        }
        if (chosen) Button(
            onLog,
            Modifier.padding(16.dp, 0.dp, 16.dp, 8.dp),
            colors = ButtonDefaults.buttonColors(MaterialTheme.colorScheme.surface, MaterialTheme.colorScheme.primary),
        ) {
            Symbol(R.drawable.ic_add, null, Modifier.padding(end = 8.dp).size(18.dp))
            Text("Log contact")
        }
        HorizontalDivider()
    }

@Composable
private fun ForecastPart(
    settings: ShackSettings,
    band: String,
    hour: Int,
    thisHour: Int,
    chart: Map<String, List<Float>>?,
    target: String?,
    from: String,
    now: Long,
    disturbed: Boolean,
    change: ((ShackSettings) -> ShackSettings) -> Unit,
    onHour: (Int?) -> Unit,
) {
    val month = DateTimeFormatter.ofPattern("LLLL").format(Instant.ofEpochMilli(now).atOffset(ZoneOffset.UTC))
    if (from.isEmpty()) Hint("Enter your station, or choose a place on the map.")
    else Text(if (target == null) "$month, from $from" else "$month, from $from to $target", style = MaterialTheme.typography.titleMedium)
    if (disturbed) Notice("The sun is disturbing radio at the moment, so bands may be worse than in the forecast.", false)
    if (from.isNotEmpty()) {
        if (chart != null) {
            ForecastChart(chart, band, hour, thisHour) { chosen, h ->
                change { it.copy(reachBand = chosen) }
                onHour(h.takeIf { it != thisHour })
            }
            ForecastLegend(null)
        } else if (target == null) Hint("Choose a station or a place on the map to see every band by hour.")
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.weight(1f)) { ValueSlider("Hour", hourText(hour), hour, 0..23, 1) { h -> onHour(h.takeIf { it != thisHour }) } }
        TextButton({ onHour(null) }, enabled = hour != thisHour) { Text("Now") }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Select("Band", MHZ.keys.toList(), band, Modifier.weight(1f)) { chosen -> change { it.copy(reachBand = chosen) } }
        Select("Mode", ForecastMode.entries.map { it.label }, settings.mode.label, Modifier.weight(1f)) { label ->
            change { it.copy(mode = ForecastMode.entries.first { mode -> mode.label == label }) }
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Select("Power", WATTS.map { "$it W" }, "${settings.watts} W", Modifier.weight(1f)) { label ->
            change { it.copy(watts = label.removeSuffix(" W").toInt()) }
        }
        val antenna = ANTENNAS.firstOrNull { it.first == settings.gain }?.second ?: "${settings.gain} dBi"
        Select("Antenna", ANTENNAS.map { it.second }, antenna, Modifier.weight(1f)) { label ->
            change { it.copy(gain = ANTENNAS.first { (_, name) -> name == label }.first) }
        }
    }
    SwitchRow("Show reach on the map", null, settings.reach) { on -> change { it.copy(reach = on) } }
}

@Composable
private fun Weather(weather: Latest<SpaceWeather>, now: Long) = Column(Modifier.padding(16.dp), Arrangement.spacedBy(16.dp)) {
    val data = weather.data
    fun show(value: Any?, unit: String = "") = if (value == null) "–" else "$value$unit"
    val figures = listOf(
        Triple("Solar flux", show(data?.flux), false),
        Triple("Sunspots", show(data?.sunspots), false),
        Triple("K index", show(data?.k?.let { (it * 10).roundToInt() / 10.0 }?.toString()?.removeSuffix(".0")), (data?.k ?: 0.0) >= 5),
        Triple("A index", show(data?.a), false),
        Triple("X-rays", show(data?.xray), data?.xray?.firstOrNull() in listOf('M', 'X')),
        Triple("Solar wind", show(data?.wind, " km/s"), false),
        Triple("Radio blackout", show(data?.blackout?.let { "R$it" }), (data?.blackout ?: 0) > 0),
        Triple("Magnetic storm", show(data?.storm?.let { "G$it" }), (data?.storm ?: 0) > 0),
    )
    for (pair in figures.chunked(2)) Row {
        for ((name, value, high) in pair) Row(Modifier.weight(1f)) {
            Figure(value, name, MaterialTheme.typography.titleLarge)
            if (high) Symbol(R.drawable.ic_warning, "High", Modifier.padding(start = 8.dp))
        }
    }
    Updated(weather, now)
}

/** Where all of it is from. */
@Composable
private fun Sources() {
    val link = TextLinkStyles(SpanStyle(MaterialTheme.colorScheme.primary, textDecoration = TextDecoration.Underline))
    val text = buildAnnotatedString {
        fun to(name: String, url: String) = withLink(LinkAnnotation.Url(url, link)) { append(name) }
        append("Spots come from ")
        to("HamQTH", "https://www.hamqth.com")
        append(", ")
        to("POTA", "https://pota.app")
        append(" and ")
        to("SOTA", "https://www.sota.org.uk")
        append(", and space weather from ")
        to("NOAA", "https://www.swpc.noaa.gov")
        append(". The band forecast uses the ITU's ")
        to("P.533", "https://www.itu.int/rec/R-REC-P.533/en")
        append(" method, for typical conditions in the month. These sites can see your IP address, but your station's location is not sent to them.")
    }
    Text(text, Modifier.padding(16.dp, 0.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
}

@Composable
private fun StationForm(
    settings: ShackSettings,
    countries: Countries,
    actions: ShackActions,
    change: ((ShackSettings) -> ShackSettings) -> Unit,
    onDone: () -> Unit,
) {
    var error by remember { mutableStateOf<String?>(null) }
    val save = { text: String ->
        change { it.copy(station = text) }
        onDone()
    }
    Text("Your station", style = MaterialTheme.typography.headlineSmall)
    PlaceField(countries, settings.station, error, { submit ->
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(submit) { Text("Save") }
            OutlinedButton({
                error = null
                actions.locate { found ->
                    if (found != null) save(toLocator(found)) else error = "Your location couldn't be found. Enter it instead."
                }
            }) {
                Symbol(R.drawable.ic_my_location, null, Modifier.padding(end = 8.dp).size(18.dp))
                Text("Use my location")
            }
        }
    }) { typed, found ->
        // A callsign or a rough locator stays as it was typed.
        save(if (countries.find(typed) != null && !found.city) tidy(typed) else toLocator(found.at))
    }
    Choice("Distances in", Units.entries.map { it to it.label }, settings.units) { units -> change { it.copy(units = units) } }
}

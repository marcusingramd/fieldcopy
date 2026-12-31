package net.fieldcopy.app.shack

import android.content.Context
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.vector.PathParser
import java.text.Normalizer
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import net.fieldcopy.app.log.Countries

/** A place that someone typed or chose. */
data class Found(
    val name: String,
    val at: Point,
    val where: String? = null,
    /** Whether it is only the middle of a country. */
    val rough: Boolean = false,
    val city: Boolean = false,
)

/** As it is usually written: letters in capitals, except the last two of a locator. */
fun tidy(text: String) = text.trim().uppercase().let {
    if (isLocator(it)) it.take(4) + it.drop(4).lowercase() else it
}

/** Reads a locator or a callsign. */
fun Countries.find(text: String): Found? {
    val clean = text.trim()
    if (isLocator(clean)) return Found(tidy(clean), fromLocator(clean))
    return place(clean)?.let { Found(tidy(clean), it.at, it.name, rough = true) }
}

/** What was typed, or the city that fits it best. */
suspend fun readPlace(context: Context, countries: Countries, text: String): Found? {
    readPoint(text)?.let { return Found(toLocator(it), it) }
    return countries.find(text) ?: Cities.find(context, text, 1).firstOrNull()
}

private suspend fun textOf(context: Context, asset: String) = withContext(Dispatchers.IO) {
    context.assets.open(asset).bufferedReader().use { it.readText() }
}

/** The larger towns of the world, as in src/shack/cities.ts. */
object Cities {
    /** What it is found by, and the country with the state in the US. */
    private class Row(val key: String, val about: List<String>, val found: Found)

    private var rows: List<Row>? = null
    private val lock = Mutex()

    private val MARKS = Regex("\\p{M}+")
    private val SIGNS = Regex("[-'’.]")
    private fun fold(text: String) =
        Normalizer.normalize(text, Normalizer.Form.NFD).replace(MARKS, "").lowercase().replace(SIGNS, " ").trim()

    /** The list is large, so it is read when it is first needed. */
    private suspend fun load(context: Context) = lock.withLock {
        rows ?: withContext(Dispatchers.Default) {
            val names = HashMap<String, Pair<String, List<String>>>()
            textOf(context, "city-table.ts").substringAfter('`').substringBefore('`').lineSequence().map { line ->
                val (name, code, lat, lon) = line.split('|')
                val (where, about) = names.getOrPut(code) {
                    val country = Locale.Builder().setRegion(code.take(2)).build().getDisplayCountry(Locale.ENGLISH)
                    val where = listOf(code.drop(3), country).filter(String::isNotEmpty).joinToString(", ")
                    where to fold(where).split(' ', ',').filter(String::isNotEmpty)
                }
                Row(fold(name), about, Found(name, Point(lat.toDouble(), lon.toDouble()), where, city = true))
            }.toList()
        }.also { rows = it }
    }

    /** The largest whose names start with a text. After a comma, it can say where, as in Paris, France. */
    suspend fun find(context: Context, text: String, most: Int = 4): List<Found> {
        val name = fold(text.substringBefore(','))
        if (name.length < 2) return emptyList()
        val rows = load(context)
        return withContext(Dispatchers.Default) {
            val words = fold(text.substringAfter(',', "").replace(',', ' ')).split(' ').filter(String::isNotEmpty)
            // Those with just this name come first.
            rows.filter { row -> row.key.startsWith(name) && words.all { w -> row.about.any { it.startsWith(w) } } }
                .sortedBy { it.key != name }.take(most).map(Row::found)
        }
    }
}

/** Shapes that are drawn apart, so that only what is in the view needs to be. In degrees from the top left corner. */
class Outlines(val land: List<Pair<Path, Rect>>, val borders: List<Pair<Path, Rect>>)

object World {
    var rough: Outlines? = null
        private set
    var fine: Outlines? = null
        private set

    private suspend fun read(context: Context, asset: String) = textOf(context, asset).let { text ->
        withContext(Dispatchers.Default) {
            val (land, borders) = Regex("'(M[^']*)'").findAll(text).map { found ->
                found.groupValues[1].split(Regex("(?=M)")).filter(String::isNotEmpty).map { data ->
                    val path = PathParser().parsePathString(data).toPath()
                    path to path.getBounds()
                }
            }.toList()
            Outlines(land, borders)
        }
    }

    suspend fun load(context: Context, detailed: Boolean): Outlines = if (detailed) {
        fine ?: read(context, "land-fine.ts").also { fine = it }
    } else {
        rough ?: read(context, "land.ts").also { rough = it }
    }
}

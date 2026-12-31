package net.fieldcopy.app.data

import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import net.fieldcopy.app.BuildConfig
import kotlinx.serialization.json.Json

@Serializable
data class Asset(val name: String, @SerialName("browser_download_url") val url: String)

@Serializable
data class Release(
    @SerialName("tag_name") val tag: String,
    @SerialName("html_url") val page: String,
    val draft: Boolean = false,
    val assets: List<Asset> = emptyList(),
)

data class Update(val version: String, val url: String)

sealed interface Checked {
    data object Not : Checked
    data object Now : Checked
    data object Failed : Checked
    data object Newest : Checked
    data class Found(val update: Update) : Checked
}

/** The text at an address. */
suspend fun httpGet(url: String): String = withContext(Dispatchers.IO) {
    val connection = URL(url).openConnection() as HttpURLConnection
    connection.connectTimeout = 15_000
    connection.readTimeout = 15_000
    // Android would send the phone's model.
    connection.setRequestProperty("User-Agent", "Fieldcopy")
    try {
        connection.inputStream.bufferedReader().use { it.readText() }
    } finally {
        connection.disconnect()
    }
}

/** Looks on GitHub for a new version. It is downloaded in the browser, and only if the user chooses to. */
object Updates {
    private const val RELEASES = "https://api.github.com/repos/marcusingramd/fieldcopy/releases?per_page=20"
    private const val DAY = 24 * 60 * 60 * 1000L

    /** Versions of the app are tagged so, as the site is in the same place. */
    private val TAG = Regex("app-v(\\d+)\\.(\\d+)\\.(\\d+)")
    private val lenient = Json { ignoreUnknownKeys = true }
    private val state = MutableStateFlow<Checked>(Checked.Not)
    val checked: StateFlow<Checked> = state.asStateFlow()

    private fun number(tag: String) = TAG.matchEntire(tag)?.destructured?.toList()?.fold(0L) { sum, x -> sum * 10_000 + x.toLong() }

    /** The newest release after a version that has a file for Android. */
    fun newest(releases: List<Release>, own: String): Update? {
        val current = number("app-v$own") ?: 0
        return releases.filter { !it.draft }.mapNotNull { release ->
            val version = number(release.tag)?.takeIf { it > current } ?: return@mapNotNull null
            val file = release.assets.find { it.name.endsWith(".apk") } ?: return@mapNotNull null
            version to Update(release.tag.removePrefix("app-v"), file.url)
        }.maxByOrNull { it.first }?.second
    }

    suspend fun check() {
        if (state.value == Checked.Now) return
        state.value = Checked.Now
        state.value = withContext(Dispatchers.IO) {
            runCatching { httpGet(RELEASES) }.mapCatching { newest(lenient.decodeFromString(it), BuildConfig.VERSION_NAME) }.fold(
                { found -> if (found == null) Checked.Newest else Checked.Found(found) },
                { Checked.Failed },
            )
        }
        if (state.value != Checked.Failed) Store.change { it.copy(checkedAt = System.currentTimeMillis()) }
    }

    /** Looks once a day, when the app opens. */
    suspend fun checkDaily() {
        if (System.currentTimeMillis() - Store.settings.value.checkedAt < DAY) return
        check()
        // It wasn't asked for, so there is nothing to say.
        if (state.value == Checked.Failed) state.value = Checked.Not
    }
}

package net.fieldcopy.app.data

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import java.util.Locale
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import net.fieldcopy.app.decoder.json
import net.fieldcopy.app.learn.KeyingSettings
import net.fieldcopy.app.shack.Source
import net.fieldcopy.app.sound.SoundSettings
import net.fieldcopy.app.ui.theme.Seed

@Serializable
enum class Mode(val id: String, val label: String, val text: String) {
    @SerialName("fast")
    Fast("fast", "Fast", "Shows each letter as soon as it ends."),

    @SerialName("conversation")
    Conversation(
        "conversation",
        "Conversation",
        "Works out which station is sending and shows the contact as a chat, with times in UTC, callsigns, names and " +
            "reports.",
    ),

    @SerialName("accurate")
    Accurate(
        "accurate",
        "Accurate",
        "Listens for longer before it decides, so letters take about 7 seconds to become final. " +
            "Fast reads weak signals better.",
    ),
}

@Serializable
enum class Noise(val label: String) {
    @SerialName("off") Off("Off"),
    @SerialName("light") Light("Light"),
    @SerialName("strong") Strong("Strong"),
}

/** As Settings in src-tauri/decoder/src/engine.rs. */
@Serializable
data class DecoderSettings(
    val sensitivity: Int = 5,
    val noise: Noise = Noise.Off,
    /** The pitch to stay on, or null to follow the strongest signal. */
    val hz: Int? = null,
    val within: Int = 300,
)

@Serializable
enum class Theme(val label: String) { System("System"), Light("Light"), Dark("Dark") }

/** What a new contact starts with. */
@Serializable
data class LogSettings(val call: String = "", val frequency: String = "", val mode: String = "CW")

/** What a forecast is for, with the signal that it needs in dB over the noise in 1 Hz. */
@Serializable
enum class ForecastMode(val label: String, val needed: Double) {
    @SerialName("morse") Morse("Morse", 24.0),
    @SerialName("voice") Voice("Voice", 38.0),
    @SerialName("ft8") Ft8("FT8", 13.0),
}

@Serializable
enum class Units(val label: String) {
    @SerialName("km") Km("Kilometers"),
    @SerialName("miles") Miles("Miles"),
}

private fun usualUnits() = if (Locale.getDefault().country in setOf("US", "GB", "MM")) Units.Miles else Units.Km

/** Saved in backups as on the site. */
@Serializable
data class ShackSettings(
    /** A locator or callsign, or empty until it is entered. */
    val station: String = "",
    val units: Units = usualUnits(),
    val source: Source = Source.Dx,
    /** Such as 40 m, or empty for all of them. */
    val band: String = "",
    /** Leaves out spots in other modes. */
    val morse: Boolean = true,
    /** Whether the map shows how far a band reaches, and which. */
    val reach: Boolean = true,
    val reachBand: String = "20 m",
    val mode: ForecastMode = ForecastMode.Morse,
    val watts: Int = 100,
    /** The antenna's gain in dBi. */
    val gain: Int = 2,
)

@Serializable
data class Settings(
    val mode: Mode = Mode.Fast,
    val decoder: DecoderSettings = DecoderSettings(),
    /** Whether to write out abbreviations in conversations. */
    val plain: Boolean = true,
    val log: LogSettings = LogSettings(),
    val shack: ShackSettings = ShackSettings(),
    /** How Morse is played in Practice. */
    val sound: SoundSettings = SoundSettings(),
    val keying: KeyingSettings = KeyingSettings(),
    val input: String = "",
    /** Whether to keep decoded text, or null until that was asked. */
    val history: Boolean? = null,
    /** Whether Gemini Nano may correct and summarize the text. */
    val nano: Boolean = false,
    val theme: Theme = Theme.System,
    val seed: Seed = Seed.SPRUCE,
    /** When this last looked for a new version. */
    val checkedAt: Long = 0,
)

/** The settings, kept on this phone. */
object Store {
    private const val KEY = "settings"
    private lateinit var kept: SharedPreferences
    private val state = MutableStateFlow(Settings())
    val settings: StateFlow<Settings> = state.asStateFlow()

    fun open(context: Context) {
        kept = context.getSharedPreferences("fieldcopy", Context.MODE_PRIVATE)
        val text = kept.getString(KEY, null) ?: return
        state.value = runCatching { json.decodeFromString<Settings>(text) }.getOrDefault(Settings())
    }

    fun change(patch: (Settings) -> Settings) {
        state.update(patch)
        kept.edit { putString(KEY, json.encodeToString(state.value)) }
    }
}

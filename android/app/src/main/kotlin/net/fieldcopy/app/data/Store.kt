package net.fieldcopy.app.data

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import net.fieldcopy.app.decoder.json
import net.fieldcopy.app.learn.KeyingSettings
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

@Serializable
data class Settings(
    val mode: Mode = Mode.Fast,
    val decoder: DecoderSettings = DecoderSettings(),
    /** Whether to write out abbreviations in conversations. */
    val plain: Boolean = true,
    val log: LogSettings = LogSettings(),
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

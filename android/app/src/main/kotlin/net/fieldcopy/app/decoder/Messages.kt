package net.fieldcopy.app.decoder

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray

/** Decoded text, with a digit from 0 to 9 for how sure each character is. */
@Serializable
data class Copy(val text: String = "", val sure: String = "") {
    /** Puts another after it, with a single space where both have one. */
    operator fun plus(other: Copy): Copy {
        val text = StringBuilder(text)
        val sure = StringBuilder(sure)
        other.text.forEachIndexed { i, char ->
            if (char != ' ' || !text.endsWith(' ')) {
                text.append(char)
                sure.append(other.sure[i])
            }
        }
        return Copy(text.toString(), sure.toString())
    }

    /** The end of the text, starting with a whole word. */
    fun latest(most: Int): Copy {
        if (text.length <= most) return this
        val space = text.indexOf(' ', text.length - most)
        val from = if (space < 0) text.length - most else space + 1
        return Copy(text.substring(from), sure.substring(from))
    }
}

@Serializable
data class Stats(
    val hz: Double? = null,
    val wpm: Double? = null,
    val above: Double = 0.0,
    val needed: Double = 0.0,
    val level: Double = 0.0,
    val took: Double = 0.0,
    val rate: Double = 0.0,
    val settle: Double = 0.0,
)

@Serializable
data class Details(val took: Double = 0.0, val slow: Boolean = false)

/** What the decoder found, as Message in src-tauri/decoder/src/engine.rs. */
@Serializable
sealed interface Message {
    @Serializable
    @SerialName("result")
    data class Result(val copy: Copy, val pending: Copy, val hz: Double? = null, val wpm: Double? = null, val ago: Double = 0.0) :
        Message

    @Serializable
    /** For the conversation. Only native code reads them. */
    @SerialName("letters")
    data class Letters(val letters: JsonArray) : Message

    @Serializable
    @SerialName("stats")
    data class Measured(val stats: Stats) : Message
}

val json = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
}

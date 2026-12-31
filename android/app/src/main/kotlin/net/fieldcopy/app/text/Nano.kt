package net.fieldcopy.app.text

import com.google.mlkit.genai.common.DownloadStatus
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.common.GenAiException
import com.google.mlkit.genai.prompt.Generation
import com.google.mlkit.genai.prompt.GenerativeModel
import com.google.mlkit.genai.prompt.TextPart
import com.google.mlkit.genai.prompt.generateContentRequest
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class Task(val label: String) { Correct("Corrected"), Summarize("Summary") }

sealed interface Availability {
    data object Unknown : Availability
    /** `error` is what went wrong, or null if Android only says that there is no model. */
    data class Unavailable(val error: String? = null) : Availability
    data object NotDownloaded : Availability
    data class Downloading(val share: Float?) : Availability
    data class Ready(val name: String) : Availability
}

/** Text from the model for some decoded text. */
data class Written(
    val task: Task,
    val decoded: String,
    val text: String = "",
    val busy: Boolean = true,
    val problem: String? = null,
)

/**
 * Corrects and summarizes decoded text with Gemini Nano, the model that comes with Android on some phones and runs on
 * their AI chip. Only works while the app is on the screen.
 */
object Nano {
    /** The model can read about 4000 tokens at once, and all capitals take up to one for each letter or two. */
    private const val MOST = 3000
    /** Short enough that the answer is never cut off. */
    private const val PIECE = 360
    private const val TRIES = 4

    private val state = MutableStateFlow<Availability>(Availability.Unknown)
    val availability: StateFlow<Availability> = state.asStateFlow()
    private val output = MutableStateFlow<Written?>(null)
    val written: StateFlow<Written?> = output.asStateFlow()
    private var model: GenerativeModel? = null

    private fun model() = model ?: Generation.getClient().also { model = it }

    suspend fun check() {
        if (state.value is Availability.Downloading) return
        state.value = try {
            when (model().checkStatus()) {
                FeatureStatus.AVAILABLE -> Availability.Ready(model().getBaseModelName())
                FeatureStatus.DOWNLOADABLE -> Availability.NotDownloaded
                FeatureStatus.DOWNLOADING -> Availability.Downloading(null)
                else -> Availability.Unavailable()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: GenAiException) {
            Availability.Unavailable("Error ${e.errorCode}: ${e.message}")
        } catch (e: Exception) {
            // Not from Android but from the library, which tools/app/try-android.sh looks for.
            Availability.Unavailable("Internal error: $e")
        }
    }

    suspend fun download() {
        state.value = Availability.Downloading(null)
        var size = 0L
        try {
            model().download().collect { status ->
                when (status) {
                    is DownloadStatus.DownloadStarted -> size = status.bytesToDownload
                    is DownloadStatus.DownloadProgress ->
                        if (size > 0) {
                            val share = status.totalBytesDownloaded.toFloat() / size
                            state.value = Availability.Downloading(share.coerceIn(0f, 1f))
                        }
                    else -> {}
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Checked below.
        } finally {
            state.value = Availability.Unknown
        }
        check()
    }

    fun close() {
        output.value = null
    }

    suspend fun write(task: Task, decoded: String) {
        val text = decoded.takeLast(MOST).let { if (it.length < decoded.length) it.substringAfter(' ') else it }.trim()
        output.value = Written(task, text)
        val problem = try {
            when (task) {
                Task.Correct -> for (piece in pieces(text, PIECE)) ask(correcting(piece), PIECE)
                Task.Summarize -> ask(summarizing(text), 200)
            }
            null
        } catch (e: CancellationException) {
            output.value = null
            throw e
        } catch (e: GenAiException) {
            explain(e.errorCode)
        } catch (_: Exception) {
            "Gemini Nano couldn't answer. Try again."
        }
        output.value = output.value?.copy(busy = false, problem = problem)
    }

    /** Adds the answer to the text as it is written. */
    private suspend fun ask(prompt: String, most: Int) {
        val before = output.value?.text?.let { if (it.isEmpty()) "" else "$it " } ?: return
        val request = generateContentRequest(TextPart(prompt)) {
            temperature = 0f
            topK = 1
            maxOutputTokens = most
        }
        repeat(TRIES) { attempt ->
            var answer = ""
            try {
                model().generateContentStream(request).collect { part ->
                    answer += part.candidates.firstOrNull()?.text.orEmpty()
                    output.value = output.value?.copy(text = before + answer.trimStart())
                }
                output.value = output.value?.copy(text = before + answer.trim())
                return
            } catch (e: GenAiException) {
                if (e.errorCode != GenAiException.ErrorCode.BUSY || attempt == TRIES - 1) throw e
                delay(maxOf(e.retryDelay.toMillis(), 1000L shl attempt))
            }
        }
    }

    private fun explain(code: Int) = when (code) {
        GenAiException.ErrorCode.BUSY -> "Gemini Nano is busy. Try again in a moment."
        GenAiException.ErrorCode.PER_APP_BATTERY_USE_QUOTA_EXCEEDED ->
            "Android limits how much an app can use Gemini Nano, and the limit is reached. Try again later."
        GenAiException.ErrorCode.BACKGROUND_USE_BLOCKED -> "Gemini Nano only works while Fieldcopy is open."
        GenAiException.ErrorCode.NOT_ENOUGH_DISK_SPACE -> "There isn't enough free storage for Gemini Nano."
        GenAiException.ErrorCode.NEEDS_SYSTEM_UPDATE -> "Gemini Nano needs a newer version of Android."
        else -> "Gemini Nano couldn't answer. Try again."
    }
}

internal fun correcting(text: String) = """
You fix text that a computer decoded from Morse code on amateur radio. Weak signals leave wrong letters, missing letters and spaces in the wrong place.
Rules:
- Fix spaces and words with an obvious mistake.
- Keep abbreviations such as CQ, DE, UR, TNX, FER, ES, WX, QTH and 73 as they are.
- Never change callsigns or numbers.
- Never add anything that isn't there. If you are not sure, leave it as it is.
- Answer with the fixed text only, in capitals.

Text: CQ CQ D E K1ABC K1ABC K
Fixed: CQ CQ DE K1ABC K1ABC K

Text: TNX FE R CALL UR RST 5NN 5NN NAME IS BO B BOB QTH BOSTPN BOSTON
Fixed: TNX FER CALL UR RST 5NN 5NN NAME IS BOB BOB QTH BOSTON BOSTON

Text: $text
Fixed:
""".trim()

internal fun summarizing(text: String) = """
Below is a contact on amateur radio, decoded from Morse code. It may have mistakes. "A DE B" means that B is sending to A. After RST comes a signal report, after NAME or OP a name, after QTH a place. 5NN means 599.
Write a summary in plain English, in at most four short sentences: which stations talk, their names and places, the reports, and what they talk about.
Only write what the text says. Leave out what it doesn't say, and don't guess.

Text: $text

Summary:
""".trim()

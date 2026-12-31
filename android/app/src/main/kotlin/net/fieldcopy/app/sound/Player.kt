package net.fieldcopy.app.sound

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.staticCompositionLocalOf
import kotlin.concurrent.thread
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlinx.serialization.Serializable
import net.fieldcopy.app.learn.codeOf
import net.fieldcopy.app.learn.signals

/** How Morse is played. */
@Serializable
data class SoundSettings(
    /** Speed of each character. */
    val wpm: Int = 20,
    /** Overall speed once the gaps between characters are stretched. */
    val effectiveWpm: Int = 10,
    val pitch: Int = 600,
    /** 0 to 100 */
    val volume: Int = 70,
    val tone: ToneKind = ToneKind.Clean,
    /** Signals are shown instead of played. */
    val silent: Boolean = false,
) {
    /** Seconds of silence between characters and between words. */
    val gaps get() = gapsAt(wpm.toDouble(), effectiveWpm.toDouble())

    val loudness get() = (volume / 100.0).pow(2) * 0.8

    /** Seconds one character or word takes to play. */
    fun duration(word: String): Double {
        val units = word.sumOf { char -> codeOf(char).sumOf { (if (it == '-') 4 else 2).toInt() } - 1 }
        return units * 1.2 / wpm + (word.length - 1) * gaps.first
    }

    fun atSpeed(speed: Int) = copy(effectiveWpm = speed, wpm = max(wpm, speed))
}

private fun gapsAt(wpm: Double, effective: Double): Pair<Double, Double> {
    if (effective >= wpm) return 3.6 / wpm to 8.4 / wpm
    // Farnsworth timing (ARRL): stretch only the gaps between characters and words.
    val extra = (60 * wpm - 37.2 * effective) / (effective * wpm)
    return 3 * extra / 19 to 7 * extra / 19
}

/** Seconds before a text begins, so that the start is not lost. */
private const val LEAD = 0.05

fun spansOf(text: String, settings: SoundSettings, after: Double = LEAD) =
    spansOf(text, settings.wpm.toDouble(), settings.effectiveWpm.toDouble(), after)

/** When the tones of a signal are on, with dits of a length. */
private fun spansOf(code: String, dit: Double, after: Double): List<Span> {
    var t = after
    return code.map { symbol ->
        val length = if (symbol == '-') 3 * dit else dit
        Span((t * RATE).roundToInt(), ((t + length) * RATE).roundToInt()).also { t += length + dit }
    }
}

/** When the tones of a text are on, after waiting for [after] seconds. */
private fun spansOf(text: String, wpm: Double, effective: Double, after: Double): List<Span> {
    val dit = 1.2 / wpm
    val (between, words) = gapsAt(wpm, effective)
    var t = after
    fun at(seconds: Double) = (seconds * RATE).roundToInt()
    return buildList {
        for (word in text.uppercase().trim().split(Regex("\\s+"))) {
            val all = signals(word)
            for (code in all) {
                for (symbol in code) {
                    val length = if (symbol == '-') 3 * dit else dit
                    add(Span(at(t), at(t + length)))
                    t += length + dit
                }
                t += between - dit
            }
            if (all.isNotEmpty()) t += words - between
        }
    }
}

/** One of several stations: how it differs from the user's own settings. */
data class Part(
    val text: String,
    /** Hz above the usual pitch. */
    val hz: Double = 0.0,
    val level: Double = 1.0,
    /** Seconds until it starts. */
    val after: Double = 0.0,
    /** Shares of the usual speeds: of a character, and overall. */
    val pace: Double = 1.0,
    val overall: Double = 1.0,
)

/** A tone that follows a key. */
interface Tone {
    fun down(on: Boolean)

    /** On for a set time. */
    fun pulse(seconds: Double)

    fun close()
}

interface Player {
    /** Plays text as Morse, in place of anything already playing. [onEnd] is not called if it was interrupted. */
    fun play(text: String, settings: SoundSettings, onEnd: () -> Unit = {})

    /** Several stations at once, in place of anything already playing. */
    fun playTogether(parts: List<Part>, settings: SoundSettings, onEnd: () -> Unit)

    fun stop()

    /** One signal, after so many seconds, beside anything already playing. Returns a way to cut it short. */
    fun signal(code: String, dit: Double, after: Double, settings: SoundSettings): () -> Unit

    /** The speaker stays on until it is closed, so that keying is heard at once. */
    fun tone(settings: SoundSettings): Tone
}

/** Tests have one without sound. */
val LocalPlayer = staticCompositionLocalOf<Player> { Speaker }

/** Mixes tones on a thread of its own, for as long as there are any. */
object Speaker : Player {
    private const val BLOCK = RATE / 200

    /** Silence before it stops, so that quick replays start at once. */
    private const val IDLE = 400
    private val main by lazy { Handler(Looper.getMainLooper()) }
    private val voices = mutableListOf<Voice>()
    private var running = false
    private var playing = emptyList<Voice>()

    override fun play(text: String, settings: SoundSettings, onEnd: () -> Unit) {
        stop()
        val spans = spansOf(text, settings)
        if (settings.silent || spans.isEmpty()) return
        val voice = Voice(settings.tone, settings.pitch.toDouble(), settings.loudness, spans, onEnd)
        playing = listOf(voice)
        start(voice)
    }

    override fun stop() {
        playing.forEach(Voice::cut)
        playing = emptyList()
    }

    override fun playTogether(parts: List<Part>, settings: SoundSettings, onEnd: () -> Unit) {
        stop()
        if (settings.silent) return
        var left = parts.size
        playing = parts.map { x ->
            val spans = spansOf(x.text, settings.wpm * x.pace, settings.effectiveWpm * x.overall, LEAD + x.after)
            Voice(settings.tone, max(300.0, settings.pitch + x.hz), settings.loudness * x.level, spans) {
                if (--left == 0) onEnd()
            }
        }
        playing.forEach(::start)
    }

    override fun signal(code: String, dit: Double, after: Double, settings: SoundSettings): () -> Unit {
        if (settings.silent) return {}
        val voice = Voice(settings.tone, settings.pitch.toDouble(), settings.loudness, spansOf(code, dit, after))
        start(voice)
        return voice::cut
    }

    override fun tone(settings: SoundSettings): Tone {
        val voice = Voice(settings.tone, settings.pitch.toDouble(), if (settings.silent) 0.0 else settings.loudness)
        start(voice)
        return object : Tone {
            override fun down(on: Boolean) {
                voice.down = on
            }

            override fun pulse(seconds: Double) = voice.pulse(seconds)

            override fun close() = voice.cut()
        }
    }

    private fun start(voice: Voice) = synchronized(voices) {
        voices += voice
        if (!running) {
            running = true
            thread(name = "sound", priority = Thread.MAX_PRIORITY, block = ::run)
        }
    }

    private fun open(): AudioTrack {
        val least = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_FLOAT)
        return AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setSampleRate(RATE)
                    .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build(),
            )
            .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
            .setBufferSizeInBytes(max(least, BLOCK * 4 * 2))
            .build()
    }

    private fun run() {
        val track = runCatching { open().apply { play() } }.getOrNull()
        val block = FloatArray(BLOCK)
        var idle = 0
        while (true) {
            block.fill(0f)
            val ended = synchronized(voices) {
                voices.forEach { it.add(block) }
                idle = if (voices.isEmpty()) idle + 1 else 0
                val ended = voices.filter(Voice::ended)
                voices -= ended.toSet()
                // Without a speaker, whatever waits for the end still goes on.
                if (idle > IDLE || track == null && voices.isEmpty()) {
                    running = false
                    track?.release()
                    ended.forEach(::tell)
                    return
                }
                ended
            }
            if (track == null) Thread.sleep(5) else track.write(block, 0, BLOCK, AudioTrack.WRITE_BLOCKING)
            ended.forEach(::tell)
        }
    }

    private fun tell(voice: Voice) {
        val onEnd = voice.onEnd ?: return
        main.post { if (!voice.interrupted) onEnd() }
    }
}

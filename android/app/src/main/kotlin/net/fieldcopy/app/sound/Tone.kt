package net.fieldcopy.app.sound

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.random.Random
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

const val RATE = 48_000

/** How long a tone takes to rise and fall, so that it doesn't click. */
private const val RAMP = RATE / 200

@Serializable
enum class ToneKind(val label: String, val text: String) {
    @SerialName("clean") Clean("Clean", "A steady, pure tone."),
    @SerialName("chirp")
    Chirp("Chirp", "The pitch slides at the start of each signal, like a transmitter with a weak power supply."),
    @SerialName("drift") Drift("Drift", "The pitch wanders slowly, like a transmitter with worn or warming parts."),
    @SerialName("hum") Hum("Hum", "A rough tone with mains hum, like a transmitter with failing capacitors."),
    @SerialName("buzzer") Buzzer("Buzzer", "A harsh buzz, like a mechanical practice set."),
    @SerialName("spark") Spark("Spark", "A raspy, noisy tone, like an early spark transmitter."),
}

/** As the filters of web browsers, so that the tones are those of the website. */
private class Filter(band: Boolean, hz: Double, q: Double) {
    private val w = 2 * PI * min(hz, RATE * 0.45) / RATE
    private val alpha = sin(w) / (2 * if (band) q else 10.0.pow(q / 20))
    private val a0 = 1 + alpha
    private val b0 = (if (band) alpha else (1 - cos(w)) / 2) / a0
    private val b1 = (if (band) 0.0 else 1 - cos(w)) / a0
    private val b2 = if (band) -b0 else b0
    private val a1 = -2 * cos(w) / a0
    private val a2 = (1 - alpha) / a0
    private var x1 = 0.0
    private var x2 = 0.0
    private var y1 = 0.0
    private var y2 = 0.0

    fun next(x: Double): Double {
        val y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2 = x1
        x1 = x
        y2 = y1
        y1 = y
        return y
    }
}

/** When a tone is on, in samples. */
data class Span(val from: Int, val to: Int)

/**
 * A keyed tone. With [spans] it is on at set times and ends by itself. Without them it follows [down] until it is cut.
 * Harsh tones are turned down, because they sound louder than a pure one.
 */
class Voice(
    private val kind: ToneKind,
    private val pitch: Double,
    private val level: Double,
    private val spans: List<Span>? = null,
    val onEnd: (() -> Unit)? = null,
) {
    @Volatile
    var down = false

    /** On until this sample, whether or not it is held down. */
    @Volatile
    private var until = 0

    @Volatile
    private var cut = false

    @Volatile
    private var at = 0
    private var span = 0
    private var phase = 0.0
    private var onFor = 0

    /** Loudness now, and what is left of it while it is cut off, 0 to 1. */
    private var gain = 0.0
    private var left = 1.0
    private val low = when (kind) {
        ToneKind.Buzzer -> Filter(false, pitch * 4, 0.7)
        ToneKind.Spark -> Filter(false, pitch * 5, 0.7)
        else -> null
    }
    private val hiss = if (kind == ToneKind.Spark) Filter(true, pitch * 3, 0.8) else null
    private val noise = Random(1)

    /** Whether it was cut short rather than played to its end. */
    val interrupted get() = cut
    val ended get() = if (cut) left <= 0 else spans != null && span >= spans.size

    /** Sounds for a set time, which is exact however late the next one is asked for. */
    fun pulse(seconds: Double) {
        until = at + (seconds * RATE).toInt()
    }

    /** Fades out at once. */
    fun cut() {
        cut = true
    }

    /** Adds its sound to [out]. */
    fun add(out: FloatArray) {
        for (i in out.indices) {
            if (ended) return
            out[i] += next().toFloat()
        }
    }

    private fun next(): Double {
        val now = at++
        val on = if (spans == null) down || now < until - RAMP else {
            // Falls before the end, so that the silence after it has its full length.
            now >= spans[span].from && now < spans[span].to - RAMP
        }
        if (spans != null && now >= spans[span].to) span++
        gain = if (on) min(1.0, gain + 1.0 / RAMP) else maxOf(0.0, gain - 1.0 / RAMP)
        if (cut) left -= 1.0 / RAMP
        onFor = if (on) onFor + 1 else if (gain > 0) onFor else 0
        phase += hz(now) / RATE
        phase -= floor(phase)
        if (gain == 0.0) return 0.0
        return wave(now) * gain * level * maxOf(0.0, left)
    }

    private fun hz(now: Int): Double {
        val seconds = now.toDouble() / RATE
        return when (kind) {
            ToneKind.Chirp -> pitch * 1.12.pow(maxOf(0.0, 1 - onFor / (0.07 * RATE)))
            ToneKind.Drift ->
                pitch * (1 + 0.025 * sin(2 * PI * 0.45 * seconds) + 0.005 * sin(2 * PI * 5.3 * seconds))
            else -> pitch
        }
    }

    private fun saw(turns: Double) = 2 * (turns - floor(turns + 0.5))

    private fun wave(now: Int): Double = when (kind) {
        ToneKind.Clean, ToneKind.Chirp, ToneKind.Drift -> sin(2 * PI * phase)
        ToneKind.Hum -> sin(2 * PI * phase) * (0.6 + 0.4 * saw(100.0 * now / RATE))
        ToneKind.Buzzer -> low!!.next(if (phase < 0.5) 1.0 else -1.0) * 0.4
        // The hiss crackles in time with the tone, as each spark fires.
        ToneKind.Spark -> {
            val saw = saw(phase)
            0.55 * (low!!.next(saw) + hiss!!.next(noise.nextDouble(-1.0, 1.0)) * (0.3 + 0.5 * saw))
        }
    }
}

/** Signal processing that matches what the DeepCW model was trained on. */

export const RATE = 9600
const WINDOW = 768
const HOP = 144
export const BIN_HZ = RATE / WINDOW
const BINS = 3
/** The full model reads a wide band, so the tone is moved to its middle and the rest left empty, apart from a few bins. */
const WIDE_BINS = 65
const KEPT_BINS = 9
/** Seconds per output step of the model. */
export const STEP = (HOP * 2) / RATE

export const MIN_HZ = 200
export const MAX_HZ = 2800
const DETECT_HOP = 384

interface Bin {
  cos: Float32Array
  sin: Float32Array
}

const bins = new Map<number, Bin>()

/** One Hann-windowed DFT bin. Few bins are needed, so this is simpler than an FFT. */
function binFor(index: number): Bin {
  let bin = bins.get(index)
  if (!bin) {
    bin = { cos: new Float32Array(WINDOW), sin: new Float32Array(WINDOW) }
    for (let i = 0; i < WINDOW; i++) {
      const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW)
      const angle = (2 * Math.PI * index * i) / WINDOW
      bin.cos[i] = hann * Math.cos(angle)
      bin.sin[i] = hann * Math.sin(angle)
    }
    bins.set(index, bin)
  }
  return bin
}

function power(audio: Float32Array, start: number, { cos, sin }: Bin): number {
  let re = 0
  let im = 0
  for (let i = 0; i < WINDOW; i++) {
    const x = audio[start + i]
    re += x * cos[i]
    im += x * sin[i]
  }
  return re * re + im * im
}

const quantile = (sorted: Float32Array, q: number) => sorted[Math.floor(q * (sorted.length - 1))]

/** Decibels a tone must stand above the background. Noise alone reaches about 7, so the highest settings let some in. */
const aboveNoise = (sensitivity: number) => 20.5 - 1.5 * sensitivity
/** Noise that starts or stops is equally loud at every pitch. A tone is not. Less strict once a pitch is chosen. */
const aboveOthers = (sensitivity: number, fixed: boolean) => 13 - sensitivity - (fixed ? 4 : 0)
/** How far the average of a weak tone must stand out, in standard deviations of the noise. */
const standsOut = (sensitivity: number) => 9.5 - 0.5 * sensitivity
/** Bins either side that show the average of the noise around a weak tone. */
const AROUND_WEAK = 12
/** The least spread that noise has, for this many frames. */
const SPREAD = 0.08
const SPREAD_FRAMES = 300
/** One crash of noise counts for no more than this. */
const MOST_LOUD = 100
/** Bins this far below the noise are outside what the receiver lets through. */
const LET_THROUGH = 0.3
/** Morse goes on and off within each second, so its power varies as much as noise does. A carrier's hardly varies. */
const VARIES = 0.7
const SECOND_FRAMES = 25
/** Bins either side to search when the pitch is fixed. */
const NEAR = 2
/** Bins near the tone but clear of it. A voice has harmonics here, and Morse has nothing. */
const AROUND = [-12, -11, -10, -9, -8, -7, -6, -5, 5, 6, 7, 8, 9, 10, 11, 12]

const decibels = (a: number, b: number) => 10 * Math.log10(Math.max(a, 1e-9) / Math.max(b, 1e-9))

export interface Tone {
  /** Null if there is only noise. */
  hz: number | null
  /** Decibels the strongest tone stands above the background, and how many it needs. */
  above: number
  needed: number
}

/** Bins either side that show how loud the noise is around a pitch. Receivers let through more at some than others. */
const AROUND_NOISE = 8
/** The least noise there can be next to the loudest sound, or the edges of a tone would count in clean sound. */
const LEAST_NOISE = 1e-5
/** A pitch that never falls this far below its loudest is a hum or a carrier, as Morse has pauses. */
const STEADY = 10 ** -0.4
/** How long to listen before deciding that, which is about 3 seconds. */
const STEADY_FRAMES = 75

/** The middle of each value's neighbours. */
function smooth(values: Float32Array): Float32Array {
  return values.map((_, i) => quantile(values.slice(Math.max(0, i - AROUND_NOISE), i + AROUND_NOISE + 1).sort(), 0.5))
}

export type Bins = ReturnType<typeof toneBins>

/**
 * The power of every pitch over time, in rows of `frames` for each bin from `first`. With it, how loud the noise is
 * at each pitch, and near the loudest the pitch gets, since the key is up for most of a slow message.
 */
export function toneBins(audio: Float32Array) {
  const first = Math.ceil(MIN_HZ / BIN_HZ)
  const count = Math.floor(MAX_HZ / BIN_HZ) - first + 1
  const frames = Math.floor((audio.length - WINDOW) / DETECT_HOP) + 1
  const all = new Float32Array(count * frames)
  for (let b = 0; b < count; b++) {
    const bin = binFor(first + b)
    const row = all.subarray(b * frames, (b + 1) * frames)
    for (let f = 0; f < frames; f++) row[f] = power(audio, f * DETECT_HOP, bin)
  }
  // Before enough has been heard the start is empty, which says nothing about the noise.
  let begin = 0
  while (begin < frames - 1 && !all[begin] && !all[(count - 1) * frames + begin]) begin++
  const middle = new Float32Array(count)
  const peaks = new Float32Array(count)
  const steady: boolean[] = []
  for (let b = 0; b < count; b++) {
    const sorted = all.slice(b * frames + begin, (b + 1) * frames).sort()
    middle[b] = quantile(sorted, 0.5)
    peaks[b] = quantile(sorted, 0.98)
    steady[b] = frames - begin > STEADY_FRAMES && quantile(sorted, 0.1) > peaks[b] * STEADY
  }
  const least = Math.max(quantile(middle.slice().sort(), 0.5), Math.max(...peaks) * LEAST_NOISE, 1e-12)
  const noise = smooth(middle).map((x, b) => (steady[b] ? Math.max(peaks[b], x) : Math.max(x, least)))
  return { all, count, frames, first, begin, middle, steady, noise, peaks, least }
}

/**
 * How far each pitch stands out on average, which shows a tone too weak to stand out at any one moment. It is 0 for
 * carriers and for pitches that the receiver leaves out.
 */
export function weakTones({ all, count, frames, begin, middle, least, steady }: Bins): Float32Array {
  const out = new Float32Array(count)
  const heard = frames - begin
  if (heard < SECOND_FRAMES) return out
  const usual = smooth(middle)
  const usable = Array.from(usual, (x, b) => x > least * LET_THROUGH && !steady[b])
  const average = new Float32Array(count)
  for (let b = 0; b < count; b++) {
    const noise = Math.max(usual[b], least * LET_THROUGH)
    let sum = 0
    for (let f = begin; f < frames; f++) sum += Math.min(MOST_LOUD, all[b * frames + f] / noise)
    average[b] = sum / heard
  }
  const apart = average.map((x, b) => {
    const from = Math.max(0, b - AROUND_WEAK)
    const near = average.slice(from, b + AROUND_WEAK + 1).filter((_, i) => usable[from + i])
    return near.length ? x - quantile(near.sort(), 0.5) : 0
  })
  const spread = apart
    .filter((_, b) => usable[b])
    .map(Math.abs)
    .sort()
  if (!spread.length) return out
  const deviation = Math.max(1.4826 * quantile(spread, 0.5), SPREAD * Math.sqrt(SPREAD_FRAMES / heard))
  for (let b = 0; b < count; b++) {
    if (!usable[b] || apart[b] <= 0) continue
    let varied = 0
    let squared = 0
    for (let f = begin; f + SECOND_FRAMES <= frames; f += SECOND_FRAMES) {
      let sum = 0
      let squares = 0
      for (let i = f; i < f + SECOND_FRAMES; i++) {
        const x = all[b * frames + i]
        sum += x
        squares += x * x
      }
      const mean = sum / SECOND_FRAMES
      varied += squares / SECOND_FRAMES - mean * mean
      squared += mean * mean
    }
    if (varied >= VARIES * squared) out[b] = apart[b] / deviation
  }
  return out
}

/** The strongest tone, near `fixed` if given. */
export function findTone(
  audio: Float32Array,
  sensitivity: number,
  fixed: number | null,
  found = toneBins(audio),
): Tone {
  const { count, first, noise, peaks } = found
  const needed = aboveNoise(sensitivity)
  const target = fixed === null ? null : Math.round(fixed / BIN_HZ) - first
  const from = target === null ? 0 : Math.max(0, target - NEAR)
  const to = target === null ? count - 1 : Math.min(count - 1, target + NEAR)
  // Loudness decides, but only of what stands out from the noise around it.
  const strength = (b: number) => (decibels(peaks[b], noise[b]) >= needed ? peaks[b] : (peaks[b] / noise[b]) * 1e-12)
  let best = from
  for (let b = from + 1; b <= to; b++) if (strength(b) > strength(best)) best = b
  const others = Math.max(
    quantile(peaks.slice().sort(), 0.5),
    quantile(peaks.slice(Math.max(0, best - AROUND_NOISE), best + AROUND_NOISE + 1).sort(), 0.5),
  )
  const above = decibels(peaks[best], noise[best])
  if (above >= needed && decibels(peaks[best], others) >= aboveOthers(sensitivity, fixed !== null))
    return { hz: (first + best) * BIN_HZ, above, needed }
  const weak = weakTones(found)
  let clearest = from
  for (let b = from + 1; b <= to; b++) if (weak[b] > weak[clearest]) clearest = b
  return { hz: weak[clearest] >= standsOut(sensitivity) ? (first + clearest) * BIN_HZ : null, above, needed }
}

/**
 * The model's input: the bins around the tone, scaled by the noise level.
 * `reduction` is how much of the sound at nearby pitches to take away.
 */
export function spectrogram(
  audio: Float32Array,
  /** The pitch, or the bin to follow at each moment. */
  pitch: number | ((seconds: number) => number),
  reduction: number,
  wide: boolean,
): { data: Float32Array; dims: number[] } {
  const pad = WINDOW / 2
  const padded = new Float32Array(audio.length + WINDOW)
  padded.set(audio, pad)
  for (let i = 0; i < pad; i++) {
    padded[i] = audio[pad - i]
    padded[pad + audio.length + i] = audio[audio.length - 2 - i]
  }
  const frames = Math.floor(audio.length / HOP) + 1
  const fixed = typeof pitch === 'number' ? Math.round(pitch / BIN_HZ) : null
  const centers = Array.from({ length: frames }, (_, f) => fixed ?? (pitch as (s: number) => number)((f * HOP) / RATE))
  const bins = wide ? KEPT_BINS : BINS
  const data = new Float32Array(frames * bins)
  for (let b = 0; b < bins; b++) {
    const offset = b - (bins - 1) / 2
    for (let f = 0; f < frames; f++) data[f * bins + b] = Math.sqrt(power(padded, f * HOP, binFor(centers[f] + offset)))
  }
  if (reduction) {
    for (let f = 0; f < frames; f++) {
      const loudest = Math.sqrt(
        Math.max(...AROUND.map((offset) => power(padded, f * HOP, binFor(centers[f] + offset)))),
      )
      for (let b = 0; b < bins; b++) data[f * bins + b] = Math.max(0, data[f * bins + b] - loudest * reduction)
    }
  }
  const sorted = data.slice().sort()
  const noise = Math.max(quantile(sorted, 0.9) / Math.sqrt(-2 * Math.log(0.1)), sorted[sorted.length - 1] * 1e-3, 1e-5)
  for (let i = 0; i < data.length; i++) data[i] = Math.log1p(data[i] / noise)
  if (!wide) return { data, dims: [1, 1, frames, bins] }
  const full = new Float32Array(frames * WIDE_BINS)
  const edge = (WIDE_BINS - bins) / 2
  for (let f = 0; f < frames; f++) full.set(data.subarray(f * bins, (f + 1) * bins), f * WIDE_BINS + edge)
  return { data: full, dims: [1, 1, frames, WIDE_BINS] }
}

/** Steps of the noise over time, in frames of toneBins, which is about half a second. */
const BLOCK = 12
const BLOCK_SECONDS = (BLOCK * DETECT_HOP) / RATE
/** Bins either side of the tone that it can spill into. */
const SPILL = 4
/** Pitches where the receiver lets this much less through than elsewhere say nothing about the noise. */
const PASSED = 10 ** -2.5

export type Noise = (seconds: number) => number

/**
 * How loud the noise is over time, in decibels. Receivers turn themselves up when a strong station stops, so two
 * stations can sound equally loud. What differs is how far they stand above the noise.
 */
export function noiseOverTime(
  { all, count, frames, first, noise, least }: Bins,
  binAt: (seconds: number) => number,
): Noise {
  const loudest = Math.max(...noise)
  const passed = Array.from(noise, (_, b) => b).filter((b) => noise[b] > Math.max(least * 1.1, loudest * PASSED))
  const blocks = Float32Array.from({ length: Math.max(1, Math.ceil(frames / BLOCK)) }, (_, k) => {
    const tone = binAt((k + 0.5) * BLOCK_SECONDS) - first
    const from = k * BLOCK
    const to = Math.min(frames, from + BLOCK)
    const rows = passed.filter((b) => b < count && Math.abs(b - tone) > SPILL)
    const levels = rows.map((b) => quantile(all.slice(b * frames + from, b * frames + to).sort(), 0.25))
    return 10 * Math.log10(Math.max(quantile(Float32Array.from(levels).sort(), 0.5) || 0, least))
  })
  return (seconds) => {
    const at = Math.max(0, Math.min(blocks.length - 1, seconds / BLOCK_SECONDS - 0.5))
    const k = Math.floor(at)
    return blocks[k] + ((blocks[k + 1] ?? blocks[k]) - blocks[k]) * (at - k)
  }
}

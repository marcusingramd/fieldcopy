/** Signal processing that matches what the DeepCW model was trained on. */

export const RATE = 9600
const WINDOW = 768
const HOP = 144
const BIN_HZ = RATE / WINDOW
const BINS = 3
/** Seconds per output step of the model. */
export const STEP = (HOP * 2) / RATE

const MIN_HZ = 300
const MAX_HZ = 1500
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

/** Noise alone reaches about 7 dB. */
const MIN_ABOVE_NOISE = 13
/** Noise that starts or stops is equally loud at every pitch. A tone is not. */
const MIN_ABOVE_OTHERS = 8

const decibels = (a: number, b: number) => 10 * Math.log10(Math.max(a, 1e-9) / Math.max(b, 1e-9))

/** The pitch of the strongest tone, or null if there is only noise. */
export function findTone(audio: Float32Array): number | null {
  const first = Math.ceil(MIN_HZ / BIN_HZ)
  const count = Math.floor(MAX_HZ / BIN_HZ) - first + 1
  const frames = Math.floor((audio.length - WINDOW) / DETECT_HOP) + 1
  const all = new Float32Array(count * frames)
  const peaks = new Float32Array(count)
  for (let b = 0; b < count; b++) {
    const bin = binFor(first + b)
    const row = all.subarray(b * frames, (b + 1) * frames)
    for (let f = 0; f < frames; f++) row[f] = power(audio, f * DETECT_HOP, bin)
    // Near the top, because the key is up for most of a slow message.
    peaks[b] = quantile(row.slice().sort(), 0.98)
  }
  const noise = quantile(all.sort(), 0.5)
  let best = 0
  for (let b = 1; b < count; b++) if (peaks[b] > peaks[best]) best = b
  const others = quantile(peaks.slice().sort(), 0.5)
  if (decibels(peaks[best], noise) < MIN_ABOVE_NOISE || decibels(peaks[best], others) < MIN_ABOVE_OTHERS) return null
  return (first + best) * BIN_HZ
}

/** The model's input: three bins around the tone, scaled by the noise level. */
export function spectrogram(audio: Float32Array, hz: number): { data: Float32Array; dims: number[] } {
  const pad = WINDOW / 2
  const padded = new Float32Array(audio.length + WINDOW)
  padded.set(audio, pad)
  for (let i = 0; i < pad; i++) {
    padded[i] = audio[pad - i]
    padded[pad + audio.length + i] = audio[audio.length - 2 - i]
  }
  const frames = Math.floor(audio.length / HOP) + 1
  const center = Math.round(hz / BIN_HZ)
  const data = new Float32Array(frames * BINS)
  for (let b = 0; b < BINS; b++) {
    const bin = binFor(center + b - 1)
    for (let f = 0; f < frames; f++) data[f * BINS + b] = Math.sqrt(power(padded, f * HOP, bin))
  }
  const sorted = data.slice().sort()
  const noise = Math.max(quantile(sorted, 0.9) / Math.sqrt(-2 * Math.log(0.1)), sorted[sorted.length - 1] * 1e-3, 1e-5)
  for (let i = 0; i < data.length; i++) data[i] = Math.log1p(data[i] / noise)
  return { data, dims: [1, 1, frames, BINS] }
}

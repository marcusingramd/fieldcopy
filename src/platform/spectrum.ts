import { RATE } from '../decoder/signal'
import type { SoundView } from './types'

const SIZE = 512

/** Shows the latest sound as an AnalyserNode does, for sound that does not come from the browser. */
export class Spectrum implements SoundView {
  readonly fftSize = SIZE
  readonly frequencyBinCount = SIZE / 2
  readonly context = { sampleRate: RATE }
  private sound = new Float32Array(SIZE)
  /** Sound that arrived together is shown a little at a time, as it was heard. */
  private waiting: Float32Array = new Float32Array(0)
  private shownAt = 0
  private levels = new Float32Array(SIZE / 2)
  private stale = true

  add(samples: Float32Array) {
    const all = new Float32Array(this.waiting.length + samples.length)
    all.set(this.waiting)
    all.set(samples, this.waiting.length)
    // Never more than a moment behind.
    this.waiting = all.subarray(Math.max(0, all.length - RATE / 5))
  }

  private advance() {
    const now = performance.now()
    const passed = Math.min(0.1, (now - this.shownAt) / 1000)
    if (passed < 0.004) return
    this.shownAt = now
    // Faster when a lot is waiting, so that it does not fall behind.
    const count = Math.min(this.waiting.length, Math.ceil(passed * RATE * (this.waiting.length > RATE / 10 ? 1.3 : 1)))
    const part = this.waiting.subarray(0, count).subarray(-SIZE)
    this.waiting = this.waiting.subarray(count)
    if (!part.length) return
    this.sound.copyWithin(0, part.length)
    this.sound.set(part, SIZE - part.length)
    this.stale = true
  }

  getFloatTimeDomainData(sound: Float32Array) {
    this.advance()
    sound.set(this.sound)
  }

  getFloatFrequencyData(levels: Float32Array) {
    this.advance()
    if (this.stale) spectrum(this.sound, this.levels)
    this.stale = false
    levels.set(this.levels)
  }
}

const turn = (i: number) => (2 * Math.PI * i) / SIZE
const COS = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos(turn(i)))
const SIN = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.sin(turn(i)))
/** The window that browsers use. */
const WINDOW = Float64Array.from(
  { length: SIZE },
  (_, i) => 0.42 - 0.5 * Math.cos(turn(i)) + 0.08 * Math.cos(2 * turn(i)),
)
const BITS = Math.log2(SIZE)
const ORDER = Uint16Array.from({ length: SIZE }, (_, i) => {
  let reversed = 0
  for (let b = 0; b < BITS; b++) reversed |= ((i >> b) & 1) << (BITS - 1 - b)
  return reversed
})
const re = new Float64Array(SIZE)
const im = new Float64Array(SIZE)

/** The loudness of each pitch in decibels. */
function spectrum(sound: Float32Array, levels: Float32Array) {
  for (let i = 0; i < SIZE; i++) {
    re[i] = sound[ORDER[i]] * WINDOW[ORDER[i]]
    im[i] = 0
  }
  for (let half = 1; half < SIZE; half *= 2) {
    const step = SIZE / 2 / half
    for (let from = 0; from < SIZE; from += half * 2) {
      for (let k = 0; k < half; k++) {
        const a = from + k
        const b = a + half
        const x = re[b] * COS[k * step] + im[b] * SIN[k * step]
        const y = im[b] * COS[k * step] - re[b] * SIN[k * step]
        re[b] = re[a] - x
        im[b] = im[a] - y
        re[a] += x
        im[a] += y
      }
    }
  }
  for (let i = 0; i < levels.length; i++) levels[i] = 20 * Math.log10(Math.hypot(re[i], im[i]) / SIZE + 1e-12)
}

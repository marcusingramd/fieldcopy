import { RATE } from './signal'

/** Short enough to follow 40 WPM, where a dit is 30 ms. */
const WINDOW = 240
const HOP = 48
const FRAME = HOP / RATE
/** The level is judged against the loudest sound this near, so fading does not matter. */
const NEARBY = Math.round(1.5 / FRAME)
const QUIETEST = 0.25
/** Shorter tones and gaps are noise. */
const SHORTEST = 0.015
const MIN_WPM = 5
const MAX_WPM = 60
const ENOUGH = 5

const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]

/** Loudness of one pitch over time. */
function envelope(audio: Float32Array, hz: number): Float32Array {
  const cos = new Float32Array(WINDOW)
  const sin = new Float32Array(WINDOW)
  for (let i = 0; i < WINDOW; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW)
    cos[i] = hann * Math.cos((2 * Math.PI * hz * i) / RATE)
    sin[i] = hann * Math.sin((2 * Math.PI * hz * i) / RATE)
  }
  const out = new Float32Array(Math.floor((audio.length - WINDOW) / HOP) + 1)
  for (let f = 0; f < out.length; f++) {
    let re = 0
    let im = 0
    for (let i = 0; i < WINDOW; i++) {
      re += audio[f * HOP + i] * cos[i]
      im += audio[f * HOP + i] * sin[i]
    }
    out[f] = Math.hypot(re, im)
  }
  return out
}

/** Lengths of the tones and gaps in turn, in seconds, beginning and ending with a tone. */
function runs(levels: Float32Array): number[] {
  const peak = levels.toSorted()[Math.floor(levels.length * 0.98)]
  const blocks = Math.ceil(levels.length / NEARBY)
  const loudest = Array.from({ length: blocks }, (_, b) =>
    levels.subarray(b * NEARBY, (b + 1) * NEARBY).reduce((a, x) => Math.max(a, x), 0),
  )
  const result: { on: boolean; length: number }[] = []
  let on = false
  for (let f = 0; f < levels.length; f++) {
    const b = Math.floor(f / NEARBY)
    const near = Math.min(peak, Math.max(loudest[b], loudest[b - 1] ?? 0, loudest[b + 1] ?? 0, peak * QUIETEST))
    // Two thresholds, so noise at the edge of a tone does not split it.
    on = levels[f] > near * (on ? 0.4 : 0.55)
    const last = result.at(-1)
    if (last?.on === on) last.length += FRAME
    else result.push({ on, length: FRAME })
  }
  const lengths: number[] = []
  let state = false
  // The first and last may be cut off by the window.
  for (const run of result.slice(1, -1)) {
    if (!lengths.length && !run.on) continue
    if (lengths.length && (run.on === state || run.length < SHORTEST)) lengths[lengths.length - 1] += run.length
    else {
      lengths.push(run.length)
      state = run.on
    }
  }
  if (lengths.length % 2 === 0) lengths.pop()
  return lengths
}

/** Where dits end and dahs begin in sorted lengths, or 0 if they are all alike. */
function findSplit(sorted: number[]): number {
  const logs = sorted.map(Math.log)
  const mean = (values: number[]) => values.reduce((sum, x) => sum + x, 0) / values.length
  let split = 0
  let best = 0
  for (let i = 1; i < logs.length; i++) {
    const apart = mean(logs.slice(i)) - mean(logs.slice(0, i))
    const score = i * (logs.length - i) * apart * apart
    if (apart > Math.log(1.8) && score > best) {
      best = score
      split = i
    }
  }
  return split
}

/** Whether most lengths are close to one of the expected ones. Other sounds are not. */
const isClear = (lengths: number[], expected: number[]) =>
  lengths.filter((x) => expected.some((e) => x > e / 1.4 && x < e * 1.4)).length >= lengths.length * 0.75

/**
 * Speed of the characters in words per minute, or null if it is not clear.
 * Echo makes tones longer and gaps shorter by the same amount, so adding the two gives the true length.
 */
export function findSpeed(audio: Float32Array, hz: number): number | null {
  const lengths = runs(envelope(audio, hz))
  const tones = lengths.filter((_, i) => i % 2 === 0)
  const gaps = lengths.filter((_, i) => i % 2 === 1)
  if (tones.length < ENOUGH) return null

  const sorted = tones.toSorted((a, b) => a - b)
  const split = findSplit(sorted)
  const shortest = median(gaps.toSorted((a, b) => a - b).slice(0, Math.ceil(gaps.length / 2)))
  let dit: number
  if (split) {
    const short = median(sorted.slice(0, split))
    const long = median(sorted.slice(split))
    if (!isClear(sorted, [short, long])) return null
    const inner = gaps.filter((g) => g < (short + long) / 2)
    if (!inner.length || long / short > 6) return null
    dit = (short + long + 2 * median(inner)) / 6
  } else {
    // All dits or all dahs.
    const tone = median(sorted)
    if (!isClear(sorted, [tone])) return null
    dit = tone < shortest * 1.8 ? (tone + shortest) / 2 : (tone + shortest) / 4
  }
  const wpm = 1.2 / dit
  return wpm >= MIN_WPM && wpm <= MAX_WPM ? wpm : null
}

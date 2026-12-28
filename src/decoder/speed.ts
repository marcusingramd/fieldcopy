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
/** Between the standard 3 and 7 dits, as a multiple of the gap between letters. */
const WORD_GAP = 5 / 3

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

/** Recent sound used to notice the end of a letter. */
const TAIL = 3 * RATE
/** A gap this many dits long ends a letter. */
export const LETTER_ENDS = 2

/** Seconds since the last tone ended, and since the letter it belongs to began. */
export function lastLetter(audio: Float32Array, hz: number, dit: number): { quiet: number; age: number } {
  const levels = envelope(audio.subarray(audio.length - TAIL), hz)
  const peak = levels.reduce((a, x) => Math.max(a, x), 0)
  let end = -1
  let start = 0
  for (let f = levels.length - 1; f >= 0; f--) {
    if (levels[f] > peak * 0.4) {
      if (end < 0) end = f
      start = f
    } else if (end >= 0 && (start - f) * FRAME > LETTER_ENDS * dit) break
  }
  return { quiet: (levels.length - 1 - end) * FRAME, age: (levels.length - start) * FRAME }
}

interface Run {
  start: number
  length: number
}

/** The tones and gaps in turn, in seconds, beginning and ending with a tone. */
function runs(levels: Float32Array): Run[] {
  const peak = levels.toSorted()[Math.floor(levels.length * 0.98)]
  const blocks = Math.ceil(levels.length / NEARBY)
  const loudest = Array.from({ length: blocks }, (_, b) =>
    levels.subarray(b * NEARBY, (b + 1) * NEARBY).reduce((a, x) => Math.max(a, x), 0),
  )
  const result: (Run & { on: boolean })[] = []
  let on = false
  for (let f = 0; f < levels.length; f++) {
    const b = Math.floor(f / NEARBY)
    const near = Math.min(peak, Math.max(loudest[b], loudest[b - 1] ?? 0, loudest[b + 1] ?? 0, peak * QUIETEST))
    // Two thresholds, so noise at the edge of a tone does not split it.
    on = levels[f] > near * (on ? 0.4 : 0.55)
    const last = result.at(-1)
    if (last?.on === on) last.length += FRAME
    else result.push({ on, start: f * FRAME, length: FRAME })
  }
  const merged: Run[] = []
  let state = false
  // The first and last may be cut off by the window.
  for (const run of result.slice(1, -1)) {
    if (!merged.length && !run.on) continue
    const last = merged.at(-1)
    if (last && (run.on === state || run.length < SHORTEST)) last.length += run.length
    else {
      merged.push({ start: run.start, length: run.length })
      state = run.on
    }
  }
  if (merged.length % 2 === 0) merged.pop()
  return merged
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

export interface Pace {
  /** Speed of the characters in words per minute. */
  wpm: number
  /** The middle of each gap long enough to be between words, in seconds. */
  wordGaps: number[]
}

/**
 * How fast the characters are sent and where words end, or null if it is not clear.
 * Echo makes tones longer and gaps shorter by the same amount, so adding the two gives the true length.
 */
export function findPace(audio: Float32Array, hz: number): Pace | null {
  const found = runs(envelope(audio, hz))
  const lengths = found.map((r) => r.length)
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
  if (wpm < MIN_WPM || wpm > MAX_WPM) return null

  // Letters are 3 dits apart and words 7, or more with Farnsworth spacing, so compare with the shorter ones.
  const outer = gaps.filter((g) => g > 2 * dit).toSorted((a, b) => a - b)
  const letterGap = Math.max(3 * dit, outer[Math.floor(outer.length / 4)] ?? 0)
  const wordGaps = found
    .filter((r, i) => i % 2 === 1 && r.length > letterGap * WORD_GAP)
    .map((r) => r.start + r.length / 2)
  return { wpm, wordGaps }
}

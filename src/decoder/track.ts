import { MORSE } from '../lib/morse'
import { BIN_HZ, RATE, type Bins } from './signal'

/** Steps of the track, in samples. */
const HOP = 384
const HOP_SECONDS = HOP / RATE
/** Decibels above the noise a pitch needs to count, and the most it can count for. */
const FLOOR = 9
const CEILING = 25
/** How much better another pitch must be, in decibels times steps, before the track moves there. */
const MOVE = 130

export interface Track {
  /** The bin followed at each step. */
  bins: Int16Array
  /** When it moves to another pitch, in seconds from the start of the sound. */
  moves: number[]
}

/**
 * Follows whichever signal is being sent, as stations taking turns are rarely at quite the same pitch.
 * `near` keeps it within some Hz of a pitch.
 */
export function followTone(
  { all, count, frames, first, noise }: Bins,
  near: { hz: number; within: number } | null,
): Track {
  const from = near ? Math.max(0, Math.round((near.hz - near.within) / BIN_HZ) - first) : 0
  const to = near ? Math.min(count - 1, Math.round((near.hz + near.within) / BIN_HZ) - first) : count - 1
  const score = new Float32Array(count)
  const back = new Int16Array(count * frames)
  let best = from
  for (let f = 0; f < frames; f++) {
    const top = score[best] - MOVE
    let next = from
    for (let b = from; b <= to; b++) {
      const stay = score[b] >= top
      back[b * frames + f] = stay ? b : best
      const level = 10 * Math.log10(Math.max(all[b * frames + f], 1e-12) / noise[b])
      score[b] = Math.max(score[b], top) + Math.max(0, Math.min(CEILING, level) - FLOOR)
      if (score[b] > score[next]) next = b
    }
    best = next
  }
  const bins = new Int16Array(frames)
  const moves: number[] = []
  for (let f = frames - 1, b = best; f >= 0; f--) {
    bins[f] = first + b
    const before = back[b * frames + f]
    if (before !== b && f > 0) moves.unshift(f * HOP_SECONDS)
    b = before
  }
  return { bins, moves }
}

/** The bin at a moment, in seconds from the start of the sound. */
export const binAt = ({ bins }: Track, seconds: number) =>
  bins[Math.max(0, Math.min(bins.length - 1, Math.round(seconds / HOP_SECONDS)))]

const WINDOW = 240
const STEP = 48
const STEP_SECONDS = STEP / RATE

/** The strength and turning of the followed tone over time, which give its loudness and exact pitch. */
export function envelope(audio: Float32Array, track: Track) {
  const length = Math.max(0, Math.floor((audio.length - WINDOW) / STEP) + 1)
  const level = new Float32Array(length)
  const re = new Float32Array(length)
  const im = new Float32Array(length)
  const window = Float32Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW))
  // One period of the bin spacing, since every bin is a multiple of it.
  const period = RATE / BIN_HZ
  const wave = Float32Array.from({ length: period }, (_, i) => Math.cos((2 * Math.PI * i) / period))
  for (let f = 0; f < length; f++) {
    const start = f * STEP
    const bin = binAt(track, start / RATE)
    let a = 0
    let b = 0
    for (let i = 0; i < WINDOW; i++) {
      const phase = (bin * (start + i)) % period
      const x = audio[start + i] * window[i]
      a += x * wave[phase]
      b -= x * wave[(phase + period - period / 4) % period]
    }
    re[f] = a
    im[f] = b
    level[f] = Math.hypot(a, b)
  }
  return { level, re, im }
}

export interface Tones {
  /** When each tone starts and ends, in seconds. */
  marks: { start: number; end: number }[]
  /** Loudness and pitch of the sound between two moments, counting only tones. */
  measure: (from: number, to: number) => { hz: number; level: number }
}

/** Finds the separate tones of the followed signal. */
export function findTones(audio: Float32Array, track: Track): Tones {
  const { level, re, im } = envelope(audio, track)
  // Fading and different stations change the level, so it is judged against the loudest sound nearby.
  const block = Math.round(0.6 / STEP_SECONDS)
  const loudest = Array.from({ length: Math.ceil(level.length / block) }, (_, b) =>
    level.subarray(b * block, (b + 1) * block).reduce((a, x) => Math.max(a, x), 0),
  )
  const floor = level.toSorted()[Math.floor(level.length * 0.3)] * 3
  const marks: { start: number; end: number }[] = []
  let on = false
  for (let f = 0; f < level.length; f++) {
    const b = Math.floor(f / block)
    const near = Math.max(floor / 0.45, loudest[b], (loudest[b - 1] ?? 0) * 0.7, (loudest[b + 1] ?? 0) * 0.7)
    const now: boolean = level[f] > near * (on ? 0.4 : 0.55)
    // The window spreads each edge evenly, so its middle marks the time.
    const time = f * STEP_SECONDS + WINDOW / 2 / RATE
    if (now && !on) marks.push({ start: time, end: time })
    else if (!now && on) marks[marks.length - 1].end = time
    on = now
  }
  if (on) marks[marks.length - 1].end = level.length * STEP_SECONDS
  const measure = (from: number, to: number) => {
    const first = Math.max(0, Math.round((from - WINDOW / 2 / RATE) / STEP_SECONDS) + 1)
    const last = Math.min(level.length - 1, Math.round((to - WINDOW / 2 / RATE) / STEP_SECONDS) - 1)
    let a = 0
    let b = 0
    let sum = 0
    let count = 0
    for (let f = first; f <= last; f++) {
      sum += level[f]
      count++
      if (f === first) continue
      // How far the tone turns against the bin shows how far its pitch is from it.
      a += re[f] * re[f - 1] + im[f] * im[f - 1]
      b += im[f] * re[f - 1] - re[f] * im[f - 1]
    }
    const offset = Math.atan2(b, a) / (2 * Math.PI * STEP_SECONDS)
    return {
      hz: binAt(track, (from + to) / 2) * BIN_HZ + offset,
      level: 20 * Math.log10(Math.max(sum / Math.max(count, 1), 1e-6)),
    }
  }
  return { marks: marks.filter((m) => m.end - m.start >= 0.012), measure }
}

export interface Measured {
  /** Seconds of silence before the letter. */
  gap: number
  hz: number
  /** Decibels. */
  level: number
  /** Length of a dit in seconds. */
  dit: number
  start: number
  end: number
}

/** Finds the tones that make up a letter read at about `time`, or null if they do not fit it. */
export function measureLetter(char: string, time: number, { marks, measure }: Tones): Measured | null {
  const code = MORSE[char]
  if (!code) return null
  const units = [...code].reduce((sum, x) => sum + (x === '-' ? 4 : 2), -1)
  let best: Measured | null = null
  let error = 0.35
  for (let last = 0; last < marks.length; last++) {
    const first = last - code.length + 1
    if (first < 0 || Math.abs(marks[last].end - time) > 0.6) continue
    const start = marks[first].start
    const end = marks[last].end
    const dit = (end - start) / units
    if (dit < 0.02 || dit > 0.3) continue
    let off = 0
    for (let i = 0; i < code.length; i++) {
      const m = marks[first + i]
      const long = (m.end - m.start) / dit
      off = Math.max(off, Math.abs(Math.log2(long / (code[i] === '-' ? 3 : 1))) / 3)
      if (i && m.start - marks[first + i - 1].end > dit * 2.2) off = 1
    }
    // The nearer in time the better.
    off += Math.abs(end - time) * 0.4
    if (off >= error) continue
    error = off
    best = { ...measure(start, end), dit, start, end, gap: first ? start - marks[first - 1].end : 10 }
  }
  return best
}

/** How far a tone or gap may be from its proper length, in doublings. */
const LOOSE = 0.6

/**
 * Finds the break between sentences that a letter read at about `time` belongs to. The model knows neither -...- nor
 * -....- and reads them as other letters.
 */
export function findBreak(time: number, { marks, measure }: Tones): Measured | null {
  const near = (length: number, dits: number) => Math.abs(Math.log2(length / dits)) < LOOSE
  for (const count of [6, 5]) {
    for (let first = 0; first + count <= marks.length; first++) {
      const own = marks.slice(first, first + count)
      const start = own[0].start
      const end = own[count - 1].end
      const dit = (end - start) / (2 * count + 3)
      if (dit < 0.02 || dit > 0.3) continue
      // A letter can be read late, but not after the next one has begun.
      const next = marks[first + count]?.start ?? Infinity
      if (time < start + dit * 2 || time > Math.max(end + dit * 2, Math.min(end + dit * 6, next - dit / 2))) continue
      const shaped = own.every(
        (m, i) =>
          near((m.end - m.start) / dit, i && i < count - 1 ? 1 : 3) &&
          (!i || near((m.start - own[i - 1].end) / dit, 1)),
      )
      const before = first ? start - marks[first - 1].end : 10
      if (shaped && before > dit * 2 && next - end > dit * 2)
        return { ...measure(start, end), dit, start, end, gap: before }
    }
  }
  return null
}

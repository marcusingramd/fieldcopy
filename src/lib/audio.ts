import { MORSE, signals } from './morse'
import { Tone, type ToneType } from './tone'

export interface AudioSettings {
  /** Speed of each character. */
  wpm: number
  /** Overall speed once the gaps between characters are stretched. */
  effectiveWpm: number
  pitch: number
  tone: ToneType
  /** 0–100 */
  volume: number
  /** Signals are shown instead of played. */
  silent: boolean
}

const LEAD_IN = 0.05

let ctx: AudioContext | null = null
let current: Tone | null = null
/** Stations sending at the same time. */
let several: Tone[] = []

let capturing = false

/** Tells iOS how sound is used. Without "playback" it mutes Web Audio when the ring switch is off, but that blocks the microphone. */
export function setCapturing(on: boolean) {
  capturing = on
  const session = (navigator as { audioSession?: { type: string } }).audioSession
  if (session) session.type = capturing ? 'play-and-record' : 'playback'
}

function context(): AudioContext {
  if (!ctx) {
    // Not while the decoder listens in the background, as that would cut it off.
    setCapturing(capturing)
    ctx = new AudioContext({ latencyHint: 'interactive' })
  }
  if (ctx.state !== 'running') void ctx.resume()
  return ctx
}

const loudness = ({ volume }: AudioSettings) => (volume / 100) ** 2 * 0.8

/** Starts the audio engine during a click, so the first keyed tone is not late. */
export const wake = () => void context()

const createTone = (settings: AudioSettings, onEnd?: () => void) =>
  new Tone(context(), settings.tone, settings.pitch, loudness(settings), onEnd)

let sidetone: Tone | null = null

/** Sounds the key at once, for a set time or until `sidetoneOff`. */
export function sidetoneOn(settings: AudioSettings, seconds?: number) {
  sidetoneOff()
  if (settings.silent) return
  const now = context().currentTime
  sidetone = createTone(settings)
  sidetone.on(now)
  if (seconds) {
    sidetone.off(now + seconds)
    sidetone.end(now + seconds + 0.02)
  }
}

export function sidetoneOff() {
  sidetone?.cut()
  sidetone = null
}

export function stop() {
  const playing = current
  current = null
  playing?.cut()
  const all = several
  several = []
  for (const tone of all) tone.cut()
}

/** Seconds on the clock that `sendCode` uses. */
export const clock = (settings: AudioSettings) => (settings.silent ? performance.now() / 1000 : context().currentTime)

/** Schedules one character at a set time. Returns when it ends and a way to cut it short. */
export function sendCode(code: string, at: number, dit: number, settings: AudioSettings) {
  const tone = settings.silent ? null : createTone(settings)
  let t = at
  let end = at
  for (const symbol of code) {
    end = t + (symbol === '-' ? 3 : 1) * dit
    tone?.on(t)
    tone?.off(end)
    t = end + dit
  }
  tone?.end(end + 0.05)
  return { end, cut: () => tone?.cut() }
}

/** Seconds of silence between characters and between words. */
function gaps({ wpm, effectiveWpm }: AudioSettings) {
  if (effectiveWpm >= wpm) return { char: 3.6 / wpm, word: 8.4 / wpm }
  // Farnsworth timing (ARRL): stretch only the gaps between characters and words.
  const extra = (60 * wpm - 37.2 * effectiveWpm) / (effectiveWpm * wpm)
  return { char: (3 * extra) / 19, word: (7 * extra) / 19 }
}

/** Seconds one character or word takes to play. */
export function duration(word: string, settings: AudioSettings): number {
  const units = [...word].reduce((sum, c) => [...MORSE[c]].reduce((n, x) => n + (x === '-' ? 4 : 2), sum - 1), 0)
  return (units * 1.2) / settings.wpm + (word.length - 1) * gaps(settings).char
}

/** Plans the tones of a text from `start` on, and returns when the last one ends. */
function schedule(tone: Tone, text: string, settings: AudioSettings, start: number): number {
  const dit = 1.2 / settings.wpm
  const gap = gaps(settings)
  let t = start
  let end = t
  for (const word of text.toUpperCase().trim().split(/\s+/)) {
    for (const code of signals(word)) {
      for (const symbol of code) {
        const length = symbol === '-' ? 3 * dit : dit
        tone.on(t)
        tone.off(t + length)
        end = t + length
        t = end + dit
      }
      t = end + gap.char
    }
    t = end + gap.word
  }
  return end
}

export interface Part {
  text: string
  settings: AudioSettings
  /** Seconds to wait before it. */
  after: number
}

/** Plays several stations at once, replacing anything already playing. `onEnd` is not called if interrupted. */
export function playTogether(parts: Part[], onEnd: () => void) {
  stop()
  const ac = context()
  let left = parts.length
  const tones = parts.map(({ text, settings, after }) => {
    const tone = createTone(settings, () => {
      if (several !== tones || --left) return
      several = []
      onEnd()
    })
    const end = schedule(tone, text, settings, ac.currentTime + LEAD_IN + after)
    tone.end(end + 0.05)
    return tone
  })
  several = tones
}

/** Plays text as Morse, replacing anything already playing. `onEnd` is not called if interrupted. */
export function play(text: string, settings: AudioSettings, onEnd?: () => void) {
  stop()
  if (settings.silent) return
  const ac = context()
  const tone = createTone(settings, () => {
    if (current !== tone) return
    current = null
    onEnd?.()
  })
  current = tone
  const end = schedule(tone, text, settings, ac.currentTime + LEAD_IN)
  tone.end(end + 0.05)
}

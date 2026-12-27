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

/** Tells iOS how sound is used. Without "playback" it mutes Web Audio when the ring switch is off, but that blocks the microphone. */
export function setCapturing(capturing: boolean) {
  const session = (navigator as { audioSession?: { type: string } }).audioSession
  if (session) session.type = capturing ? 'play-and-record' : 'playback'
}

function context(): AudioContext {
  if (!ctx) {
    setCapturing(false)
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
}

/** Seconds one character takes to play. */
export function duration(char: string, { wpm }: AudioSettings): number {
  const units = [...MORSE[char]].reduce((sum, c) => sum + (c === '-' ? 4 : 2), -1)
  return (units * 1.2) / wpm
}

/** Plays text as Morse, replacing anything already playing. `onEnd` is not called if interrupted. */
export function play(text: string, settings: AudioSettings, onEnd?: () => void) {
  stop()
  if (settings.silent) return
  const ac = context()
  const dit = 1.2 / settings.wpm
  // Farnsworth timing (ARRL): stretch only the gaps between characters and words.
  const eff = Math.min(settings.effectiveWpm, settings.wpm)
  const extra = (60 * settings.wpm - 37.2 * eff) / (eff * settings.wpm)
  const charGap = eff < settings.wpm ? (3 * extra) / 19 : 3 * dit
  const wordGap = eff < settings.wpm ? (7 * extra) / 19 : 7 * dit

  const tone = createTone(settings, () => {
    if (current !== tone) return
    current = null
    onEnd?.()
  })
  current = tone
  let t = ac.currentTime + LEAD_IN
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
      t = end + charGap
    }
    t = end + wordGap
  }

  tone.end(end + 0.05)
}

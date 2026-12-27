import { MORSE } from './morse'

export interface AudioSettings {
  /** Speed of each character. */
  wpm: number
  /** Overall speed once the gaps between characters are stretched. */
  effectiveWpm: number
  pitch: number
  /** 0–100 */
  volume: number
  /** Signals are shown instead of played. */
  silent: boolean
}

const RAMP = 0.005
const LEAD_IN = 0.05

let ctx: AudioContext | null = null
let current: { osc: OscillatorNode; gain: GainNode } | null = null

function context(): AudioContext {
  if (!ctx) {
    // Without this, iOS mutes Web Audio when the ring switch is off.
    const session = (navigator as { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'playback'
    ctx = new AudioContext({ latencyHint: 'interactive' })
  }
  if (ctx.state !== 'running') void ctx.resume()
  return ctx
}

const loudness = ({ volume }: AudioSettings) => (volume / 100) ** 2 * 0.8

/** Starts the audio engine during a click, so the first keyed tone is not late. */
export const wake = () => void context()

let sidetone: { osc: OscillatorNode; gain: GainNode } | null = null

/** Sounds the key at once, for a set time or until `sidetoneOff`. */
export function sidetoneOn(settings: AudioSettings, seconds?: number) {
  sidetoneOff()
  if (settings.silent) return
  const ac = context()
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  const now = ac.currentTime
  const level = loudness(settings)
  osc.frequency.value = settings.pitch
  gain.gain.setValueAtTime(0, now)
  gain.gain.linearRampToValueAtTime(level, now + RAMP)
  osc.connect(gain).connect(ac.destination)
  osc.onended = () => {
    osc.disconnect()
    gain.disconnect()
  }
  osc.start(now)
  if (seconds) {
    gain.gain.setValueAtTime(level, now + seconds - RAMP)
    gain.gain.linearRampToValueAtTime(0, now + seconds)
    osc.stop(now + seconds + 0.02)
  }
  sidetone = { osc, gain }
}

export function sidetoneOff() {
  if (!sidetone || !ctx) return
  const now = ctx.currentTime
  sidetone.gain.gain.cancelScheduledValues(now)
  sidetone.gain.gain.setTargetAtTime(0, now, RAMP / 2)
  sidetone.osc.stop(now + 0.05)
  sidetone = null
}

export function stop() {
  if (!current || !ctx) return
  const { osc, gain } = current
  const now = ctx.currentTime
  gain.gain.cancelScheduledValues(now)
  gain.gain.setTargetAtTime(0, now, RAMP / 2)
  osc.stop(now + 0.05)
  current = null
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

  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.frequency.value = settings.pitch
  gain.gain.value = 0
  osc.connect(gain).connect(ac.destination)

  const level = loudness(settings)
  let t = ac.currentTime + LEAD_IN
  let end = t
  for (const word of text.toUpperCase().trim().split(/\s+/)) {
    for (const char of word) {
      const code = MORSE[char]
      if (!code) continue
      for (const symbol of code) {
        const length = symbol === '-' ? 3 * dit : dit
        gain.gain.setValueAtTime(0, t)
        gain.gain.linearRampToValueAtTime(level, t + RAMP)
        gain.gain.setValueAtTime(level, t + length - RAMP)
        gain.gain.linearRampToValueAtTime(0, t + length)
        end = t + length
        t = end + dit
      }
      t = end + charGap
    }
    t = end + wordGap
  }

  const playback = { osc, gain }
  current = playback
  osc.onended = () => {
    osc.disconnect()
    gain.disconnect()
    if (current === playback) {
      current = null
      onEnd?.()
    }
  }
  osc.start()
  osc.stop(end + 0.05)
}

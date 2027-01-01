import type { BestSpeed } from './points'
import { useSyncExternalStore } from 'react'
import type { AudioSettings } from './audio'
import type { Mode } from './levels'
import { CODE_IDS } from './codes'
import { MORSE } from './morse'
import { COLORS, type Color } from '../ui/theme'
import { TONES, type ToneType } from './tone'

export interface KeyBinding {
  /** KeyboardEvent.code, so it follows the physical key. */
  code: string
  label: string
}

export interface KeyingSettings {
  /** False until the keys have been set up once. */
  configured: boolean
  type: 'straight' | 'paddles'
  straight: KeyBinding
  dit: KeyBinding
  dah: KeyBinding
  wpm: number
  /** In dits. The textbook length is 3. */
  dahLength: number
}

export type DecoderMode = 'fast' | 'accurate' | 'conversation'

export interface DecoderSettings {
  mode: DecoderMode
  source: 'microphone' | 'shared'
  /** Audio input id, or empty for the default. */
  input: string
  /** 1–10 */
  sensitivity: number
  noise: 'off' | 'light' | 'strong'
  /** Pitch to listen to, or null to follow the strongest. */
  hz: number | null
  /** In conversation mode, how far from that pitch the other stations may be. */
  within: number
  /** Whether a conversation is shown with its abbreviations written out. */
  plain: boolean
}

export interface ShackSettings {
  /** A locator or callsign, or empty until it is entered. */
  station: string
  units: 'km' | 'miles'
  source: 'dx' | 'pota' | 'sota'
  /** Such as 40 m, or empty for all of them. */
  band: string
  /** Leaves out spots in other modes. */
  morse: boolean
  /** Whether the map shows how far a band reaches, and which. */
  reach: boolean
  reachBand: string
  /** What the forecasts are for. */
  mode: 'morse' | 'voice' | 'ft8'
  watts: number
  /** The antenna's gain in dBi. */
  gain: number
}

/** What a new contact in the log starts with. */
export interface LogSettings {
  /** The user's own callsign, or empty. */
  call: string
  frequency: string
  mode: string
}

export interface Settings extends AudioSettings {
  log: LogSettings
  decoder: DecoderSettings
  shack: ShackSettings
  keying: KeyingSettings
  theme: 'system' | 'light' | 'dark'
  color: Color
}

export interface Stats {
  seen: number
  correct: number
  /** Latest answers, oldest first: 1 correct, 0 wrong. */
  recent: string
}

/** What the user knew before starting. */
/** Skipped means every letter and number in the activities, with levels opening in order. */
export type Experience = 'new' | 'alphabet' | 'skipped'

const SCORED = [
  'falling',
  'words',
  'callsigns',
  'keyedCharacters',
  'keyedWords',
  'contact',
  'contest',
  'pileup',
] as const
export type Scored = (typeof SCORED)[number]

export interface Progress {
  /** Null until they have been asked. */
  experience: Experience | null
  mode: Mode
  chars: Record<string, Stats>
  /** Prosigns, Q-codes and abbreviations. */
  codes: Record<string, Stats>
  /** Best score per level, 0–1. */
  scores: Record<Mode | 'codes', Record<number, number>>
  /** Best points in each activity. */
  points: Record<Scored, number>
  speed: BestSpeed
}

export interface Data {
  version: 1
  /** No longer shown, but kept for old backups. */
  name: string
  settings: Settings
  progress: Progress
}

const KEY = 'morse-trainer'
const NAME_LENGTH = 40

export const DEFAULT_SETTINGS: Settings = {
  wpm: 20,
  effectiveWpm: 10,
  pitch: 600,
  volume: 70,
  tone: 'clean',
  silent: false,
  keying: {
    configured: false,
    type: 'straight',
    straight: { code: 'Space', label: 'Space' },
    dit: { code: 'BracketLeft', label: '[' },
    dah: { code: 'BracketRight', label: ']' },
    wpm: 12,
    dahLength: 2.5,
  },
  decoder: {
    mode: 'fast',
    source: 'microphone',
    input: '',
    sensitivity: 5,
    noise: 'off',
    hz: null,
    within: 300,
    plain: true,
  },
  shack: {
    station: '',
    units: /^en-(US|GB)|^my/.test(globalThis.navigator?.language ?? '') ? 'miles' : 'km',
    source: 'dx',
    band: '',
    morse: true,
    reach: true,
    reachBand: '20 m',
    mode: 'morse',
    watts: 100,
    gain: 2,
  },
  log: { call: '', frequency: '', mode: 'CW' },
  theme: 'system',
  color: 'spruce',
}

const emptyProgress = (): Progress => ({
  experience: null,
  mode: 'simple',
  chars: {},
  codes: {},
  scores: { simple: {}, koch: {}, codes: {} },
  points: { falling: 0, words: 0, callsigns: 0, keyedCharacters: 0, keyedWords: 0, contact: 0, contest: 0, pileup: 0 },
  speed: { wpm: 0, characters: 0 },
})

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback

const cleanName = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, NAME_LENGTH) : '')

function parseKeying(raw: unknown): KeyingSettings {
  const base = DEFAULT_SETTINGS.keying
  if (!isObject(raw)) return base
  const binding = (v: unknown, fallback: KeyBinding): KeyBinding =>
    isObject(v) && typeof v.code === 'string' && v.code && typeof v.label === 'string' && v.label
      ? { code: v.code.slice(0, 24), label: v.label.slice(0, 24) }
      : fallback
  const dit = binding(raw.dit, base.dit)
  const dah = binding(raw.dah, base.dah)
  const same = dit.code === dah.code
  return {
    configured: raw.configured === true,
    type: raw.type === 'paddles' ? 'paddles' : 'straight',
    straight: binding(raw.straight, base.straight),
    dit: same ? base.dit : dit,
    dah: same ? base.dah : dah,
    wpm: clamp(raw.wpm, 5, 40, base.wpm),
    dahLength: clamp(raw.dahLength, 2, 4, base.dahLength),
  }
}

function parseDecoder(raw: unknown): DecoderSettings {
  const base = DEFAULT_SETTINGS.decoder
  if (!isObject(raw)) return base
  return {
    mode: raw.mode === 'accurate' || raw.mode === 'conversation' ? raw.mode : 'fast',
    source: raw.source === 'shared' ? 'shared' : 'microphone',
    input: typeof raw.input === 'string' ? raw.input.slice(0, 200) : '',
    sensitivity: Math.round(clamp(raw.sensitivity, 1, 10, base.sensitivity)),
    noise: raw.noise === 'light' || raw.noise === 'strong' ? raw.noise : 'off',
    hz: typeof raw.hz === 'number' ? clamp(raw.hz, 200, 2800, 600) : null,
    within: clamp(raw.within, 50, 1500, 300),
    plain: raw.plain !== false,
  }
}

function parseShack(raw: unknown): ShackSettings {
  const base = DEFAULT_SETTINGS.shack
  if (!isObject(raw)) return base
  return {
    station: typeof raw.station === 'string' ? raw.station.slice(0, 20) : '',
    units: raw.units === 'km' || raw.units === 'miles' ? raw.units : base.units,
    source: raw.source === 'pota' || raw.source === 'sota' ? raw.source : 'dx',
    band: typeof raw.band === 'string' ? raw.band.slice(0, 8) : '',
    morse: raw.morse !== false,
    reach: raw.reach !== false,
    reachBand: typeof raw.reachBand === 'string' ? raw.reachBand.slice(0, 8) : base.reachBand,
    mode: raw.mode === 'voice' || raw.mode === 'ft8' ? raw.mode : 'morse',
    watts: clamp(raw.watts, 1, 2000, base.watts),
    gain: clamp(raw.gain, -10, 20, base.gain),
  }
}

function parseLog(raw: unknown): LogSettings {
  const base = DEFAULT_SETTINGS.log
  if (!isObject(raw)) return base
  const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v.slice(0, 20) : fallback)
  return { call: text(raw.call, ''), frequency: text(raw.frequency, ''), mode: text(raw.mode, base.mode) }
}

function parseStats(raw: unknown, valid: (id: string) => boolean): Record<string, Stats> {
  const result: Record<string, Stats> = {}
  if (!isObject(raw)) return result
  for (const [id, stats] of Object.entries(raw)) {
    if (!valid(id) || !isObject(stats)) continue
    const seen = Math.round(clamp(stats.seen, 0, 1e9, 0))
    result[id] = {
      seen,
      correct: Math.round(clamp(stats.correct, 0, seen, 0)),
      recent: typeof stats.recent === 'string' ? stats.recent.replace(/[^01]/g, '').slice(-10) : '',
    }
  }
  return result
}

/** Rebuilds data field by field, so a damaged or edited file cannot break the app. */
function parse(raw: unknown): Data {
  if (!isObject(raw) || raw.version !== 1 || !isObject(raw.progress)) throw new Error('Not a Fieldcopy backup')
  const s = isObject(raw.settings) ? raw.settings : {}
  const p = raw.progress
  const progress = emptyProgress()
  if (p.mode === 'koch') progress.mode = 'koch'
  progress.chars = parseStats(p.chars, (id) => id in MORSE)
  progress.codes = parseStats(p.codes, (id) => CODE_IDS.has(id))
  if (p.experience === 'new' || p.experience === 'alphabet' || p.experience === 'skipped')
    progress.experience = p.experience
  // Saved before the question was added.
  else if (p.experience === undefined && (Object.keys(progress.chars).length || Object.keys(progress.codes).length))
    progress.experience = 'new'
  if (isObject(p.scores)) {
    for (const mode of ['simple', 'koch', 'codes'] as const) {
      const scores = p.scores[mode]
      if (!isObject(scores)) continue
      for (const [level, score] of Object.entries(scores)) {
        if (/^\d{1,2}$/.test(level)) progress.scores[mode][Number(level)] = clamp(score, 0, 1, 0)
      }
    }
  }
  if (isObject(p.points)) {
    for (const id of SCORED) progress.points[id] = Math.round(clamp(p.points[id], 0, 1e6, 0))
  }
  // Older data has the speed among scores that were not in points, which are dropped.
  const speed = isObject(p.speed) ? p.speed : { wpm: isObject(p.best) ? p.best.speed : 0 }
  progress.speed = {
    wpm: Math.round(clamp(speed.wpm, 0, 40, 0)),
    characters: Math.round(clamp(speed.characters, 0, 99, 0)),
  }
  return {
    version: 1,
    name: cleanName(raw.name),
    settings: {
      wpm: clamp(s.wpm, 10, 40, DEFAULT_SETTINGS.wpm),
      effectiveWpm: clamp(s.effectiveWpm, 5, 40, DEFAULT_SETTINGS.effectiveWpm),
      pitch: clamp(s.pitch, 300, 1000, DEFAULT_SETTINGS.pitch),
      volume: clamp(s.volume, 0, 100, DEFAULT_SETTINGS.volume),
      tone: typeof s.tone === 'string' && Object.hasOwn(TONES, s.tone) ? (s.tone as ToneType) : 'clean',
      silent: s.silent === true,
      keying: parseKeying(s.keying),
      decoder: parseDecoder(s.decoder),
      shack: parseShack(s.shack),
      log: parseLog(s.log),
      theme: s.theme === 'light' || s.theme === 'dark' ? s.theme : 'system',
      color: typeof s.color === 'string' && Object.hasOwn(COLORS, s.color) ? (s.color as Color) : 'spruce',
    },
    progress,
  }
}

function load(): Data {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved) return parse(JSON.parse(saved))
  } catch {
    // Unreadable or blocked storage: start fresh.
  }
  return { version: 1, name: '', settings: DEFAULT_SETTINGS, progress: emptyProgress() }
}

let data = load()
const listeners = new Set<() => void>()

function set(next: Data) {
  data = next
  try {
    localStorage.setItem(KEY, JSON.stringify(data))
  } catch {
    // Storage blocked or full: keep going in memory.
  }
  listeners.forEach((l) => l())
}

// Keep other open tabs in step.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return
  data = load()
  listeners.forEach((l) => l())
})

export const getData = () => data

export function useData(): Data {
  return useSyncExternalStore((l) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }, getData)
}

export const updateSettings = (patch: Partial<Settings>) => set({ ...data, settings: { ...data.settings, ...patch } })

export const updateProgress = (fn: (p: Progress) => Progress) => set({ ...data, progress: fn(data.progress) })

export const resetProgress = () => set({ ...data, progress: emptyProgress() })

/** Takes over the progress and the settings of a backup, or the one that it has. */
export const importData = (raw: Record<string, unknown>) => {
  const { progress, settings } = parse({ ...raw, progress: raw.progress ?? {} })
  set({ ...data, progress: raw.progress ? progress : data.progress, settings: raw.settings ? settings : data.settings })
}

/** Saves the points of a round if they are the best so far. */
export const recordPoints = (id: Scored, points: number) =>
  updateProgress((p) => ({ ...p, points: { ...p.points, [id]: Math.max(p.points[id], Math.round(points)) } }))

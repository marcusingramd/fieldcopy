/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import type { DecoderMode, DecoderSettings } from '../lib/store'
import { MODELS, type ModelFile } from './models'
import { LETTER_ENDS, findPace, lastLetter } from './speed'
import { RATE, STEP, findTone, spectrogram, type Tone } from './signal'

export interface Engine {
  /** ONNX Runtime version. */
  version: string
  threads: number
  /** Seconds to prepare the model, after downloading. */
  started: number
  /** Seconds of sound read at a time. */
  window: number
  /** Time steps and pitches the model reads. */
  input: [number, number]
}

/** Details of the latest reading. */
export interface DecoderStats {
  hz: number | null
  wpm: number | null
  above: number
  needed: number
  /** Loudness in decibels, where 0 is the loudest possible. */
  level: number
  /** Milliseconds a reading takes. */
  took: number
  /** Readings per second. */
  rate: number
  /** Seconds until a letter is final. */
  settle: number
  /** The latest characters and how sure the model is of each, 0–1. */
  letters: { char: string; sure: number }[]
}

export type FromWorker =
  /** 0–1 */
  | { type: 'progress'; progress: number }
  /** `slow` if this device can barely keep up. */
  | { type: 'ready'; slow: boolean; engine: Engine }
  | { type: 'stats'; stats: DecoderStats }
  | { type: 'failed' }
  /** `text` is final. `pending` may still change as more is heard. */
  | { type: 'result'; text: string; pending: string; hz: number | null; wpm: number | null }

export type ToWorker =
  | { type: 'load'; mode: DecoderMode }
  | { type: 'audio'; samples: Float32Array }
  | { type: 'settings'; settings: DecoderSettings }
  | { type: 'reset' }

const VOCABULARY = ',./0123456789?ABCDEFGHIJKLMNOPQRSTUVWXYZ '
const BLANK = VOCABULARY.length

/** The longest silence or fade a signal can have before it counts as over. */
const RECENT_SECONDS = 12
const MODES = {
  fast: {
    /** Seconds of sound read at a time. */
    window: 12,
    /** Characters this close to the end may still change. */
    settle: { min: 1, max: 2.5, dits: 12 },
    /** Unsure characters wait this long for more context. */
    wait: 5,
    /** Sound older than this is not read again, because characters get cut off as they leave the window. */
    oldest: 8,
    /** Seconds between readings. */
    every: 0.5,
    /** Dits that must follow a letter before its reading can outlast later ones. */
    context: 4,
  },
  accurate: { window: 24, settle: { min: 6, max: 6, dits: 0 }, wait: 10, oldest: 16, every: 1, context: Infinity },
}
const SLOW_SECONDS = 1.5
/** Until the speed is known. */
const EVERY_AT_FIRST = 0.2
/** The share of the time that may be spent decoding, for slow devices. */
const LOAD = 0.6
/** Dits after a tone at which to decode again, so a letter shows as soon as it ends. */
const CHECKS = [2, 3.5]
const SURE = 0.65
/** Speed readings to take the middle of, so an odd one does not show. */
const STEADY = 5
/** The same character can move a little between runs. */
const SHIFT_SECONDS = 0.12

const post = (message: FromWorker) => postMessage(message)

ort.env.wasm.numThreads = 1

let mode: DecoderMode = 'fast'
let session: ort.InferenceSession | null = null

/** Fetches a file, reporting each part as it arrives. */
async function download({ url }: ModelFile, onBytes: (count: number) => void): Promise<Uint8Array> {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`)
  const parts: Uint8Array[] = []
  let size = 0
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    size += value.length
    onBytes(value.length)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

async function load() {
  const { files } = MODELS[mode]
  const total = files.reduce((sum, f) => sum + f.bytes, 0)
  let loaded = 0
  let reported = 0
  const [model, runtime] = await Promise.all(
    files.map((f) =>
      download(f, (count) => {
        loaded += count
        const progress = Math.min(1, loaded / total)
        if (progress - reported < 0.01) return
        reported = progress
        post({ type: 'progress', progress })
      }),
    ),
  )
  post({ type: 'progress', progress: 1 })
  const starting = performance.now()
  ort.env.wasm.wasmBinary = runtime
  const created = await ort.InferenceSession.create(model)
  audio = new Float32Array(MODES[mode].window * RATE)
  // The first run is slower, and shows how fast this device is.
  await infer(created, audio, 600)
  const began = performance.now()
  await infer(created, audio, 600)
  took = (performance.now() - began) / 1000
  session = created
  const { dims } = spectrogram(audio, 600, 0, mode === 'accurate')
  const engine: Engine = {
    version: ort.env.versions.web ?? ort.env.versions.common,
    threads: ort.env.wasm.numThreads ?? 1,
    started: (performance.now() - starting) / 1000,
    window: MODES[mode].window,
    input: [dims[2], dims[3]],
  }
  post({ type: 'ready', slow: took > SLOW_SECONDS, engine })
}

/** The model's output for one pitch. */
async function infer(model: ort.InferenceSession, input: Float32Array, hz: number): Promise<ort.Tensor> {
  const { data, dims } = spectrogram(input, hz, REDUCTION[settings.noise], mode === 'accurate')
  const results = await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', data, dims) })
  return results[model.outputNames[0]]
}

let audio = new Float32Array(MODES.fast.window * RATE)
/** Samples heard in total. */
let heard = 0
let decodedAt = 0
/** Time up to which characters are final. */
let settled = 0
/** Characters shown but not final. */
let waiting = ''
/** The last run's readings, timed from the start of listening. */
let earlier: Character[] = []
/** The latest speed readings, one per run. */
let speeds: number[] = []
/** The pitch of the last run. */
let pitch: number | null = null
let busy = false
let generation = 0
/** Seconds the last run took. */
let took = 0
/** The last final character, to tell whether a word ended after it. */
let final: Character | null = null
/** The latest final characters. */
let finals: Character[] = []
/** When the latest runs began, in seconds of sound. */
let runs: number[] = []
let tone: Tone | null = null

const LETTERS_SHOWN = 12
const RUNS_COUNTED = 10

function stats(): DecoderStats {
  const recent = audio.subarray(audio.length - RATE / 2)
  const loudness = Math.sqrt(recent.reduce((sum, x) => sum + x * x, 0) / recent.length)
  return {
    hz: pitch,
    wpm: steadySpeed(),
    above: tone?.above ?? 0,
    needed: tone?.needed ?? 0,
    level: 20 * Math.log10(Math.max(loudness, 1e-5)),
    took: took * 1000,
    rate: runs.length < 2 ? 0 : (runs.length - 1) / (runs[runs.length - 1] - runs[0]),
    settle: settleSeconds(),
    letters: [...finals, ...(pitch === null ? [] : earlier.filter((c) => c.time > settled))]
      .filter((c) => c.char !== ' ')
      .slice(-LETTERS_SHOWN)
      .map(({ char, sure }) => ({ char, sure })),
  }
}

let settings: DecoderSettings = {
  mode: 'fast',
  source: 'microphone',
  input: '',
  sensitivity: 5,
  noise: 'off',
  hz: null,
}

const REDUCTION = { off: 0, light: 0.6, strong: 1 }
/** Below the middle setting, letters the model is unsure of are left out. */
const minSure = (sensitivity: number) => Math.max(0, 5 - sensitivity) * 0.2

function push(samples: Float32Array) {
  audio.copyWithin(0, samples.length)
  audio.set(samples, audio.length - samples.length)
  heard += samples.length
}

/** Needs two readings before it shows anything. */
const steadySpeed = () =>
  speeds.length < 2 ? null : Math.round(speeds.toSorted((a, b) => a - b)[Math.floor(speeds.length / 2)])

/** Whether a letter has ended, or its reading is worth another look, since the last run. */
function letterEnded(since: number): boolean {
  const wpm = steadySpeed()
  if (wpm === null || pitch === null) return false
  const dit = 1.2 / wpm
  const { quiet, age } = lastLetter(audio, pitch, dit)
  // The next letter may already have begun.
  if (quiet < LETTER_ENDS * dit && since > age + dit) return true
  return CHECKS.some((dits) => quiet >= dits * dit && quiet - since < dits * dit)
}

const settleSeconds = () => {
  const { min, max, dits } = MODES[mode].settle
  const wpm = steadySpeed()
  return wpm === null ? max : Math.min(max, Math.max(min, (dits * 1.2) / wpm))
}

interface Character {
  char: string
  time: number
  /** The model's confidence, 0–1. */
  sure: number
  /** Seconds of sound heard after it. */
  after?: number
}

/** Best class per step, with repeats merged. */
function characters(output: ort.Tensor): Character[] {
  const [, steps, classes] = output.dims
  const scores = output.data as Float32Array
  const result: Character[] = []
  let previous = BLANK
  for (let t = 0; t < steps; t++) {
    let best = 0
    for (let c = 1; c < classes; c++) if (scores[t * classes + c] > scores[t * classes + best]) best = c
    if (best !== BLANK) {
      let sum = 0
      for (let c = 0; c < classes; c++) sum += Math.exp(scores[t * classes + c] - scores[t * classes + best])
      const sure = 1 / sum
      const last = result.at(-1)
      if (best !== previous) result.push({ char: VOCABULARY[best], time: t * STEP, sure })
      else if (last) last.sure = Math.max(last.sure, sure)
    }
    previous = best
  }
  return result
}

async function run() {
  if (!session) return
  const { window, wait, oldest, context } = MODES[mode]
  const turn = generation
  const now = heard / RATE
  const input = audio.slice()
  const recent = input.subarray(input.length - RECENT_SECONDS * RATE)
  settled = Math.max(settled, now - oldest)
  tone = findTone(recent, settings.sensitivity, settings.hz)
  const { hz } = tone
  pitch = hz
  if (hz === null) {
    // The signal has ended, so nothing more will change what was left.
    const rest = waiting
    waiting = ''
    speeds = []
    if (rest) {
      finals = [...finals, ...earlier.filter((c) => c.time > settled)].slice(-LETTERS_SHOWN * 2)
      settled = now
    }
    return post({ type: 'result', text: rest, pending: '', hz: null, wpm: null })
  }
  const output = await infer(session, input, hz)
  if (turn !== generation) return
  const pace = findPace(recent, hz)
  if (pace) speeds = [...speeds, pace.wpm].slice(-STEADY)
  const settle = settleSeconds()
  const start = now - window
  const recentStart = now - RECENT_SECONDS
  let text = ''
  let pending = ''
  let holding = false
  const readings: Character[] = []
  const wpm = steadySpeed()
  const dit = wpm === null ? null : 1.2 / wpm
  // A letter still being sent would show as a wrong one.
  const letter = dit === null ? null : lastLetter(recent, hz, dit)
  const unfinished = letter && dit && letter.quiet < LETTER_ENDS * dit * 0.9 ? now - letter.age : Infinity
  let previous = final
  for (const read of characters(output)) {
    const at = start + read.time
    if (at <= settled + SHIFT_SECONDS) continue
    // Keep the surest reading, since each one gets worse as the signal leaves the window.
    const before = earlier.find((c) => Math.abs(c.time - at) <= SHIFT_SECONDS)
    if (at >= unfinished) break
    const kept = before && before.sure > read.sure && (before.after ?? 0) >= context * (dit ?? 0.1) ? before : read
    const { char, sure } = kept
    readings.push({ char, sure, time: at, after: kept === before ? before.after : now - at })
    // The model sometimes misses the space between words, mostly in fast Morse.
    const from = previous?.time
    const spaced = previous?.char === ' ' || char === ' '
    const gap =
      from !== undefined && !spaced && pace?.wordGaps.some((g) => recentStart + g > from && recentStart + g < at)
    const shown = gap ? ' ' + char : char
    previous = { char, sure, time: at }
    const age = now - at
    // Once one character has to wait, so do those after it.
    if (!holding && age >= (sure >= SURE ? settle : wait)) {
      if (sure >= minSure(settings.sensitivity)) text += shown
      settled = at
      final = previous
      finals = [...finals, final].slice(-LETTERS_SHOWN * 2)
    } else {
      holding = true
      if (sure >= minSure(settings.sensitivity)) pending += shown
    }
  }
  waiting = pending
  earlier = readings
  post({ type: 'result', text, pending, hz, wpm })
}

onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'settings') {
    // Readings at another pitch belong to another signal.
    if (data.settings.hz !== settings.hz) {
      earlier = []
      speeds = []
      waiting = ''
      final = null
      if (heard) post({ type: 'result', text: ' ', pending: '', hz: null, wpm: null })
    }
    settings = data.settings
    return
  }
  if (data.type === 'reset') {
    generation++
    audio.fill(0)
    heard = decodedAt = settled = 0
    waiting = ''
    earlier = []
    speeds = []
    final = null
    finals = []
    runs = []
    return
  }
  if (data.type === 'load') {
    mode = data.mode
    load().catch(() => post({ type: 'failed' }))
    return
  }
  push(data.samples)
  const since = (heard - decodedAt) / RATE
  if (
    !session ||
    busy ||
    since < took / LOAD ||
    !(since >= (speeds.length < 2 ? EVERY_AT_FIRST : MODES[mode].every) || (mode === 'fast' && letterEnded(since)))
  )
    return
  busy = true
  decodedAt = heard
  runs = [...runs, heard / RATE].slice(-RUNS_COUNTED)
  const turn = generation
  const began = performance.now()
  run()
    .catch(() => post({ type: 'failed' }))
    .finally(() => {
      took = (performance.now() - began) / 1000
      busy = false
      if (turn === generation) post({ type: 'stats', stats: stats() })
    })
}

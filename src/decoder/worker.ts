/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import type { DecoderMode, DecoderSettings } from '../lib/store'
import { MODELS, type ModelFile } from './models'
import { NO_COPY, digit, type Copy } from './copy'
import type { Conversation } from './conversation'
import { sortLetters, type Memory } from './memory'
import { LENGTH, SIGNAL_DIMS } from './reader'
import { LETTER_ENDS, findPace, lastLetter } from './speed'
import { BIN_HZ, RATE, STEP, findTone, spectrogram, noiseOverTime, toneBins, type Noise, type Tone } from './signal'
import { binAt, findBreak, findTones, followTone, measureLetter, type Measured, type Tones, type Track } from './track'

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
  /** `copy` is final, and `ago` is how many seconds of sound came after it. `pending` may still change. */
  | { type: 'result'; copy: Copy; pending: Copy; hz: number | null; wpm: number | null; ago: number }
  /** Everything so far, sorted into who said what. */
  | { type: 'conversation'; conversation: Conversation }
  /** What a new decoder needs to go on with the conversation. */
  | { type: 'memory'; memory: Memory }

export type ToWorker =
  | { type: 'load'; mode: DecoderMode }
  | { type: 'restore'; memory: Memory }
  | { type: 'audio'; samples: Float32Array }
  | { type: 'settings'; settings: DecoderSettings }
  /** Listening has stopped. A conversation goes on from here if it starts again. */
  | { type: 'end' }
  /** Forgets everything. */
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
  /** Waits a little longer than fast, for the time it takes to tell one station's pitch from another's. */
  conversation: {
    window: 12,
    settle: { min: 2, max: 3, dits: 20 },
    wait: 5,
    oldest: 8,
    every: 0.7,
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
/** Works out who is talking, in conversation mode. */
let reader: ort.InferenceSession | null = null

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
  const parts = await Promise.all(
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
  ort.env.wasm.wasmBinary = parts[parts.length - 1]
  const created = await ort.InferenceSession.create(parts[0])
  if (mode === 'conversation') {
    reader = await ort.InferenceSession.create(parts[1])
    await understand(new BigInt64Array(LENGTH).fill(1n), new Float32Array(SIGNAL_DIMS[1] * SIGNAL_DIMS[2]))
  }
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
async function infer(
  model: ort.InferenceSession,
  input: Float32Array,
  hz: number | ((seconds: number) => number),
): Promise<ort.Tensor> {
  const { data, dims } = spectrogram(input, hz, REDUCTION[settings.noise], mode === 'accurate')
  const results = await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', data, dims) })
  return results[model.outputNames[0]]
}

async function understand(ids: BigInt64Array, signal: Float32Array) {
  const [a, b] = reader!.inputNames
  const results = await reader!.run({
    [a]: new ort.Tensor('int64', ids, [1, LENGTH]),
    [b]: new ort.Tensor('float32', signal, SIGNAL_DIMS),
  })
  const [start, label, voice] = reader!.outputNames.map((name) => results[name])
  return { start, label, voice }
}

let audio = new Float32Array(MODES.fast.window * RATE)
/** Samples heard in total. */
let heard = 0
let decodedAt = 0
/** Time up to which characters are final. */
let settled = 0
/** Characters shown but not final. */
let waiting = NO_COPY
/** The last run's readings, timed from the start of listening. */
let earlier: Character[] = []
/** The latest speed readings, one per run. */
let speeds: number[] = []
/** The pitch of the last run. */
let pitch: number | null = null
let busy = false
/** Runs that failed in a row. One is passed over. */
let failures = 0
const MOST_FAILURES = 5
let generation = 0
/** A run that took longer was held up, as when a computer sleeps, and says nothing about its speed. */
const MOST_SECONDS = 3
/** Seconds the last run took. */
let took = 0
/** The last final character, to tell whether a word ended after it. */
let final: Character | null = null
/** The latest final characters. */
let finals: Character[] = []
/** When the latest runs began, in seconds of sound. */
let runs: number[] = []
let tone: Tone | null = null

let memory: Memory = { letters: [], readings: [] }
/** When the last letter that could be measured ended, in seconds of sound. */
let lastEnd: number | null = null

/** When the last break between sentences ended, in seconds of sound. */
let breakEnd = -1

/** Adds final letters to the conversation, with what can be measured of each. */
function hear(final: Character[], start: number, tones: Tones, noise: Noise, epoch: number) {
  const { letters } = memory
  const space = (time: number) => {
    const last = letters.at(-1)
    if (last && last.char !== ' ')
      letters.push({ char: ' ', utc: epoch + time * 1000, gap: 0.2, hz: null, level: null, dit: null })
  }
  const add = (char: string, time: number, gap: number, found: Measured | null, sure: number) => {
    const last = letters.at(-1)
    if (last?.char === ' ') last.gap = Math.max(0.02, gap)
    letters.push({
      char,
      utc: Math.round(epoch + time * 1000),
      gap: Math.max(0.02, gap),
      hz: found?.hz ?? null,
      level: found && found.level - noise((found.start + found.end) / 2),
      dit: found?.dit ?? null,
      sure,
    })
  }
  for (const { char, time, sure } of final) {
    if (char === ' ') {
      space(time)
      continue
    }
    const pause = findBreak(time - start, tones)
    if (pause) {
      const end = start + pause.end
      // It can be read as several letters.
      if (Math.abs(end - breakEnd) < pause.dit * 4) continue
      const gap = lastEnd === null ? 10 : start + pause.start - lastEnd
      space(time)
      add('B', time, gap, pause, 1)
      add('T', time, pause.dit, pause, 1)
      space(time)
      breakEnd = lastEnd = end
      continue
    }
    const found = measureLetter(char, time - start, tones)
    // Without its tones, a letter's own length is not known, so the gap is a guess.
    const gap = found
      ? lastEnd === null
        ? 10
        : start + found.start - lastEnd
      : Math.min(10, (time - (lastEnd ?? -10)) * 0.5)
    lastEnd = found ? start + found.end : time
    add(char, time, gap, found, sure)
  }
}

/** Milliseconds between copies of the conversation, which a new decoder can go on from. */
const KEEP_EVERY = 10_000
let keptAt = 0

async function follow(turn: number, ended = false) {
  const conversation = await sortLetters(memory, understand)
  if (turn !== generation) return
  post({ type: 'conversation', conversation })
  if (performance.now() - keptAt < KEEP_EVERY && !ended) return
  keptAt = performance.now()
  post({ type: 'memory', memory })
}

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
  within: 300,
  plain: true,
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
  const talking = mode === 'conversation'
  let track: Track | null = null
  let noise: Noise | null = null
  if (talking) {
    // Stations are heard at slightly different pitches, so a chosen one covers those around it.
    const near = settings.hz === null ? null : { hz: settings.hz, within: settings.within }
    // The window is as long as the part searched for a tone, so one look serves both.
    const bins = toneBins(input)
    track = followTone(bins, near)
    const steps = track
    noise = noiseOverTime(bins, (seconds) => binAt(steps, seconds))
    const at = near ? binAt(steps, window) * BIN_HZ : null
    tone = findTone(recent, settings.sensitivity, at, bins)
    if (tone.hz !== null) tone = { ...tone, hz: binAt(steps, window) * BIN_HZ }
  } else tone = findTone(recent, settings.sensitivity, settings.hz)
  const { hz } = tone
  pitch = hz
  if (hz === null) {
    // The signal has ended, so nothing more will change what was left.
    const rest = waiting
    const ago = now - (earlier.at(-1)?.time ?? now)
    waiting = NO_COPY
    speeds = []
    if (rest.text) {
      if (track) {
        hear(
          earlier.filter((c) => c.time > settled && c.time <= now),
          now - window,
          findTones(input, track),
          noise!,
          Date.now() - now * 1000,
        )
        await follow(turn)
      }
      finals = [...finals, ...earlier.filter((c) => c.time > settled)].slice(-LETTERS_SHOWN * 2)
      settled = now
    }
    return post({ type: 'result', copy: rest, pending: NO_COPY, hz: null, wpm: null, ago })
  }
  const epoch = Date.now() - (heard / RATE) * 1000
  const steps = track
  const output = await infer(session, input, steps ? (seconds) => binAt(steps, seconds) : hz)
  if (turn !== generation) return
  const tones = track && findTones(input, track)
  // Each station has its own speed, so only the one now sending counts.
  const moved = Math.max(0, (track?.moves.at(-1) ?? 0) - (window - RECENT_SECONDS))
  const pace = findPace(moved > 0 ? recent.subarray(Math.floor(moved * RATE)) : recent, hz)
  if (pace) pace.wordGaps = pace.wordGaps.map((g) => g + moved)
  if (pace) speeds = [...speeds, pace.wpm].slice(-STEADY)
  const settle = settleSeconds()
  const start = now - window
  const recentStart = now - RECENT_SECONDS
  const copy = { ...NO_COPY }
  const pending = { ...NO_COPY }
  const show = (to: Copy, text: string, sure: number) => {
    to.text += text
    to.sure += digit(sure).repeat(text.length)
  }
  const settling: Character[] = []
  let holding = false
  const readings: Character[] = []
  const wpm = steadySpeed()
  const dit = wpm === null ? null : 1.2 / wpm
  // A letter still being sent would show as a wrong one.
  const letter = dit === null ? null : lastLetter(recent, hz, dit)
  const unfinished = letter && dit && letter.quiet < LETTER_ENDS * dit * 0.9 ? now - letter.age : Infinity
  let previous = final
  const from = settled
  for (const read of characters(output)) {
    const at = start + read.time
    if (at <= from + SHIFT_SECONDS) continue
    // The letters of a prosign come almost at once, so they become final together.
    const joined = previous !== final && previous !== null && at - previous.time <= SHIFT_SECONDS
    // Keep the surest reading, since each one gets worse as the signal leaves the window.
    const near = earlier.filter((c) => Math.abs(c.time - at) <= SHIFT_SECONDS)
    const before = near.find((c) => c.char === read.char) ?? (near.length === 1 && !joined ? near[0] : undefined)
    if (at >= unfinished) break
    const kept = before && before.sure > read.sure && (before.after ?? 0) >= context * (dit ?? 0.1) ? before : read
    const { char, sure } = kept
    readings.push({ char, sure, time: at, after: kept === before ? before.after : now - at })
    // The model sometimes misses the space between words, mostly in fast Morse.
    const last = previous?.time
    const spaced = previous?.char === ' ' || char === ' '
    const gap =
      last !== undefined && !spaced && pace?.wordGaps.some((g) => recentStart + g > last && recentStart + g < at)
    const shown = gap ? ' ' + char : char
    previous = { char, sure, time: at }
    const age = now - at
    // Once one character has to wait, so do those after it.
    if (!holding && (joined || age >= (sure >= SURE ? settle : wait))) {
      if (sure >= minSure(settings.sensitivity)) {
        show(copy, shown, sure)
        if (gap) settling.push({ char: ' ', time: at, sure })
        settling.push({ char, time: at, sure })
      }
      settled = at
      final = previous
      finals = [...finals, final].slice(-LETTERS_SHOWN * 2)
    } else {
      holding = true
      if (sure >= minSure(settings.sensitivity)) show(pending, shown, sure)
    }
  }
  waiting = pending
  earlier = readings
  post({ type: 'result', copy, pending, hz, wpm, ago: now - settled })
  if (tones && settling.length) {
    hear(settling, start, tones, noise!, epoch)
    await follow(turn)
  }
}

onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'settings') {
    // Readings at another pitch belong to another signal.
    if (data.settings.hz !== settings.hz) {
      earlier = []
      speeds = []
      waiting = NO_COPY
      final = null
      if (heard) post({ type: 'result', copy: { text: ' ', sure: '9' }, pending: NO_COPY, hz: null, wpm: null, ago: 0 })
    }
    settings = data.settings
    return
  }
  if (data.type === 'end' || data.type === 'reset') {
    generation++
    if (data.type === 'reset') {
      memory = { letters: [], readings: [] }
    } else if (mode === 'conversation' && pitch !== null) {
      const now = heard / RATE
      const input = audio.slice()
      const left = earlier.filter((c) => c.time > settled)
      const near = settings.hz === null ? null : { hz: settings.hz, within: settings.within }
      const bins = toneBins(input)
      const track = followTone(bins, near)
      const noise = noiseOverTime(bins, (seconds) => binAt(track, seconds))
      hear(left, now - MODES.conversation.window, findTones(input, track), noise, Date.now() - now * 1000)
      if (memory.letters.length) follow(generation, true).catch(() => {})
    }
    pitch = null
    lastEnd = null
    breakEnd = -1
    audio.fill(0)
    heard = decodedAt = settled = 0
    waiting = NO_COPY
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
  if (data.type === 'restore') {
    memory = data.memory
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
    .then(() => (failures = 0))
    .catch(() => {
      if (++failures >= MOST_FAILURES) post({ type: 'failed' })
    })
    .finally(() => {
      took = Math.min(MOST_SECONDS, (performance.now() - began) / 1000)
      busy = false
      if (turn === generation) post({ type: 'stats', stats: stats() })
    })
}

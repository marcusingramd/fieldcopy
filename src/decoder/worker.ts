/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import modelUrl from './deepcw-narrow.onnx?url'
import type { DecoderSettings } from '../lib/store'
import { findSpeed } from './speed'
import { RATE, STEP, findTone, spectrogram } from './signal'

export type FromWorker =
  | { type: 'ready' }
  | { type: 'failed' }
  /** `text` is final. `pending` may still change as more is heard. */
  | { type: 'result'; text: string; pending: string; hz: number | null; wpm: number | null }

export type ToWorker =
  { type: 'audio'; samples: Float32Array } | { type: 'settings'; settings: DecoderSettings } | { type: 'reset' }

const VOCABULARY = ',./0123456789?ABCDEFGHIJKLMNOPQRSTUVWXYZ '
const BLANK = VOCABULARY.length

const WINDOW_SECONDS = 12
const EVERY_SECONDS = 1
/** Characters this close to the end may still be cut off. */
const SETTLE_SECONDS = 2.5
/** Unsure characters wait this long for more context. */
const WAIT_SECONDS = 5
const SURE = 0.65
/** Sound older than this is not read again, because characters get cut off as they leave the window. */
const OLDEST_SECONDS = 8
/** Speed readings to take the middle of, so an odd one does not show. */
const STEADY = 5
/** The same character can move a little between runs. */
const SHIFT_SECONDS = 0.12

const post = (message: FromWorker) => postMessage(message)

ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, import.meta.url).href }

const session = fetch(new URL(modelUrl, import.meta.url))
  .then((r) => {
    if (!r.ok) throw new Error(`Model: ${r.status}`)
    return r.arrayBuffer()
  })
  .then((model) => ort.InferenceSession.create(new Uint8Array(model)))
session.then(
  () => post({ type: 'ready' }),
  () => post({ type: 'failed' }),
)

const audio = new Float32Array(WINDOW_SECONDS * RATE)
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
let busy = false
let generation = 0
let settings: DecoderSettings = { source: 'microphone', input: '', sensitivity: 5, noise: 'off', hz: null }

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

interface Character {
  char: string
  time: number
  /** The model's confidence, 0–1. */
  sure: number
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
  const model = await session
  const turn = generation
  const now = heard / RATE
  const input = audio.slice()
  settled = Math.max(settled, now - OLDEST_SECONDS)
  const hz = findTone(input, settings.sensitivity, settings.hz)
  if (hz === null) {
    // The signal has ended, so nothing more will change what was left.
    const rest = waiting
    waiting = ''
    speeds = []
    if (rest) settled = now
    return post({ type: 'result', text: rest, pending: '', hz: null, wpm: null })
  }
  const { data, dims } = spectrogram(input, hz, REDUCTION[settings.noise])
  const results = await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', data, dims) })
  if (turn !== generation) return
  const speed = findSpeed(input, hz)
  if (speed !== null) speeds = [...speeds, speed].slice(-STEADY)
  const start = now - WINDOW_SECONDS
  let text = ''
  let pending = ''
  let holding = false
  const readings: Character[] = []
  for (const read of characters(results[model.outputNames[0]])) {
    const at = start + read.time
    if (at <= settled + SHIFT_SECONDS) continue
    // Keep the surest reading, since each one gets worse as the signal leaves the window.
    const before = earlier.find((c) => Math.abs(c.time - at) <= SHIFT_SECONDS)
    const { char, sure } = before && before.sure > read.sure ? before : read
    readings.push({ char, sure, time: at })
    const age = now - at
    // Once one character has to wait, so do those after it.
    if (!holding && age >= (sure >= SURE ? SETTLE_SECONDS : WAIT_SECONDS)) {
      if (sure >= minSure(settings.sensitivity)) text += char
      settled = at
    } else {
      holding = true
      if (sure >= minSure(settings.sensitivity)) pending += char
    }
  }
  waiting = pending
  earlier = readings
  post({ type: 'result', text, pending, hz, wpm: steadySpeed() })
}

onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'settings') {
    // Readings at another pitch belong to another signal.
    if (data.settings.hz !== settings.hz) {
      earlier = []
      speeds = []
      waiting = ''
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
    return
  }
  push(data.samples)
  if (busy || heard - decodedAt < EVERY_SECONDS * RATE) return
  busy = true
  decodedAt = heard
  run()
    .catch(() => post({ type: 'failed' }))
    .finally(() => (busy = false))
}

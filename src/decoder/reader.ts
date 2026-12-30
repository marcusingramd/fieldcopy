/** Must match tools/conversation/samples.py, which the model was trained with. */
export const LENGTH = 320
const FEATURES = 9
const CHARS = ' ,./0123456789?ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const VOICE = 16
export const LABELS = ['other', 'from', 'to', 'name', 'place', 'report'] as const
export type Label = (typeof LABELS)[number]

/** A decoded letter with what could be measured of it. */
export interface Letter {
  char: string
  /** When it ended, in milliseconds since 1970. */
  utc: number
  /** Seconds of silence before it. */
  gap: number
  hz: number | null
  /** Decibels above the noise. */
  level: number | null
  /** Length of a dit in seconds. */
  dit: number | null
  /** How sure the decoder is of it, 0–1. Missing in conversations kept by earlier versions. */
  sure?: number
}

/** What the model makes of a letter. */
export interface Reading {
  /** How likely it is that another station starts here, 0–1. */
  start: number
  label: Label
  /** Alike for letters from the same station, within one run of the model. */
  voice: Float32Array
}

/** For a letter that the model has not read, such as a space that was left out until now. */
export const UNREAD: Reading = { start: 0, label: 'other', voice: new Float32Array(VOICE) }

/** Later letters can change how earlier ones are read, but not those this far back. */
const SETTLED = 48

const middle = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
const known = (values: (number | null)[]) => values.filter((v) => v !== null)

/** The model's input. The same as `measured` in samples.py. */
export function features(letters: Letter[]): { ids: BigInt64Array; signal: Float32Array } {
  const ids = new BigInt64Array(LENGTH)
  const signal = new Float32Array(LENGTH * FEATURES)
  const usual = [known(letters.map((l) => l.hz)), known(letters.map((l) => l.level)), known(letters.map((l) => l.dit))]
  const [hz, level, dit] = usual.map(middle)
  let recent = [hz, level, dit]
  let last = [hz, level, dit]
  letters.forEach((letter, i) => {
    ids[i] = BigInt(CHARS.indexOf(letter.char) + 1)
    const now = [letter.hz ?? last[0], letter.level ?? last[1], letter.dit ?? last[2]]
    if (!(dit && now[2])) now[2] = dit || 0.06
    const normal = dit || 0.06
    const before = recent[2] || 0.06
    const gap = Math.max(letter.gap, 0.02)
    signal.set(
      [
        Math.log2(gap / 0.2) / 3,
        Math.log2(gap / (normal * 3)) / 3,
        Math.tanh((now[0] - hz) / 30),
        i ? Math.tanh((now[0] - recent[0]) / 8) : 0,
        Math.tanh((now[1] - level) / 8),
        i ? Math.tanh((now[1] - recent[1]) / 5) : 0,
        Math.tanh(Math.log2(now[2] / normal) * 3),
        i ? Math.tanh(Math.log2(now[2] / before) * 4) : 0,
        letter.hz === null ? 0 : 1,
      ],
      i * FEATURES,
    )
    if (!i) recent = now
    recent = recent.map((a, k) => a + (now[k] - a) * 0.3)
    last = now
  })
  return { ids, signal }
}

export const SIGNAL_DIMS = [1, LENGTH, FEATURES]

/** The part of a tensor that is used. */
interface Output {
  data: unknown
}

export type Run = (ids: BigInt64Array, signal: Float32Array) => Promise<{ start: Output; label: Output; voice: Output }>

/** Reads the latest letters and updates what is known of them. Returns the first letter that was read again. */
export async function read(letters: Letter[], readings: Reading[], run: Run): Promise<number> {
  const from = Math.max(0, letters.length - LENGTH)
  const { ids, signal } = features(letters.slice(from))
  const { start, label, voice } = await run(ids, signal)
  const starts = start.data as Float32Array
  const labels = label.data as Float32Array
  const voices = voice.data as Float32Array
  // The first letters lack what came before them, so their earlier reading is better.
  for (let i = from ? SETTLED : 0; from + i < letters.length; i++) {
    let best = 0
    for (let c = 1; c < LABELS.length; c++)
      if (labels[i * LABELS.length + c] > labels[i * LABELS.length + best]) best = c
    readings[from + i] = {
      start: starts[i],
      label: LABELS[best],
      voice: voices.slice(i * VOICE, (i + 1) * VOICE),
    }
  }
  return from ? from + SETTLED : 0
}

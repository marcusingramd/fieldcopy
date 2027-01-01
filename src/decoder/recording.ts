import { openDatabase } from '../lib/database'
import { access } from './kept'
import type { Conversation } from './conversation'
import { toPassages, type Heard, type Passage } from './passages'
import { RATE } from './signal'
import type { DecoderSettings } from '../lib/store'

/** Longest recording, which takes about 70 MB. */
export const MAX_SECONDS = 60 * 60

export interface Recording {
  id: number
  /** In milliseconds since 1970. */
  from: number
  seconds: number
  file: File
}

/** Four letters that mark the part of the file with what was decoded. Players skip parts they do not know. */
const DETAILS = 'fcpy'

/** A recording as it is made. */
interface Take {
  from: number
  settings: DecoderSettings
  blocks: Int16Array[]
  heard: Heard[]
}

/** Seconds of a recording that can be lost if the app closes. */
const SAVE_EVERY = 5
const lockName = (from: number) => `fieldcopy-recording-${from}`

/** Keeps the sound just as the decoder hears it, storing it in parts as it goes. */
export class Recorder {
  readonly from = Date.now()
  private blocks: Int16Array[] = []
  private count = 0
  private heard: Heard[] = []
  /** Letters that were not final yet. */
  private pending = ''
  /** How much of the blocks and of what was heard is stored. */
  private stored = { blocks: 0, heard: 0, seconds: 0 }
  private done = () => {}

  constructor(private settings: DecoderSettings) {
    // Shows other tabs that this recording is still being made. Closing the tab releases it.
    void navigator.locks?.request(lockName(this.from), () => new Promise<void>((resolve) => (this.done = resolve)))
  }

  get seconds() {
    return this.count / RATE
  }

  add(samples: Float32Array) {
    this.blocks.push(Int16Array.from(samples, (x) => Math.max(-1, Math.min(1, x)) * 32767))
    this.count += samples.length
    if (this.seconds - this.stored.seconds >= SAVE_EVERY) this.store()
  }

  private store() {
    const { from, settings } = this
    const part: Take = {
      from,
      settings,
      blocks: this.blocks.slice(this.stored.blocks),
      heard: this.heard.slice(this.stored.heard),
    }
    this.stored = { blocks: this.blocks.length, heard: this.heard.length, seconds: this.seconds }
    access('parts', 'readwrite', (s) => s.add(part)).catch(() => {})
  }

  note(text: string, pending: string, hz: number | null, wpm: number | null, ago: number) {
    this.pending = pending
    const last = this.heard.at(-1)
    if (text || last?.hz !== hz)
      this.heard.push({ at: Math.round(this.seconds * 100) / 100, text, hz, wpm, ago: Math.round(ago * 100) / 100 })
  }

  finish(conversation: Conversation): Recording {
    return toRecording(this.take, this.pending, conversation)
  }

  /** Forgets the parts, once the recording is stored whole. */
  async clear() {
    await dropParts(this.from).catch(() => {})
    this.done()
  }

  private get take(): Take {
    return { from: this.from, settings: this.settings, blocks: this.blocks, heard: this.heard }
  }
}

/** What the end of the file holds. */
interface Details {
  from: string
  settings: Pick<DecoderSettings, 'mode' | 'source' | 'sensitivity' | 'noise' | 'hz' | 'within'>
  heard: Heard[]
  pending: string
  conversation?: Conversation
  /** The passages someone checked. */
  corrected?: Omit<Passage, 'checked'>[]
}

function detailsPart(details: Details) {
  const text = new TextEncoder().encode(JSON.stringify(details))
  // Parts of the file start at even positions.
  const part = new Uint8Array(8 + text.length + (text.length % 2))
  part.set(new TextEncoder().encode(DETAILS))
  new DataView(part.buffer).setUint32(4, text.length, true)
  part.set(text, 8)
  return part
}

const HEADER = 44

const nameOf = (from: number) =>
  `Fieldcopy ${new Date(from).toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '')}.wav`

async function readDetails(file: Blob): Promise<{ sound: number; details: Details }> {
  const numberAt = async (at: number) => new DataView(await file.slice(at, at + 4).arrayBuffer()).getUint32(0, true)
  const sound = HEADER + (await numberAt(HEADER - 4))
  const length = await numberAt(sound + 4)
  return { sound, details: JSON.parse(await file.slice(sound + 8, sound + 8 + length).text()) }
}

/** A recording from a file that this made. Throws if it is another. */
export async function readRecording(id: number, content: Blob): Promise<Recording> {
  const { sound } = await readDetails(content)
  const file = new File([content], nameOf(id), { type: 'audio/wav' })
  return { id, from: id, seconds: (sound - HEADER) / 2 / RATE, file }
}

/** The recording in passages, as decoded. */
export async function readPassages({ file, seconds }: Recording): Promise<Passage[]> {
  const { details } = await readDetails(file)
  return toPassages(details.heard, details.pending, details.settings.mode, seconds)
}

/** The file with the text that was checked. */
export async function correctedFile({ file }: Recording, passages: Passage[]): Promise<File> {
  const { sound, details } = await readDetails(file)
  const corrected = passages
    .filter((p) => p.checked)
    .map(({ from, to, decoded, text }) => ({ from, to, decoded, text: text.trim() }))
  const end = detailsPart({ ...details, corrected })
  const size = new DataView(new ArrayBuffer(4))
  size.setUint32(0, sound - 8 + end.length, true)
  return new File([file.slice(0, 4), size, file.slice(8, sound), end], file.name, { type: file.type })
}

/** A sound file with what was decoded at its end. */
function toRecording({ from, settings, blocks, heard }: Take, pending: string, conversation?: Conversation): Recording {
  const count = blocks.reduce((sum, b) => sum + b.length, 0)
  const { mode, source, sensitivity, noise, hz, within } = settings
  const end = detailsPart({
    from: new Date(from).toISOString(),
    settings: { mode, source, sensitivity, noise, hz, within },
    heard,
    pending,
    conversation: mode === 'conversation' ? conversation : undefined,
  })
  const size = count * 2
  const header = new DataView(new ArrayBuffer(44))
  const label = (at: number, text: string) => [...text].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)))
  label(0, 'RIFF')
  header.setUint32(4, 36 + size + end.length, true)
  label(8, 'WAVEfmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, 1, true)
  header.setUint32(24, RATE, true)
  header.setUint32(28, RATE * 2, true)
  header.setUint16(32, 2, true)
  header.setUint16(34, 16, true)
  label(36, 'data')
  header.setUint32(40, size, true)
  const file = new File([header, ...(blocks as BlobPart[]), end], nameOf(from), { type: 'audio/wav' })
  return { id: from, from, seconds: count / RATE, file }
}

const STORE = 'recordings'
const recordings = openDatabase('fieldcopy', { [STORE]: { keyPath: 'id' } })

export const loadRecordings = () => recordings<Recording[]>(STORE, 'readonly', (s) => s.getAll())
export const keepRecording = (recording: Recording) => recordings(STORE, 'readwrite', (s) => s.put(recording))
export const dropRecording = (id: number) =>
  Promise.all([
    recordings(STORE, 'readwrite', (s) => s.delete(id)),
    corrections('passages', 'readwrite', (s) => s.delete(id)),
  ])

/** Kept apart from the sound, so that saving a correction does not write it all again. */
const corrections = openDatabase('fieldcopy-corrections', { passages: { keyPath: 'id' } })

export const loadPassages = (id: number) =>
  corrections<{ passages: Passage[] } | undefined>('passages', 'readonly', (s) => s.get(id)).then((x) => x?.passages)
export const keepPassages = (id: number, passages: Passage[]) =>
  corrections('passages', 'readwrite', (s) => s.put({ id, passages }))

/** Parts are stored in order, so a recording's are together, apart from any made in another tab. */
const dropParts = (from: number) =>
  access('parts', 'readwrite', (s) => {
    const request = s.openCursor()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      if ((cursor.value as Take).from === from) cursor.delete()
      cursor.continue()
    }
    return request
  })

/** Puts together recordings that were cut off when the app closed. */
export async function recoverRecordings() {
  const parts = await access<Take[]>('parts', 'readonly', (s) => s.getAll())
  const { locks } = navigator
  if (!locks) return
  for (const from of new Set(parts.map((p) => p.from)))
    await locks.request(lockName(from), { ifAvailable: true }, async (lock) => {
      if (!lock) return
      const own = parts.filter((p) => p.from === from)
      const { settings } = own[0]
      const take = { from, settings, blocks: own.flatMap((p) => p.blocks), heard: own.flatMap((p) => p.heard) }
      await keepRecording(toRecording(take, ''))
      await dropParts(from)
    })
}

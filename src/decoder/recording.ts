import { openDatabase } from '../lib/database'
import { access } from './kept'
import type { Conversation } from './conversation'
import { RATE } from './signal'
import type { DecoderSettings } from '../lib/store'

/** Longest recording, which takes about 70 MB. */
export const MAX_SECONDS = 60 * 60

/** A result as it came, so the sound can be compared with what was made of it. */
interface Heard {
  /** Seconds from the start of the recording. */
  at: number
  text: string
  hz: number | null
  wpm: number | null
}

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

  note(text: string, pending: string, hz: number | null, wpm: number | null) {
    this.pending = pending
    const last = this.heard.at(-1)
    if (text || last?.hz !== hz) this.heard.push({ at: Math.round(this.seconds * 100) / 100, text, hz, wpm })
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

/** A sound file with what was decoded at its end. */
function toRecording({ from, settings, blocks, heard }: Take, pending: string, conversation?: Conversation): Recording {
  const count = blocks.reduce((sum, b) => sum + b.length, 0)
  const { mode, source, sensitivity, noise, hz, within } = settings
  const details = new TextEncoder().encode(
    JSON.stringify({
      from: new Date(from).toISOString(),
      settings: { mode, source, sensitivity, noise, hz, within },
      heard,
      pending,
      conversation: mode === 'conversation' ? conversation : undefined,
    }),
  )
  const size = count * 2
  // Parts of the file start at even positions.
  const padded = details.length + (details.length % 2)
  const header = new DataView(new ArrayBuffer(44))
  const label = (at: number, text: string) => [...text].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)))
  label(0, 'RIFF')
  header.setUint32(4, 36 + size + 8 + padded, true)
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
  const end = new Uint8Array(8 + padded)
  end.set(new TextEncoder().encode(DETAILS))
  new DataView(end.buffer).setUint32(4, details.length, true)
  end.set(details, 8)
  const stamp = new Date(from).toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '')
  const file = new File([header, ...(blocks as BlobPart[]), end], `Fieldcopy ${stamp}.wav`, {
    type: 'audio/wav',
  })
  return { id: from, from, seconds: count / RATE, file }
}

const STORE = 'recordings'
const recordings = openDatabase('fieldcopy', { [STORE]: { keyPath: 'id' } })

export const loadRecordings = () => recordings<Recording[]>(STORE, 'readonly', (s) => s.getAll())
export const keepRecording = (recording: Recording) => recordings(STORE, 'readwrite', (s) => s.put(recording))
export const dropRecording = (id: number) => recordings(STORE, 'readwrite', (s) => s.delete(id))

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

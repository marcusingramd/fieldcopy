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

/** Keeps the sound just as the decoder hears it. */
export class Recorder {
  readonly from = Date.now()
  private blocks: Int16Array[] = []
  private count = 0
  private heard: Heard[] = []
  /** Letters that were not final yet. */
  private pending = ''

  constructor(private settings: DecoderSettings) {}

  get seconds() {
    return this.count / RATE
  }

  add(samples: Float32Array) {
    this.blocks.push(Int16Array.from(samples, (x) => Math.max(-1, Math.min(1, x)) * 32767))
    this.count += samples.length
  }

  note(text: string, pending: string, hz: number | null, wpm: number | null) {
    this.pending = pending
    const last = this.heard.at(-1)
    if (text || last?.hz !== hz) this.heard.push({ at: Math.round(this.seconds * 100) / 100, text, hz, wpm })
  }

  /** A sound file with what was decoded at its end. */
  finish(conversation: Conversation): Recording {
    const { mode, source, sensitivity, noise, hz, within } = this.settings
    const details = new TextEncoder().encode(
      JSON.stringify({
        from: new Date(this.from).toISOString(),
        settings: { mode, source, sensitivity, noise, hz, within },
        heard: this.heard,
        pending: this.pending,
        conversation: mode === 'conversation' ? conversation : undefined,
      }),
    )
    const size = this.count * 2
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
    const stamp = new Date(this.from).toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '')
    const file = new File([header, ...(this.blocks as BlobPart[]), end], `Fieldcopy ${stamp}.wav`, {
      type: 'audio/wav',
    })
    return { id: this.from, from: this.from, seconds: this.seconds, file }
  }
}

const STORE = 'recordings'

/** Recordings are too big for where settings are kept. */
const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('fieldcopy', 1)
  request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})
// Reported where it is used.
database.catch(() => {})

async function access<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await database).transaction(STORE, mode)
  const request = action(transaction.objectStore(STORE))
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = transaction.onerror = () => reject(transaction.error)
  })
}

export const loadRecordings = () => access<Recording[]>('readonly', (store) => store.getAll())
export const keepRecording = (recording: Recording) => access('readwrite', (store) => store.put(recording))
export const dropRecording = (id: number) => access('readwrite', (store) => store.delete(id))

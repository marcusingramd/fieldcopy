import { invoke } from '@tauri-apps/api/core'
import { sortLetters, type Memory } from '../decoder/memory'
import { LABELS, LENGTH, type Letter, type Run } from '../decoder/reader'
import type { DecoderStats, FromWorker, ToWorker } from '../decoder/worker'
import type { Copy } from '../decoder/copy'
import { append } from '../decoder/letters'
import { SoundError, type DecoderLink, type Input, type Platform, type SoundProblem } from './types'
import { Keeper } from '../decoder/history'
import { appState } from '../app/device'
import { Spectrum } from './spectrum'

const isAndroid = navigator.userAgent.includes('Android')

/** What the native code passes on. Its shape is in src-tauri/src/outbox.rs. */
interface Batch {
  entries: {
    /** Samples in this batch that were heard before it. */
    at: number
    message:
      | { type: 'result'; copy: Copy; pending: Copy; hz: number | null; wpm: number | null; ago: number }
      | { type: 'letters'; letters: Letter[] }
      | { type: 'stats'; stats: DecoderStats }
  }[]
  ended: string | null
}

const POLL_EVERY = 40
/** Between copies of the conversation, which a new decoder can go on from. */
const KEEP_EVERY = 10_000

/** The native decoder, which takes and gives the same messages as the site's worker. */
class Native implements DecoderLink {
  onmessage: DecoderLink['onmessage'] = null
  onerror: DecoderLink['onerror'] = null
  private memory: Memory = { letters: [], readings: [] }
  private settings: Extract<ToWorker, { type: 'settings' }>['settings'] | null = null
  private loaded = false
  /** Counts how often everything was forgotten, so that sorting begun before that is dropped. */
  private turn = 0
  private keptAt = 0
  /** Letters are sorted one batch after the other. */
  private sorting: Promise<unknown> = Promise.resolve()

  private send(data: FromWorker) {
    this.onmessage?.({ data })
  }

  postMessage(message: ToWorker) {
    if (message.type === 'settings') {
      this.settings = message.settings
      if (this.loaded) void invoke('configure', { settings: message.settings })
    } else if (message.type === 'load') {
      const { settings } = this
      void invoke<{ started: number; window: number; input: [number, number]; slow: boolean }>('load', {
        mode: message.mode,
        settings,
      }).then(
        ({ slow, ...engine }) => {
          this.loaded = true
          if (this.settings !== settings) void invoke('configure', { settings: this.settings })
          this.send({ type: 'ready', slow, engine: { ...engine, runtime: 'Tract, native code', threads: 1 } })
        },
        () => this.send({ type: 'failed' }),
      )
    } else if (message.type === 'end')
      // The last letters are kept at once.
      this.keptAt = -KEEP_EVERY
    else if (message.type === 'restore') this.memory = message.memory
    else if (message.type === 'reset') {
      this.turn++
      this.memory = { letters: [], readings: [] }
    }
  }

  fail() {
    this.send({ type: 'failed' })
  }

  pass(message: Batch['entries'][number]['message']) {
    if (message.type !== 'letters') return this.send(message)
    append(this.memory.letters, message.letters)
    const { turn } = this
    this.sorting = this.sorting
      .then(async () => {
        if (turn !== this.turn) return
        const conversation = await sortLetters(this.memory, understand)
        if (turn !== this.turn) return
        this.send({ type: 'conversation', conversation })
        if (performance.now() - this.keptAt < KEEP_EVERY) return
        this.keptAt = performance.now()
        this.send({ type: 'memory', memory: this.memory })
      })
      .catch(() => {})
  }

  terminate() {
    if (decoder !== this) return
    decoder = null
    void invoke('unload')
  }
}

let decoder: Native | null = null

const understand: Run = async (ids, signal) => {
  const out = new Float32Array(await invoke<ArrayBuffer>('read', { ids: Array.from(ids, Number), signal: [...signal] }))
  const labels = LENGTH * (1 + LABELS.length)
  return {
    start: { data: out.subarray(0, LENGTH) },
    label: { data: out.subarray(LENGTH, labels) },
    voice: { data: out.subarray(labels) },
  }
}

const PROBLEMS: Record<string, SoundProblem> = { denied: 'denied', missing: 'missing', noSound: 'noSound' }

const openSound: Platform['openSound'] = async ({ source, input }, on) => {
  const shared = source === 'shared' && !isAndroid
  const own = decoder
  let rate: number
  try {
    rate = await invoke<number>('start', { source: shared ? 'shared' : 'microphone', input })
  } catch (e) {
    throw new SoundError(PROBLEMS[String(e)] ?? 'unsupported')
  }
  const view = new Spectrum()
  let awake: WakeLockSentinel | undefined
  if (!isAndroid) awake = await navigator.wakeLock?.request('screen').catch(() => undefined)
  const poll = async () => {
    const data = await invoke<ArrayBuffer>('take')
    const length = new DataView(data).getUint32(0, true)
    const { entries, ended }: Batch = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length)))
    const sound = Float32Array.from(new Int16Array(data, 4 + length), (x) => x / 32767)
    let from = 0
    for (const { at, message } of entries) {
      // A recording notes when each was read.
      if (at > from) on.samples(sound.subarray(from, at))
      from = Math.max(from, at)
      own?.pass(message)
    }
    if (from < sound.length) on.samples(sound.subarray(from))
    view.add(sound)
    if (ended === 'failed') own?.fail()
    else if (ended) on.ended(PROBLEMS[ended])
  }
  let open = true
  const next = async () => {
    await poll().catch(() => {})
    if (open) setTimeout(next, POLL_EVERY)
  }
  void next()
  return {
    rate,
    view,
    feed: false,
    record: (recording) => void invoke('record', { on: recording }),
    close() {
      if (!open) return
      open = false
      void awake?.release()
      // The last letters come after stopping.
      void invoke('stop').then(() => setTimeout(() => void poll().catch(() => {}), 300))
    },
  }
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

/** Links to other sites open in the browser. */
document.addEventListener('click', (e) => {
  const link = (e.target as Element).closest?.('a')
  if (!link || link.origin === location.origin) return
  e.preventDefault()
  void invoke('open_link', { url: link.href })
})

export const platform: Platform = {
  app: true,
  shared: !isAndroid && {
    name: 'This computer',
    start: 'Start listening',
    text: '',
    silent: 'Check that something is playing and not muted.',
  },
  place: 'this app',
  links: false,
  allow: isAndroid
    ? "Allow it for Fieldcopy in your phone's settings."
    : "Allow desktop apps to use it in your computer's privacy settings.",
  createDecoder: () => (decoder = new Native()),
  toDownload: () => Promise.resolve(0),
  slowModes: () => appState().slow ?? [],
  keepHistory: () => (appState().history ? new Keeper() : null),
  openSound,
  listInputs: () => invoke<Input[]>('inputs'),
  async saveFile(content, name) {
    const encoded = typeof content !== 'string'
    return invoke<boolean>('save', { name, content: encoded ? await toBase64(content) : content, encoded })
  },
}

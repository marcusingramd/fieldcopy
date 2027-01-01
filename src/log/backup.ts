import {
  correctedFile,
  keepPassages,
  keepRecording,
  loadPassages,
  loadRecordings,
  readRecording,
} from '../decoder/recording'
import type { Passage } from '../decoder/passages'
import { markBackedUp, saveFile, today } from '../lib/device'
import { getData, importData } from '../lib/store'
import { readZip, writeZip } from '../lib/zip'
import { getLog, loadLog, restoreLog } from './log'

// The apps use the same files. A backup is a JSON file, or with recordings a ZIP file, which has that file and for each
// recording its sound and the passages that were corrected.

export const PARTS = ['progress', 'log', 'settings', 'recordings'] as const
export type Part = (typeof PARTS)[number]

const DATA = 'fieldcopy.json'
const SOUND = /^recordings\/(\d+)\.wav$/
const passagesOf = (id: number) => `recordings/${id}.json`

/** How much there is of each part. */
export interface Counts {
  contacts: number
  recordings: number
  /** In bytes. */
  size: number
}

export async function countAll(): Promise<Counts> {
  await loadLog()
  const recordings = await loadRecordings().catch(() => [])
  return {
    contacts: getLog().contacts.length,
    recordings: recordings.length,
    size: recordings.reduce((sum, r) => sum + r.file.size, 0),
  }
}

/** Saves the chosen parts in one file. False if that was cancelled. */
export async function backup(parts: readonly Part[] = ['progress', 'log', 'settings']) {
  const has = (part: Part) => parts.includes(part)
  await loadLog()
  const { version, name, settings, progress } = getData()
  const { contacts, activations } = getLog()
  const data = JSON.stringify(
    {
      version,
      name,
      ...(has('settings') && { settings }),
      ...(has('progress') && { progress }),
      ...(has('log') && { log: { contacts, activations } }),
    },
    null,
    2,
  )
  let content: string | Blob = data
  if (has('recordings')) {
    const files = [{ name: DATA, blob: new Blob([data]) }]
    for (const recording of await loadRecordings()) {
      const { id, file } = recording
      const passages = await loadPassages(id)
      const corrected = passages?.some((p) => p.checked)
      files.push({
        name: `recordings/${id}.wav`,
        blob: corrected ? await correctedFile(recording, passages!) : file,
      })
      if (passages) files.push({ name: passagesOf(id), blob: new Blob([JSON.stringify(passages)]) })
    }
    content = await writeZip(files)
  }
  const [end, type] = typeof content === 'string' ? ['json', 'application/json'] : ['zip', 'application/zip']
  const saved = await saveFile(content, `fieldcopy-${today()}.${end}`, type)
  if (saved && has('progress')) markBackedUp()
  return saved
}

/** A file that was opened, and not taken over yet. */
export interface Opened {
  counts: Counts
  parts: Part[]
  data: Record<string, unknown>
  files: Map<string, Blob>
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Throws if it is not a backup. */
export async function openBackup(file: Blob): Promise<Opened> {
  const zipped = (await file.slice(0, 2).text()) === 'PK'
  const files = zipped ? await readZip(file) : new Map<string, Blob>()
  const data: unknown = JSON.parse(await (zipped ? files.get(DATA)! : file).text())
  if (!isObject(data) || data.version !== 1) throw new Error('Not a Fieldcopy backup')
  const contacts = isObject(data.log) && Array.isArray(data.log.contacts) ? data.log.contacts.length : 0
  const sounds = [...files].filter(([name]) => SOUND.test(name))
  const parts = PARTS.filter((part) => (part === 'recordings' ? sounds.length > 0 : isObject(data[part])))
  if (!parts.length) throw new Error('Nothing in it')
  const size = sounds.reduce((sum, [, blob]) => sum + blob.size, 0)
  return { counts: { contacts, recordings: sounds.length, size }, parts, data, files }
}

const isPassages = (v: unknown): v is Passage[] =>
  Array.isArray(v) &&
  v.every(
    (p) =>
      isObject(p) &&
      [p.from, p.to].every(Number.isFinite) &&
      typeof p.text === 'string' &&
      typeof p.decoded === 'string',
  )

/** Progress and settings take the place of those here. Contacts and recordings are added. */
export async function restore({ data, files }: Opened, parts: readonly Part[]) {
  const has = (part: Part) => parts.includes(part)
  if (has('progress') || has('settings'))
    importData({
      ...data,
      settings: has('settings') ? data.settings : undefined,
      progress: has('progress') ? data.progress : undefined,
    })
  if (has('progress')) markBackedUp()
  if (has('log')) await restoreLog(data.log)
  if (!has('recordings')) return
  const known = new Set((await loadRecordings()).map((r) => r.id))
  for (const [name, blob] of files) {
    const id = Number(SOUND.exec(name)?.[1] ?? NaN)
    if (Number.isNaN(id) || known.has(id)) continue
    const recording = await readRecording(id, blob).catch(() => null)
    if (!recording) continue
    await keepRecording(recording)
    const passages: unknown = await files
      .get(passagesOf(id))
      ?.text()
      .then(JSON.parse)
      .catch(() => null)
    if (isPassages(passages)) await keepPassages(id, passages)
  }
}

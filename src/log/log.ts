import { useSyncExternalStore } from 'react'
import { openDatabase } from '../lib/database'
import { keepStorage } from '../lib/device'
import { fromAdif } from './adif'
import { dayOf, parseActivation, parseContact, type Activation, type Contact } from './contact'

export interface Log {
  /** False until it has been read from storage. */
  ready: boolean
  /** Whether the last change couldn't be saved. */
  failed: boolean
  /** Latest first. */
  contacts: Contact[]
  /** Latest first. */
  activations: Activation[]
}

const run = openDatabase('fieldcopy-log', { contacts: { keyPath: 'id' }, activations: { keyPath: 'id' } })
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('fieldcopy-log') : null

let log: Log = { ready: false, failed: false, contacts: [], activations: [] }
const listeners = new Set<() => void>()
const set = (patch: Partial<Log>) => {
  log = { ...log, ...patch }
  listeners.forEach((l) => l())
}

const sorted = (contacts: Contact[]) => contacts.toSorted((a, b) => b.time - a.time)
const ordered = (activations: Activation[]) => activations.toSorted((a, b) => b.from - a.from)

async function load() {
  try {
    const [contacts, activations] = await Promise.all([
      run<Contact[]>('contacts', 'readonly', (s) => s.getAll()),
      run<Activation[]>('activations', 'readonly', (s) => s.getAll()),
    ])
    set({ ready: true, contacts: sorted(contacts), activations: ordered(activations) })
  } catch {
    set({ ready: true, failed: true })
  }
}

let loading: Promise<void> | null = null
export const loadLog = () => (loading ??= load())
channel?.addEventListener('message', () => void load())

export const getLog = () => log
export function useLog(): Log {
  return useSyncExternalStore((l) => {
    listeners.add(l)
    void loadLog()
    return () => listeners.delete(l)
  }, getLog)
}

export const newId = () => crypto.randomUUID()

/** Shown at once and saved after. If saving fails, the page says so. */
async function save(change: () => Promise<unknown>) {
  try {
    await change()
    channel?.postMessage(null)
    if (log.failed) set({ failed: false })
    keepStorage()
  } catch {
    set({ failed: true })
  }
}

const without = <T extends { id: string }>(all: T[], id: string) => all.filter((x) => x.id !== id)

export function saveContact(contact: Contact) {
  set({ contacts: sorted([contact, ...without(log.contacts, contact.id)]) })
  return save(() => run('contacts', 'readwrite', (s) => s.put(contact)))
}

export function deleteContact(id: string) {
  set({ contacts: without(log.contacts, id) })
  return save(() => run('contacts', 'readwrite', (s) => s.delete(id)))
}

export function saveActivation(activation: Activation) {
  set({ activations: ordered([activation, ...without(log.activations, activation.id)]) })
  return save(() => run('activations', 'readwrite', (s) => s.put(activation)))
}

/** Its contacts stay in the log. */
export async function deleteActivation(id: string) {
  const freed = log.contacts.filter((c) => c.activation === id).map(({ activation: _, ...c }) => c)
  await addAll(freed, [])
  set({ activations: without(log.activations, id) })
  return save(() => run('activations', 'readwrite', (s) => s.delete(id)))
}

function addAll(contacts: Contact[], activations: Activation[]) {
  const ids = new Set([...contacts, ...activations].map((x) => x.id))
  set({
    contacts: sorted([...contacts, ...log.contacts.filter((c) => !ids.has(c.id))]),
    activations: ordered([...activations, ...log.activations.filter((a) => !ids.has(a.id))]),
  })
  const put = (store: string, items: object[]) =>
    items.length ? run(store, 'readwrite', (s) => items.map((item) => s.put(item)).at(-1)!) : Promise.resolve()
  return save(() => Promise.all([put('contacts', contacts), put('activations', activations)]))
}

/** The same station, band and mode in the same minute. */
const same = (c: Contact) => [c.call, c.band, c.mode, Math.floor(c.time / 60_000)].join(' ')

/** The same place, callsign and day. */
const about = (a: Activation) => [a.station, a.references.join(), dayOf(a.from)].join(' ')

/** Adds the contacts of an ADIF file that are not in the log yet. */
export async function importAdif(source: string) {
  await loadLog()
  const read = fromAdif(source, newId)
  if (!read.contacts.length) throw new Error('No contacts')
  const known = new Set(log.contacts.map(same))
  const fresh = read.contacts.filter((c) => !known.has(same(c)) && known.add(same(c)))
  /** Those that are in the log already, by what they are called in the file. */
  const existing = new Map<string, string>()
  const added = read.activations.filter((a) => {
    const match = log.activations.find((x) => x.programme === a.programme && about(x) === about(a))
    if (match) existing.set(a.id, match.id)
    return !match && fresh.some((c) => c.activation === a.id)
  })
  await addAll(
    fresh.map((c) => ({ ...c, activation: existing.get(c.activation ?? '') ?? c.activation })),
    added,
  )
  return { added: fresh.length, known: read.contacts.length - fresh.length, skipped: read.skipped }
}

/** Adds the log from a backup. What has been logged since is kept. */
export async function restoreLog(raw: unknown) {
  if (typeof raw !== 'object' || raw === null) return
  const { contacts, activations } = raw as Record<string, unknown>
  const list = <T>(v: unknown, parse: (x: unknown) => T | null) =>
    (Array.isArray(v) ? v : []).map(parse).filter((x): x is T & {} => x !== null)
  await loadLog()
  await addAll(list(contacts, parseContact), list(activations, parseActivation))
}

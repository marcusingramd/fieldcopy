import { BAND_NAMES, bandOf } from '../shack/feeds'

export interface Contact {
  id: string
  /** In milliseconds since 1970. */
  time: number
  call: string
  /** Null if only the band is known. */
  khz: number | null
  /** Such as 40 m, or empty. */
  band: string
  mode: string
  /** The reports given and received. */
  sent: string
  received: string
  name: string
  place: string
  /** The park or summit that the other station is at. */
  reference: string
  notes: string
  /** The callsign used. */
  station: string
  /** The activation it belongs to. */
  activation?: string
}

export type Programme = 'pota' | 'sota'

/** Going on the air from a park or summit. */
export interface Activation {
  id: string
  programme: Programme
  /** One, or several parks that overlap. */
  references: string[]
  station: string
  from: number
  /** Null while it goes on. */
  to: number | null
}

export const MODES = ['CW', 'SSB', 'FM', 'AM', 'FT8', 'FT4', 'JS8', 'RTTY', 'PSK31', 'Other']
export const LOG_BANDS = [...BAND_NAMES, '1.25 m', '70 cm']
export const bandFor = (khz: number) =>
  bandOf(khz) ?? (khz >= 222000 && khz <= 225000 ? '1.25 m' : khz >= 420000 && khz <= 450000 ? '70 cm' : '')

export const PROGRAMMES: Record<
  Programme,
  { name: string; place: string; needed: number; pattern: RegExp; example: string }
> = {
  pota: { name: 'POTA', place: 'Park', needed: 10, pattern: /^[A-Z0-9]{1,4}-\d{4,5}$/, example: 'US-0001' },
  sota: {
    name: 'SOTA',
    place: 'Summit',
    needed: 4,
    pattern: /^[A-Z0-9]{1,8}\/[A-Z0-9]{2,3}-\d{3}$/,
    example: 'W4C/WM-001',
  },
}

/** What was typed, split into references. Null if one of them can't be right. */
export function readReferences(programme: Programme, text: string): string[] | null {
  const found = [
    ...new Set(
      text
        .toUpperCase()
        .split(/[\s,;]+/)
        .filter(Boolean),
    ),
  ]
  // A summit has the one.
  if (!found.length || (programme === 'sota' && found.length > 1)) return null
  return found.every((r) => PROGRAMMES[programme].pattern.test(r)) ? found : null
}

/** Letters, digits and slashes with at least one of the first two. */
export const isCallsign = (text: string) =>
  /^(?=.*[A-Z])(?=.*\d)[A-Z0-9]+(?:\/[A-Z0-9]+)*$/.test(text) && text.length > 2

/** The callsign itself, without where or how someone is on the air. */
export const baseCall = (call: string) =>
  call
    .split('/')
    .reduce((best, part) => (isCallsign(part) && part.length > (isCallsign(best) ? best.length : 0) ? part : best))

/** Megahertz or kilohertz, whichever it must be. */
export function readFrequency(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'))
  if (!text.trim() || !Number.isFinite(n) || n <= 0) return null
  return Math.round((n < 1000 ? n * 1000 : n) * 1000) / 1000
}

export const showFrequency = (khz: number) => (khz / 1000).toFixed(khz % 1 ? 4 : 3)

/** The same date all over the world. */
export const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10)

/** What a programme counts a station once for. */
const once = (programme: Programme, c: Contact) =>
  programme === 'sota' ? baseCall(c.call) : [c.call, c.band, c.mode, c.reference].join(' ')

/** The contacts of a day that count, as each day in UTC is an activation of its own. */
export const counted = (activation: Activation, contacts: Contact[], day: string) =>
  new Set(
    contacts
      .filter((c) => c.activation === activation.id && dayOf(c.time) === day)
      .map((c) => once(activation.programme, c)),
  ).size

/** An earlier contact that this one repeats: the same station, band and mode on the same day. */
export const duplicateOf = (
  c: Pick<Contact, 'call' | 'band' | 'mode' | 'time' | 'reference' | 'activation'> & { id?: string },
  contacts: Contact[],
) =>
  contacts.find(
    (o) =>
      o.id !== c.id &&
      o.call === c.call &&
      o.band === c.band &&
      o.mode === c.mode &&
      o.reference === c.reference &&
      o.activation === c.activation &&
      dayOf(o.time) === dayOf(c.time),
  )

/** The bands on which each station was worked, by its callsign without any additions. */
export function workedBands(contacts: Contact[]): Map<string, Set<string>> {
  const worked = new Map<string, Set<string>>()
  for (const c of contacts) {
    const call = baseCall(c.call)
    if (!worked.has(call)) worked.set(call, new Set())
    worked.get(call)!.add(c.band)
  }
  return worked
}

const text = (v: unknown, length: number) => (typeof v === 'string' ? v.slice(0, length) : '')
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isTime = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) < 8.64e15

/** Rebuilt field by field, as a backup may be damaged or edited. */
export function parseContact(raw: unknown): Contact | null {
  if (!isObject(raw) || !text(raw.id, 60) || !isTime(raw.time)) return null
  const call = text(raw.call, 20).toUpperCase()
  if (!call) return null
  const activation = text(raw.activation, 60)
  return {
    id: text(raw.id, 60),
    time: raw.time,
    call,
    khz: typeof raw.khz === 'number' && raw.khz > 0 && Number.isFinite(raw.khz) ? raw.khz : null,
    band: text(raw.band, 10),
    mode: text(raw.mode, 12),
    sent: text(raw.sent, 12),
    received: text(raw.received, 12),
    name: text(raw.name, 60),
    place: text(raw.place, 80),
    reference: text(raw.reference, 60),
    notes: text(raw.notes, 1000),
    station: text(raw.station, 20),
    ...(activation && { activation }),
  }
}

export function parseActivation(raw: unknown): Activation | null {
  if (!isObject(raw) || !text(raw.id, 60) || !isTime(raw.from) || !Array.isArray(raw.references)) return null
  const references = raw.references.map((r) => text(r, 20)).filter(Boolean)
  if (!references.length) return null
  return {
    id: text(raw.id, 60),
    programme: raw.programme === 'sota' ? 'sota' : 'pota',
    references,
    station: text(raw.station, 20),
    from: raw.from,
    to: isTime(raw.to) ? raw.to : null,
  }
}

import { ENTITIES } from './entities'
import { fromLocator, isLocator, type Point } from './geo'

export interface Place extends Point {
  /** The country, or null for a locator. */
  country: string | null
}

const byId = new Map<number, Place>()
const byPrefix = new Map<string, Place>()
for (const row of ENTITIES.split('\n')) {
  const [id, country, lat, lon, prefixes] = row.split('|')
  const place = { country, lat: Number(lat), lon: Number(lon) }
  byId.set(Number(id), place)
  for (const p of prefixes.split(' ')) byPrefix.set(p, place)
}

export const countryById = (id: number) => byId.get(id) ?? null

/** After a slash, these say how someone is on the air and not where. */
const HOW = /^(?:P|M|MM|AM|A|B|QRP|QRPP|LH|LGT|[0-9])$/
const CALL = /^[A-Z0-9]{1,3}[0-9][A-Z0-9]*[A-Z]$/

/** The country of a callsign. One with a slash, such as EA8/DL1ABC, is where the shorter part says. */
export function countryOf(call: string): Place | null {
  const parts = call.toUpperCase().split('/')
  // At sea or in the air.
  if (parts.some((p) => p === 'MM' || p === 'AM')) return null
  const own = parts.filter((p) => p && !HOW.test(p))
  if (!own.some((p) => CALL.test(p))) return null
  const [where] = own.toSorted((a, b) => a.length - b.length)
  for (let n = where.length; n > 0; n--) {
    const found = byPrefix.get(where.slice(0, n))
    if (found) return found
  }
  return null
}

/** Finds what someone typed: a locator or a callsign. */
export function findPlace(text: string): Place | null {
  const clean = text.trim()
  return isLocator(clean) ? { country: null, ...fromLocator(clean) } : countryOf(clean)
}

/** As it is usually written: letters in capitals, except the last two of a locator. */
export const tidy = (text: string) => {
  const clean = text.trim().toUpperCase()
  return isLocator(clean) ? clean.slice(0, 4) + clean.slice(4).toLowerCase() : clean
}

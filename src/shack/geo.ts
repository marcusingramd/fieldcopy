/** Degrees north and east. */
export interface Point {
  lat: number
  lon: number
}

const RADIANS = Math.PI / 180
const EARTH_KM = 6371
export const sin = (degrees: number) => Math.sin(degrees * RADIANS)
export const cos = (degrees: number) => Math.cos(degrees * RADIANS)
const clamp = (x: number) => Math.min(1, Math.max(-1, x))
export const asin = (x: number) => Math.asin(clamp(x)) / RADIANS
export const acos = (x: number) => Math.acos(clamp(x)) / RADIANS
const atan2 = (y: number, x: number) => Math.atan2(y, x) / RADIANS
export const wrap = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180

const angle = (a: Point, b: Point) =>
  2 * asin(Math.hypot(sin((b.lat - a.lat) / 2), Math.sqrt(cos(a.lat) * cos(b.lat)) * sin((b.lon - a.lon) / 2)))

export const distanceKm = (a: Point, b: Point) => angle(a, b) * RADIANS * EARTH_KM
export const AROUND_KM = 2 * Math.PI * EARTH_KM

/** Degrees clockwise from north. */
export function bearing(a: Point, b: Point): number {
  const turn = b.lon - a.lon
  const degrees = atan2(sin(turn) * cos(b.lat), cos(a.lat) * sin(b.lat) - sin(a.lat) * cos(b.lat) * cos(turn))
  return (degrees + 360) % 360
}

/** Points along the shortest way, in parts that do not cross the edge of the map. */
export function shortestPath(a: Point, b: Point, steps = 90): Point[][] {
  const whole = angle(a, b)
  if (whole < 0.01 || whole > 179.9) return []
  const parts: Point[][] = [[]]
  for (let i = 0; i <= steps; i++) {
    const [p, q] = [sin(whole * (1 - i / steps)) / sin(whole), sin((whole * i) / steps) / sin(whole)]
    const x = p * cos(a.lat) * cos(a.lon) + q * cos(b.lat) * cos(b.lon)
    const y = p * cos(a.lat) * sin(a.lon) + q * cos(b.lat) * sin(b.lon)
    const point = { lat: atan2(p * sin(a.lat) + q * sin(b.lat), Math.hypot(x, y)), lon: atan2(y, x) }
    const last = parts.at(-1)!.at(-1)
    if (last && Math.abs(last.lon - point.lon) > 180) {
      // Drawn up to the edge on both sides.
      const side = last.lon > 0 ? 180 : -180
      const share = (side - last.lon) / (point.lon + 2 * side - last.lon)
      const lat = last.lat + (point.lat - last.lat) * share
      parts.at(-1)!.push({ lat, lon: side })
      parts.push([{ lat, lon: -side }])
    }
    parts.at(-1)!.push(point)
  }
  return parts
}

const LOCATOR = /^[A-R]{2}[0-9]{2}(?:[A-X]{2})?$/i
export const isLocator = (text: string) => LOCATOR.test(text)

/** The Maidenhead locator of a point, in six characters. */
export function toLocator({ lat, lon }: Point): string {
  const x = Math.min(359.999, wrap(lon) + 180)
  const y = Math.min(179.999, Math.max(0, lat + 90))
  const letter = (n: number, first: string) => String.fromCharCode(first.charCodeAt(0) + Math.floor(n))
  return (
    letter(x / 20, 'A') +
    letter(y / 10, 'A') +
    Math.floor((x % 20) / 2) +
    Math.floor(y % 10) +
    letter((x % 2) * 12, 'a') +
    letter((y % 1) * 24, 'a')
  )
}

/** The middle of a locator's square. */
export function fromLocator(text: string): Point {
  const [a, b, c, d, e, f] = [...text.toUpperCase()].map((x) => (/\d/.test(x) ? Number(x) : x.charCodeAt(0) - 65))
  const fine = text.length === 6
  return {
    lon: a * 20 + c * 2 + (fine ? (e + 0.5) / 12 : 1) - 180,
    lat: b * 10 + d + (fine ? (f + 0.5) / 24 : 0.5) - 90,
  }
}

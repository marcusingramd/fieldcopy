import { acos, asin, cos, sin, wrap, type Point } from './geo'

const DAY = 24 * 60 * 60 * 1000

/** Where the sun is overhead, to within a few hundredths of a degree. */
export function overhead(time: number): Point {
  const days = (time - Date.UTC(2000, 0, 1, 12)) / DAY
  const mean = 357.529 + 0.98560028 * days
  const long = 280.459 + 0.98564736 * days + 1.915 * sin(mean) + 0.02 * sin(2 * mean)
  const tilt = 23.439 - 0.00000036 * days
  const ascension = (Math.atan2(cos(tilt) * sin(long), cos(long)) * 180) / Math.PI
  const sidereal = 15 * (18.697374558 + 24.06570982441908 * days)
  return { lat: asin(sin(tilt) * sin(long)), lon: wrap(ascension - sidereal) }
}

/** Degrees of the sun above the horizon. */
export const height = (at: Point, sun: Point) =>
  asin(sin(at.lat) * sin(sun.lat) + cos(at.lat) * cos(sun.lat) * cos(at.lon - sun.lon))

/** The upper edge of the sun touches the horizon here, as the air bends its light. */
const HORIZON = -0.833

/** The next sunrise and sunset, or null when there is none within a day. */
export function nextSun(at: Point, now: number): { rise: number | null; set: number | null } {
  const next = (side: -1 | 1) => {
    // Towards the time at which the sun is where it rises or sets, which moves a little by then.
    let time: number | null = null
    for (let k = 0; k < 6; k++) {
      const sun = overhead(time ?? now)
      const x = (sin(HORIZON) - sin(at.lat) * sin(sun.lat)) / (cos(at.lat) * cos(sun.lat))
      if (Math.abs(x) > 1) return null
      const turn = wrap(sun.lon - (at.lon - side * acos(x)))
      time = time === null ? now + (((turn + 360) % 360) / 360) * DAY : time + (turn / 360) * DAY
    }
    return time! < now ? time! + DAY : time
  }
  return { rise: next(-1), set: next(1) }
}

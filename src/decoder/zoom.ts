import { MAX_HZ, MIN_HZ } from './signal'

/** How far either side of the signal is shown at least. */
const ZOOM_HZ = 250
export const ALL = { low: MIN_HZ, high: MAX_HZ }

/** The pitches to show around a signal. Stays where it is until the signal nears the edge. */
export function around(hz: number, within: number, now: typeof ALL) {
  const half = Math.min(Math.max(ZOOM_HZ, within * 1.4), (MAX_HZ - MIN_HZ) / 2)
  const middle = (now.low + now.high) / 2
  if (Math.round(now.high - now.low) === Math.round(half * 2) && Math.abs(hz - middle) < half * 0.6) return now
  const low = Math.round(Math.min(Math.max(hz - half, MIN_HZ), MAX_HZ - half * 2))
  const high = Math.round(low + half * 2)
  if (low === ALL.low && high === ALL.high) return ALL
  // Near either end the signal can't be in the middle. The same range must come back as the same object, because the
  // waterfall draws itself again whenever it changes.
  return low === now.low && high === now.high ? now : { low, high }
}

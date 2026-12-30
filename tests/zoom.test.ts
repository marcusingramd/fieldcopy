import { expect, test } from 'vitest'
import { MAX_HZ, MIN_HZ } from '../src/decoder/signal'
import { ALL, around } from '../src/decoder/zoom'

test('the waterfall settles on a range that holds the signal', () => {
  for (const within of [45, 90, 300, 777, 1500]) {
    let now = ALL
    // Up through every pitch and back down again.
    for (let i = 0; i <= 2 * (MAX_HZ - MIN_HZ); i++) {
      const hz = i <= MAX_HZ - MIN_HZ ? MIN_HZ + i + 0.3 * (i % 3) : 2 * MAX_HZ - MIN_HZ - i
      now = around(hz, within, now)
      if (around(hz, within, now) !== now) throw new Error(`Never settles at ${hz} Hz, within ${within} Hz`)
      expect(now.low).toBeGreaterThanOrEqual(MIN_HZ)
      expect(now.high).toBeLessThanOrEqual(MAX_HZ)
      if (hz <= MAX_HZ) expect(hz >= now.low && hz <= now.high).toBe(true)
    }
  }
})

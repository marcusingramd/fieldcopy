import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { parseSunspotForecast } from '../src/shack/feeds'
import { fill } from '../src/shack/forecast/data'
import { across, down, levelOf, valueAt } from '../src/shack/forecast/grid'
import create from '../src/shack/forecast/p533.mjs'

// The program is built for a worker.
Object.assign(globalThis, { self: { location: { href: '' } } })

/** From the ITU's own program: month, sunspots, power, signal needed, from, to, hour, frequency and percent of days. */
const REFERENCE = [
  [1, 60, -10.0, 24.0, -61.2623, -49.7414, -49.6375, 110.6084, 1, 14.1, 21.3],
  [2, 140, -10.0, 38.0, 17.3818, 91.3635, 4.0668, -90.5972, 1, 14.1, 38.33],
  [3, 60, 2.0, 24.0, -12.301, -29.3452, -32.8114, 122.8937, 1, 21.1, 63.83],
  [3, 140, -10.0, 24.0, -56.5777, -18.3205, -39.0756, 161.7848, 7, 14.1, 20.53],
  [3, 140, 2.0, 38.0, -38.6074, 40.4851, -7.93, 72.2995, 1, 3.6, 78.11],
  [4, 5, -20.0, 24.0, -73.2518, 84.485, -51.2981, 174.1095, 13, 3.6, 23.38],
  [4, 5, -20.0, 24.0, -19.4382, -44.6177, -46.0325, -163.3273, 7, 7.05, 17.12],
  [4, 140, -20.0, 24.0, 13.8961, -132.3086, 62.3917, -9.2888, 7, 7.05, 26.11],
]

describe('the band forecast', () => {
  it("gives the same as the ITU's program", async () => {
    const at = 'src/shack/forecast/'
    const m = await create({ wasmBinary: fs.readFileSync(`${at}p533.wasm`) })
    let loaded = 0
    for (const [month, sunspots, power, needed, lat, lon, toLat, toLon, hour, mhz, percent] of REFERENCE) {
      if (month !== loaded)
        fill(m, month, gunzipSync(fs.readFileSync(`${at}month${String(month).padStart(2, '0')}.bin`)))
      loaded = month
      m._station(sunspots, power, needed)
      expect(Math.abs(m._chance(lat, lon, toLat, toLon, hour, mhz) - percent)).toBeLessThan(1.5)
    }
    // To the same place.
    expect(m._chance(10, 10, 10, 10, 12, 7.03)).toBeGreaterThanOrEqual(0)
  })
  it('finds values between the places on the map, and around its edge', () => {
    const step = 5
    const values = new Float32Array(across(step) * down(step))
    values[0] = 80
    expect(valueAt(values, step, 85, -180)).toBe(80)
    expect(valueAt(values, step, 82.5, -180)).toBe(40)
    expect(valueAt(values, step, 85, 177.5)).toBe(40)
    expect([5, 10, 89, 100].map(levelOf)).toEqual([-1, 0, 3, 4])
  })
  it('reads the sunspot forecast', () => {
    expect(parseSunspotForecast('[{"time-tag": "2026-12", "predicted_ssn": 81.2}]')).toEqual({ '2026-12': 81.2 })
  })
})

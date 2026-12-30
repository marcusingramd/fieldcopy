import type { Module } from './p533.mjs'

const [LEVELS, LONGITUDES, LATITUDES, HOURS] = [2, 241, 121, 24]
const VALUES = LEVELS * LONGITUDES * LATITUDES * HOURS

/** Fills in a month's ionosphere and noise from what tools/forecast/data.mjs packed. */
export function fill(module: Module, month: number, bytes: Uint8Array) {
  const start = module._ionosphere() / 4
  for (let map = 0; map < 2; map++) {
    const low = map * 2 * VALUES
    const whole = new Int32Array(VALUES)
    for (let i = 0; i < VALUES; i++) whole[i] = bytes[low + i] | ((bytes[low + VALUES + i] << 24) >> 16)
    for (const [step, size] of [
      [HOURS * LATITUDES, LONGITUDES],
      [HOURS, LATITUDES],
      [1, HOURS],
    ])
      for (let i = step; i < VALUES; i++) if (Math.floor(i / step) % size) whole[i] += whole[i - step]
    for (let i = 0; i < VALUES; i++) module.HEAPF32[start + map * VALUES + i] = whole[i] / 100
  }
  const text = bytes.subarray(4 * VALUES)
  const end = text.indexOf(0)
  try {
    module.FS.mkdir('/data')
  } catch {
    // Made with an earlier month.
  }
  module.FS.writeFile(`/data/COEFF${String(month).padStart(2, '0')}W.txt`, text.subarray(0, end))
  module.FS.writeFile('/data/P1239-3 Decile Factors.txt', text.subarray(end + 1))
  const failed = module._load(month)
  if (failed) throw new Error(`The forecast's data could not be read (${failed})`)
}

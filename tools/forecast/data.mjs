// Packs what the forecast needs for each month. See build.sh.
import fs from 'node:fs'
import { gzipSync } from 'node:zlib'

const [, , from, to] = process.argv
const [LEVELS, LONGITUDES, LATITUDES, HOURS] = [2, 241, 121, 24]
const VALUES = LEVELS * LONGITUDES * LATITUDES * HOURS
const decile = fs.readFileSync(`${from}/P1239-3 Decile Factors.txt`)

for (let month = 1; month <= 12; month++) {
  const name = String(month).padStart(2, '0')
  const file = fs.readFileSync(`${from}/ionos${name}.bin`)
  const parts = []
  // foF2 and M(3000)F2, each after 5 bytes and before another 5.
  for (const start of [5, 5 + VALUES * 4 + 10]) {
    const rounded = new Int32Array(VALUES)
    for (let i = 0; i < VALUES; i++) rounded[i] = Math.round(file.readFloatLE(start + i * 4) * 100)
    // Kept as changes over hours, latitudes and longitudes, which are small and pack well.
    for (const [step, size] of [
      [1, HOURS],
      [HOURS, LATITUDES],
      [HOURS * LATITUDES, LONGITUDES],
    ])
      for (let i = VALUES - 1; i >= 0; i--) if (Math.floor(i / step) % size) rounded[i] -= rounded[i - step]
    parts.push(
      Buffer.from(Array.from(rounded, (x) => x & 255)),
      Buffer.from(Array.from(rounded, (x) => (x >> 8) & 255)),
    )
  }
  const noise = fs.readFileSync(`${from}/COEFF${name}W.txt`)
  fs.writeFileSync(
    `${to}/month${name}.bin`,
    gzipSync(Buffer.concat([...parts, noise, Buffer.from([0]), decile]), { level: 9 }),
  )
}

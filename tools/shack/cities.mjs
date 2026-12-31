// Makes the list of towns and cities for the Shack page, from GeoNames.
// npm install --no-save all-the-cities@3.1.0, then node tools/shack/cities.mjs
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const all = createRequire(path.resolve('package.json'))('all-the-cities')
const SMALLEST = 5000
const rows = all
  .filter((c) => c.population >= SMALLEST && c.country && !/[|`$\\]/.test(c.name))
  .toSorted((a, b) => b.population - a.population)
  .map(({ name, country, adminCode, loc: { coordinates } }) => {
    // Only the states of the US have codes that people know.
    const where = country === 'US' ? `US-${adminCode}` : country
    const [lon, lat] = coordinates.map((x) => Number(x.toFixed(2)))
    return [name, where, lat, lon].join('|')
  })
fs.writeFileSync(
  'src/shack/city-table.ts',
  `// Made by tools/shack/cities.mjs from GeoNames (CC BY 4.0).\n\n/** Name, country, latitude and longitude, largest first. */\nexport default \`${rows.join('\n')}\`\n`,
)

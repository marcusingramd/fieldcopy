// Makes the map and the list of countries for the Shack page.
// npm install --no-save world-atlas topojson-client, download https://www.country-files.com/bigcty/cty.csv, then
// node tools/shack/make.mjs cty.csv
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(path.resolve('package.json'))
const { feature, mesh } = require('topojson-client')
const world = require('world-atlas/countries-110m.json')

// The map is 360 by 180, with north at the top.
const point = ([lon, lat]) => [Math.round((lon + 180) * 10) / 10, Math.round((90 - lat) * 10) / 10]
const line = (points, end) => {
  let from = null
  const steps = points.map(point).flatMap((p) => {
    if (from && p[0] === from[0] && p[1] === from[1]) return []
    const step = from ? p.map((x, i) => Math.round((x - from[i]) * 10) / 10) : p
    const text = `${from ? 'l' : 'M'}${step[0]}${step[1] < 0 ? '' : ' '}${step[1]}`
    from = p
    return [text]
  })
  return steps.join('') + end
}
const rings = ({ type, coordinates }) => (type === 'Polygon' ? coordinates : coordinates.flat())
/** Goes on past the edge of the map instead of jumping to the other side. */
const unwrap = (points) => {
  let turn = 0
  return points.map(([lon, lat], i) => {
    if (i && Math.abs(lon - points[i - 1][0]) > 180) turn += lon < 0 ? 360 : -360
    return [lon + turn, lat]
  })
}
/** What crosses the edge is drawn on both sides. */
const draw = (points, end) => {
  const whole = unwrap(points)
  // Antarctica goes all the way round.
  if (end && Math.abs(whole.at(-1)[0] - whole[0][0]) > 180) return line(points, end)
  const lons = whole.map(([lon]) => lon)
  const shifts = [0, Math.max(...lons) > 180 && -360, Math.min(...lons) < -180 && 360].filter((x) => x !== false)
  return shifts
    .map((by) =>
      line(
        whole.map(([lon, lat]) => [lon + by, lat]),
        end,
      ),
    )
    .join('')
}
const land = feature(world, world.objects.land).features.flatMap((f) => rings(f.geometry))
const borders = mesh(world, world.objects.countries, (a, b) => a !== b).coordinates
const write = (file, text) => fs.writeFileSync(`src/shack/${file}`, `// Made by tools/shack/make.mjs.\n\n${text}`)
write(
  'land.ts',
  `export const LAND =\n  '${land.map((r) => draw(r, 'z')).join('')}'\n\nexport const BORDERS =\n  '${borders.map((r) => draw(r, '')).join('')}'\n`,
)

const rows = fs
  .readFileSync(process.argv[2], 'utf8')
  .trim()
  .split('\n')
  .flatMap((row) => {
    const [main, name, id, , , , lat, west, , prefixes] = row.replace(/;\s*$/, '').split(',')
    // Entities that only count in some contests.
    if (main.startsWith('*')) return []
    const plain = prefixes
      .split(' ')
      .filter((p) => !p.startsWith('='))
      .map((p) => p.replace(/[([<{~].*$/, ''))
    return [[id, name, Number(lat).toFixed(1), (-Number(west)).toFixed(1), [...new Set(plain)].join(' ')].join('|')]
  })
write(
  'entities.ts',
  `/** Number, name, latitude, longitude and prefixes. */\nexport const ENTITIES = \`${rows.join('\n')}\`\n`,
)

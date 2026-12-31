import type { Point } from './geo'

export interface City extends Point {
  name: string
  /** The country, and the state in the US. */
  where: string
}

interface Row extends City {
  /** What it is found by. */
  key: string
  about: string
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[-'’.]/g, ' ')
    .trim()

const countries = new Intl.DisplayNames('en', { type: 'region' })

let loading: Promise<Row[]> | null = null

/** The list is large, so it is loaded when it is first needed. */
function load(): Promise<Row[]> {
  loading ??= import('./city-table').then(({ default: table }) =>
    table.split('\n').map((row) => {
      const [name, code, lat, lon] = row.split('|')
      const [country, state] = code.split('-')
      const where = [state, countries.of(country)].filter(Boolean).join(', ')
      return { name, where, lat: Number(lat), lon: Number(lon), key: fold(name), about: fold(where) }
    }),
  )
  loading.catch(() => (loading = null))
  return loading
}

/** The largest cities whose names start with a text. After a comma, it can say where, as in Paris, France. */
export async function findCities(text: string, most = 5): Promise<City[]> {
  const [name, where] = [text.split(',')[0], text.split(',').slice(1).join(' ')].map(fold)
  if (name.length < 2) return []
  const rows = await load()
  const words = where.split(' ').filter(Boolean)
  const fits = rows.filter(
    ({ key, about }) => key.startsWith(name) && words.every((w) => about.split(' ').some((x) => x.startsWith(w))),
  )
  // Those with just this name come first.
  return [...fits.filter((c) => c.key === name), ...fits.filter((c) => c.key !== name)].slice(0, most)
}

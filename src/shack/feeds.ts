import { useEffect, useState } from 'react'
import { countryById, countryOf } from './places'
import type { Point } from './geo'

export interface Spot extends Partial<Point> {
  id: string
  /** In milliseconds since 1970. */
  time: number
  call: string
  khz: number
  mode: string
  /** The country, park or summit. */
  where: string
  /** The number of a park or summit. */
  reference?: string
}

export interface SpaceWeather {
  flux: number | null
  sunspots: number | null
  k: number | null
  a: number | null
  xray: string | null
  wind: number | null
  /** From 0 to 5. */
  blackout: number | null
  storm: number | null
}

export type Source = 'dx' | 'pota' | 'sota'

const BANDS: [string, number, number, number][] = [
  // Name, start, end of the part where Morse is sent, end. In kHz.
  ['160 m', 1800, 1840, 2000],
  ['80 m', 3500, 3570, 4000],
  ['60 m', 5250, 5357, 5450],
  ['40 m', 7000, 7040, 7300],
  ['30 m', 10100, 10130, 10150],
  ['20 m', 14000, 14070, 14350],
  ['17 m', 18068, 18095, 18168],
  ['15 m', 21000, 21070, 21450],
  ['12 m', 24890, 24915, 24990],
  ['10 m', 28000, 28070, 29700],
  ['6 m', 50000, 50100, 54000],
  ['2 m', 144000, 144110, 148000],
]
export const BAND_NAMES = BANDS.map(([name]) => name)
export const bandOf = (khz: number) => BANDS.find(([, from, , to]) => khz >= from && khz <= to)?.[0] ?? null

const OTHER_MODES = /\b(FT8|FT4|JS8|RTTY|PSK\d*|SSTV|SSB|USB|LSB|FM|MSK\d*|Q65|VARA\w*|DIGI|FST4\w*)\b/i
/** Cluster spots do not say the mode, so it is told from the comment or the frequency. */
export function modeOf(khz: number, comment: string): string {
  const said = OTHER_MODES.exec(comment)?.[1].toUpperCase()
  if (said) return said === 'USB' || said === 'LSB' ? 'SSB' : said
  if (/\bCW\b/i.test(comment)) return 'CW'
  return BANDS.some(([, from, to]) => khz >= from && khz < to) ? 'CW' : ''
}

const utc = (text: string) => Date.parse(/Z$/.test(text) ? text : `${text}Z`)
/** One for each station, the latest. */
function latest(spots: Spot[]): Spot[] {
  const seen = new Set<string>()
  return spots
    .filter((s) => s.call && s.khz > 0 && Number.isFinite(s.time))
    .toSorted((a, b) => b.time - a.time)
    .filter(({ id }) => !seen.has(id) && seen.add(id))
}

/** Lines such as K8PG^7035.5^W1AW/5^tnx^0550 2026-12-30^L^E^NA^40M^United States^291, with who heard it first. */
export function parseCluster(text: string): Spot[] {
  return latest(
    text.split('\n').flatMap((line): Spot[] => {
      const [, frequency, call, comment, when, , , , , country, id] = line.trim().split('^')
      const time = /^(\d\d)(\d\d) (\d{4}-\d\d-\d\d)$/.exec(when ?? '')
      if (!time) return []
      const khz = Number(frequency)
      const place = countryById(Number(id)) ?? countryOf(call)
      return [
        {
          id: `${call} ${bandOf(khz)}`,
          time: utc(`${time[3]}T${time[1]}:${time[2]}:00`),
          call,
          khz,
          mode: modeOf(khz, comment),
          where: place?.country ?? country,
          lat: place?.lat,
          lon: place?.lon,
        },
      ]
    }),
  )
}

interface PotaSpot {
  activator: string
  frequency: string
  mode: string
  reference: string
  spotTime: string
  comments: string | null
  name: string | null
  latitude: number
  longitude: number
}

const ENDED = /\bQRT\b/i

export const parsePota = (text: string): Spot[] =>
  latest(
    (JSON.parse(text) as PotaSpot[])
      .filter((s) => !ENDED.test(s.comments ?? ''))
      .map((s) => ({
        id: s.activator,
        time: utc(s.spotTime),
        call: s.activator,
        khz: Number(s.frequency),
        mode: s.mode.toUpperCase(),
        where: s.name ?? s.reference,
        reference: s.reference,
        lat: s.latitude,
        lon: s.longitude,
      })),
  )

interface SotaSpot {
  timeStamp: string
  activatorCallsign: string
  frequency: number | null
  mode: string | null
  summitCode: string
  summitName: string | null
  comments: string | null
  type: string | null
  latitude: number | null
  longitude: number | null
}

export function parseSota(text: string): Spot[] {
  const all = (JSON.parse(text) as SotaSpot[]).toSorted((a, b) => utc(b.timeStamp) - utc(a.timeStamp))
  const ended = new Set<string>()
  return latest(
    all.flatMap((s): Spot[] => {
      const call = s.activatorCallsign.toUpperCase()
      // The latest comes first, so what follows an end is over.
      if (s.type === 'QRT' || ENDED.test(s.comments ?? '')) ended.add(call)
      if (ended.has(call) || !s.frequency) return []
      return [
        {
          id: call,
          time: utc(s.timeStamp),
          call,
          khz: Math.round(s.frequency * 10000) / 10,
          mode: (s.mode ?? '').toUpperCase(),
          where: s.summitName ?? s.summitCode,
          reference: s.summitCode,
          lat: s.latitude ?? undefined,
          lon: s.longitude ?? undefined,
        },
      ]
    }),
  )
}

const NOAA = 'https://services.swpc.noaa.gov/'
const get = async (url: string) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000), referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error(`${response.status}`)
  return response.text()
}

/** The last line of NOAA's daily figures: date, flux, sunspots. */
export const parseSunspots = (text: string) => {
  const line = text.trim().split('\n').at(-1) ?? ''
  const number = /^\d{4} \d\d \d\d +-?\d+ +(-?\d+)/.exec(line)?.[1]
  return number === undefined || Number(number) < 0 ? null : Number(number)
}

async function spaceWeather(): Promise<SpaceWeather> {
  const part = async <T>(path: string, read: (text: string) => T) => {
    try {
      return read(await get(NOAA + path))
    } catch {
      return null
    }
  }
  const [flux, sunspots, k, xray, wind, scales] = await Promise.all([
    part('products/summary/10cm-flux.json', (t) => Number(JSON.parse(t)[0].flux)),
    part('text/daily-solar-indices.txt', parseSunspots),
    part('products/noaa-planetary-k-index.json', (t) => JSON.parse(t).at(-1) as { Kp: number; a_running: number }),
    part('json/goes/primary/xray-flares-latest.json', (t) => String(JSON.parse(t)[0].current_class)),
    part('products/summary/solar-wind-speed.json', (t) => Number(JSON.parse(t)[0].proton_speed)),
    part('products/noaa-scales.json', (t) => {
      const now = JSON.parse(t)['0']
      return { blackout: Number(now.R.Scale), storm: Number(now.G.Scale) }
    }),
  ])
  if ([flux, sunspots, k, xray, wind].every((x) => x === null)) throw new Error('No connection')
  return {
    flux,
    sunspots,
    k: k?.Kp ?? null,
    a: k?.a_running ?? null,
    xray,
    wind,
    blackout: null,
    storm: null,
    ...scales,
  }
}

/** NOAA's forecast of the sunspot number, smoothed over a year, for each month such as 2026-12. */
export const parseSunspotForecast = (text: string) =>
  Object.fromEntries(
    (JSON.parse(text) as { 'time-tag': string; predicted_ssn: number }[])
      .slice(0, 24)
      .map((m) => [m['time-tag'], m.predicted_ssn]),
  )

const MINUTE = 60_000
interface Feed<T> {
  load: () => Promise<T>
  every: number
}

const spots = (url: string, parse: (text: string) => Spot[]): Feed<Spot[]> => ({
  load: async () => parse(await get(url)),
  every: MINUTE,
})

/** The latest 200, of all bands or of one. */
const cluster = (band: string) =>
  spots(`https://www.hamqth.com/dxc_csv.php?limit=200${band && `&band=${band.replace(' m', 'M')}`}`, parseCluster)
const BY_BAND = Object.fromEntries(BAND_NAMES.map((band) => [band, cluster(band)]))
const ACTIVATIONS = {
  pota: spots('https://api.pota.app/spot/activator', parsePota),
  sota: spots('https://api-db2.sota.org.uk/api/spots/50/all/all', parseSota),
}
const ALL_BANDS = cluster('')
/** Spots of a source and the name to keep them under. */
export const spotsOf = (source: Source, band: string): [string, Feed<Spot[]>] =>
  source !== 'dx' ? [source, ACTIVATIONS[source]] : BY_BAND[band] ? [`dx-${band}`, BY_BAND[band]] : ['dx', ALL_BANDS]
export const SUNSPOTS: Feed<Record<string, number>> = {
  load: async () => parseSunspotForecast(await get(`${NOAA}json/solar-cycle/predicted-solar-cycle.json`)),
  every: 24 * 60 * MINUTE,
}
export const WEATHER: Feed<SpaceWeather> = { load: spaceWeather, every: 10 * MINUTE }

export interface Latest<T> {
  data: T | null
  /** When it was fetched. */
  at: number | null
  failed: boolean
}

/** Bump when the shape of what is kept changes. */
const KEPT = 'fieldcopy-shack-1-'
function kept<T>(name: string): Latest<T> {
  try {
    const { data, at } = JSON.parse(localStorage.getItem(KEPT + name) ?? 'null') ?? {}
    if (data && typeof at === 'number') return { data, at, failed: false }
  } catch {
    // Unreadable or blocked storage.
  }
  return { data: null, at: null, failed: false }
}

/** Fetches something while the page is open and seen, and keeps the last of it for when there is no connection. */
export function useFeed<T>(name: string, feed: Feed<T>): Latest<T> {
  const [state, setState] = useState(() => ({ name, ...kept<T>(name) }))
  if (state.name !== name) setState({ name, ...kept<T>(name) })
  useEffect(() => {
    let active = true
    let busy = false
    let next = (kept<T>(name).at ?? 0) + feed.every
    const update = async () => {
      if (busy || document.hidden || Date.now() < next) return
      busy = true
      try {
        const data = await feed.load()
        const at = Date.now()
        try {
          localStorage.setItem(KEPT + name, JSON.stringify({ data, at }))
        } catch {
          // Storage blocked or full.
        }
        next = at + feed.every
        if (active) setState({ name, data, at, failed: false })
      } catch {
        next = Date.now() + MINUTE
        if (active) setState((s) => (s.name === name ? { ...s, failed: true } : s))
      }
      busy = false
    }
    const online = () => {
      next = 0
      void update()
    }
    void update()
    const timer = setInterval(update, 5000)
    document.addEventListener('visibilitychange', update)
    window.addEventListener('online', online)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('online', online)
    }
  }, [name, feed])
  return state
}

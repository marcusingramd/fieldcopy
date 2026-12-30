import type { Point } from '../geo'
import { fill } from './data'
import create, { type Module } from './p533.mjs'
import { EAST, MHZ, NORTH, SOUTH, STEP, WEST, across, down } from './grid'

/** What both the chart and the map depend on. */
export interface Conditions {
  /** From 1. */
  month: number
  sunspots: number
  /** In dB over 1 kW, with the antenna's gain. */
  power: number
  /** The signal needed, in dB over the noise in 1 Hz. */
  needed: number
}

export type ToForecast = Conditions & { from: Point } & (
    { type: 'chart'; to: Point } | { type: 'reach'; band: string; hour: number }
  )

/** Values are the percent of days on which a signal should get through. */
export type FromForecast =
  | { type: 'chart'; values: Record<string, number[]> }
  | { type: 'reach'; values: Float32Array; step: number }
  | { type: 'failed' }

const post = (message: FromForecast) => postMessage(message)

const MONTHS = import.meta.glob<string>('./month*.bin', { query: '?url', import: 'default', eager: true })

let module: Promise<Module> | null = null
let loaded = 0

async function load(month: number): Promise<Module> {
  const m = await (module ??= create({}))
  if (loaded === month) return m
  const response = await fetch(MONTHS[`./month${String(month).padStart(2, '0')}.bin`])
  if (!response.ok || !response.body) throw new Error(`${response.status}`)
  const open = response.body.pipeThrough(new DecompressionStream('gzip'))
  loaded = 0
  fill(m, month, new Uint8Array(await new Response(open).arrayBuffer()))
  loaded = month
  return m
}

/** Lets messages in, so that a newer request can take over. */
const pause = () => new Promise((done) => setTimeout(done))

const waiting: { chart?: ToForecast; reach?: ToForecast } = {}
let busy = false

async function work() {
  if (busy) return
  busy = true
  try {
    for (let next; (next = waiting.chart ?? waiting.reach);) {
      delete waiting[next.type]
      const { from, month } = next
      const m = await load(month)
      m._station(next.sunspots, next.power, next.needed)
      const chance = (to: Point, hour: number, mhz: number) =>
        Math.max(0, m._chance(from.lat, from.lon, to.lat, to.lon, hour, mhz) || 0)
      if (next.type === 'chart') {
        const { to } = next
        const hours = Array.from({ length: 24 }, (_, hour) => hour)
        post({
          type: 'chart',
          values: Object.fromEntries(
            Object.entries(MHZ).map(([band, mhz]) => [band, hours.map((hour) => chance(to, hour, mhz))]),
          ),
        })
        continue
      }
      // A rough map first.
      for (const step of [STEP * 3, STEP]) {
        const values = new Float32Array(across(step) * down(step))
        let at = 0
        for (let lat = NORTH; lat >= SOUTH && !waiting.chart && !waiting.reach; lat -= step) {
          for (let lon = WEST; lon < EAST; lon += step) values[at++] = chance({ lat, lon }, next.hour, MHZ[next.band])
          await pause()
        }
        if (waiting.reach) break
        if (waiting.chart) {
          // It is quick, so the map starts again after it.
          waiting.reach = next
          break
        }
        post({ type: 'reach', values, step })
      }
    }
  } catch (e) {
    console.error(e)
    if (!loaded) module = null
    delete waiting.chart
    delete waiting.reach
    post({ type: 'failed' })
  }
  busy = false
}

onmessage = ({ data }: MessageEvent<ToForecast>) => {
  waiting[data.type] = data
  void work()
}

import { useEffect, useRef, useState } from 'react'
import type { Conditions, FromForecast, ToForecast } from './worker'
import type { Point } from '../geo'

export type Chart = Record<string, number[]>
export interface Reach {
  values: Float32Array
  step: number
}

interface Request {
  conditions: Conditions
  from: Point | null
  to: Point | null
  /** Null to leave out the map. */
  reach: { band: string; hour: number } | null
}

/** Works out the forecasts in the background, each time something changes. */
export function useForecast({ conditions, from, to, reach }: Request) {
  const worker = useRef<Worker | null>(null)
  const [chart, setChart] = useState<Chart | null>(null)
  const [map, setMap] = useState<Reach | null>(null)
  const [failed, setFailed] = useState(false)

  const send = (message: ToForecast) => {
    if (!worker.current) {
      const w = (worker.current = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
      w.onmessage = ({ data }: MessageEvent<FromForecast>) => {
        setFailed(data.type === 'failed')
        if (data.type === 'chart') setChart(data.values)
        if (data.type === 'reach') setMap(data)
      }
      w.onerror = () => setFailed(true)
    }
    worker.current.postMessage(message)
  }
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = null
    },
    [],
  )

  const chartKey = from && to ? JSON.stringify({ ...conditions, type: 'chart', from, to }) : null
  const reachKey = from && reach ? JSON.stringify({ ...conditions, type: 'reach', from, ...reach }) : null
  useEffect(() => {
    if (chartKey) send(JSON.parse(chartKey) as ToForecast)
  }, [chartKey])
  useEffect(() => {
    if (reachKey) send(JSON.parse(reachKey) as ToForecast)
  }, [reachKey])

  return { chart: chartKey ? chart : null, reach: reachKey ? map : null, failed }
}

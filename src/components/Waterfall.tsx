import { useEffect, useRef, useState } from 'react'
import { Button, makeStyles, tokens } from '@fluentui/react-components'
import { MAX_HZ, MIN_HZ } from '../decoder/signal'

const RANGE_DB = 45
/** The marker's size around a single pitch. */
const MARK_HZ = 90
/** How far either side of the signal is shown at least. */
const ZOOM_HZ = 250
const ALL = { low: MIN_HZ, high: MAX_HZ }

/** The pitches to show around a signal. Stays where it is until the signal nears the edge. */
function around(hz: number, within: number, now: typeof ALL) {
  const half = Math.min(Math.max(ZOOM_HZ, within * 1.4), (MAX_HZ - MIN_HZ) / 2)
  const middle = (now.low + now.high) / 2
  if (Math.round(now.high - now.low) === Math.round(half * 2) && Math.abs(hz - middle) < half * 0.6) return now
  const low = Math.round(Math.min(Math.max(hz - half, MIN_HZ), MAX_HZ - half * 2))
  return { low, high: Math.round(low + half * 2) }
}

const useStyles = makeStyles({
  frame: { position: 'relative' },
  zoom: { position: 'absolute', top: '6px', right: '6px' },
  limit: {
    position: 'absolute',
    left: '8px',
    color: tokens.colorNeutralForeground3,
    fontSize: tokens.fontSizeBase100,
    lineHeight: tokens.lineHeightBase100,
    fontVariantNumeric: 'tabular-nums',
    pointerEvents: 'none',
  },
  root: { position: 'relative', overflow: 'hidden', height: '120px', cursor: 'crosshair', touchAction: 'manipulation' },
  marker: {
    position: 'absolute',
    insetInline: 0,
    transform: 'translateY(50%)',
    borderTop: `1px solid ${tokens.colorNeutralForeground3}`,
    borderBottom: `1px solid ${tokens.colorNeutralForeground3}`,
    pointerEvents: 'none',
  },
  canvas: {
    display: 'block',
    width: '100%',
    height: '100%',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground3,
    color: tokens.colorBrandForeground1,
  },
})

interface Props {
  analyser: AnalyserNode | null
  /** Pitch being decoded. */
  hz: number | null
  /** How far either side of it is listened to. */
  within?: number
  onPick: (hz: number) => void
}

/** Sound over time, low pitches at the bottom. Morse shows as a broken line. Pressing it picks a pitch. */
export function Waterfall({ analyser, hz, within = MARK_HZ, onPick }: Props) {
  const s = useStyles()
  const ref = useRef<HTMLCanvasElement>(null)
  const [zoomed, setZoomed] = useState(true)
  const [near, setNear] = useState(ALL)
  const next = !analyser ? ALL : hz === null ? near : around(hz, within, near)
  if (next !== near) setNear(next)
  const view = zoomed ? next : ALL
  const shown = useRef(view)
  useEffect(() => {
    shown.current = view
  })

  useEffect(() => {
    const canvas = ref.current
    const g = canvas?.getContext('2d')
    if (!canvas || !g) return
    g.clearRect(0, 0, canvas.width, canvas.height)
    if (!analyser) return
    const levels = new Float32Array(analyser.frequencyBinCount)
    const binHz = analyser.context.sampleRate / analyser.fftSize
    const first = Math.floor(MIN_HZ / binHz)
    const count = Math.ceil(MAX_HZ / binHz) - first
    // Keeps every pitch, so that what has passed can be shown at any zoom.
    const all = document.createElement('canvas')
    all.width = canvas.width / 2
    all.height = count
    const a = all.getContext('2d')
    if (!a) return
    let top = -60
    let frame = requestAnimationFrame(function draw() {
      frame = requestAnimationFrame(draw)
      analyser.getFloatFrequencyData(levels)
      a.globalCompositeOperation = 'copy'
      a.globalAlpha = 1
      a.drawImage(all, -1, 0)
      a.globalCompositeOperation = 'source-over'
      a.fillStyle = getComputedStyle(canvas).color
      const band = levels.subarray(first, first + count)
      top = Math.max(top - 0.05, -90, ...band)
      band.forEach((level, i) => {
        const strength = 1 - (top - level) / RANGE_DB
        if (strength <= 0) return
        a.globalAlpha = strength ** 2
        a.fillRect(all.width - 1, count - i - 1, 1, 1)
      })
      const { low, high } = shown.current
      const row = (pitch: number) => count - (pitch / binHz - first)
      g.clearRect(0, 0, canvas.width, canvas.height)
      g.drawImage(all, 0, row(high), all.width, row(low) - row(high), 0, 0, canvas.width, canvas.height)
    })
    return () => cancelAnimationFrame(frame)
  }, [analyser])

  const span = view.high - view.low
  return (
    <div className={s.frame}>
      <div
        className={s.root}
        aria-hidden="true"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          onPick(Math.round((view.high - ((e.clientY - box.top) / box.height) * span) / 10) * 10)
        }}
      >
        <canvas ref={ref} width={1200} height={240} className={s.canvas} />
        {hz !== null && (
          <div
            className={s.marker}
            style={{ bottom: `${((hz - view.low) / span) * 100}%`, height: `${(200 * within) / span}%` }}
          />
        )}
        {analyser && (
          <>
            <span className={s.limit} style={{ top: 6 }}>
              {view.high} Hz
            </span>
            <span className={s.limit} style={{ bottom: 6 }}>
              {view.low} Hz
            </span>
          </>
        )}
      </div>
      {analyser && next !== ALL && (
        <Button size="small" className={s.zoom} onClick={() => setZoomed(!zoomed)}>
          {zoomed ? 'Show all' : 'Zoom in'}
        </Button>
      )}
    </div>
  )
}

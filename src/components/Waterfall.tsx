import { useEffect, useRef } from 'react'
import { makeStyles, tokens } from '@fluentui/react-components'
import { MAX_HZ, MIN_HZ } from '../decoder/signal'

const RANGE_DB = 45
/** The marker's size around a single pitch. */
const MARK_HZ = 90

const useStyles = makeStyles({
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

const share = (hz: number) => ((hz - MIN_HZ) / (MAX_HZ - MIN_HZ)) * 100

/** Sound over time, low pitches at the bottom. Morse shows as a broken line. Pressing it picks a pitch. */
export function Waterfall({ analyser, hz, within = MARK_HZ, onPick }: Props) {
  const s = useStyles()
  const ref = useRef<HTMLCanvasElement>(null)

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
    let top = -60
    let frame = requestAnimationFrame(function draw() {
      frame = requestAnimationFrame(draw)
      analyser.getFloatFrequencyData(levels)
      const { width, height } = canvas
      g.globalCompositeOperation = 'copy'
      g.globalAlpha = 1
      g.drawImage(canvas, -2, 0)
      g.globalCompositeOperation = 'source-over'
      g.fillStyle = getComputedStyle(canvas).color
      const band = levels.subarray(first, first + count)
      top = Math.max(top - 0.05, -90, ...band)
      const h = height / count
      band.forEach((level, i) => {
        const strength = 1 - (top - level) / RANGE_DB
        if (strength <= 0) return
        g.globalAlpha = strength ** 2
        g.fillRect(width - 2, height - (i + 1) * h, 2, h + 0.5)
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [analyser])

  return (
    <div
      className={s.root}
      aria-hidden="true"
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        onPick(Math.round((MAX_HZ - ((e.clientY - box.top) / box.height) * (MAX_HZ - MIN_HZ)) / 10) * 10)
      }}
    >
      <canvas ref={ref} width={1200} height={240} className={s.canvas} />
      {hz !== null && (
        <div
          className={s.marker}
          style={{ bottom: `${share(hz)}%`, height: `${(200 * within) / (MAX_HZ - MIN_HZ)}%` }}
        />
      )}
    </div>
  )
}

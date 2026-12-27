import { useEffect, useRef } from 'react'
import { makeStyles, tokens } from '@fluentui/react-components'

const MIN_HZ = 300
const MAX_HZ = 1500
const RANGE_DB = 45

const useStyles = makeStyles({
  root: {
    display: 'block',
    width: '100%',
    height: '96px',
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground3,
    color: tokens.colorBrandForeground1,
  },
})

/** Sound over time, low pitches at the bottom. Morse shows as a broken line. */
export function Waterfall({ analyser }: { analyser: AnalyserNode | null }) {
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

  return <canvas ref={ref} width={1200} height={192} className={s.root} aria-hidden="true" />
}

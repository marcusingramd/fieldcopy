import { memo, useEffect, useRef, useState } from 'react'
import { Text, color, makeStyles, shape } from '../ui'
import type { Spot } from './feeds'
import { cos, shortestPath, sin, wrap, type Point } from './geo'
import { BORDERS, LAND } from './land'
import { overhead } from './sun'

/** The part of the map that is shown, without the ends of the Arctic and Antarctic. */
const TOP = 5
const TALL = 165
const x = (lon: number) => lon + 180
const y = (lat: number) => 90 - lat
/** How near a pointer has to be to a spot, in pixels. */
const NEAR = 14

const useStyles = makeStyles({
  root: {
    position: 'relative',
    aspectRatio: `360 / ${TALL}`,
    borderRadius: shape.large,
    overflow: 'hidden',
    backgroundColor: color.surfaceContainer,
    cursor: 'crosshair',
  },
  layer: { position: 'absolute', inset: 0, width: '100%', height: '100%' },
  tip: {
    position: 'absolute',
    display: 'grid',
    padding: '6px 10px',
    borderRadius: shape.small,
    backgroundColor: color.inverseSurface,
    color: color.inverseOnSurface,
    pointerEvents: 'none',
    whiteSpace: 'nowrap',
  },
})

const Countries = memo(() => (
  <>
    <path d={LAND} fill={color.outlineVariant} />
    <path d={BORDERS} fill="none" stroke={color.surfaceContainer} strokeWidth="1" vectorEffect="non-scaling-stroke" />
  </>
))

/** Darker as the sun is lower, to the end of twilight, with the gray line in color. */
function drawNight(canvas: HTMLCanvasElement, sun: Point) {
  const context = canvas.getContext('2d')
  if (!context) return
  const { width, height } = canvas
  const line = getComputedStyle(canvas)
    .color.match(/[\d.]+/g)
    ?.map(Number) ?? [0, 0, 0]
  const image = context.createImageData(width, height)
  const across = Array.from({ length: width }, (_, i) => cos(((i + 0.5) / width) * 360 - 180 - sun.lon) * cos(sun.lat))
  const [start, civil, end] = [-0.833, -6, -18].map(sin)
  for (let j = 0, at = 0; j < height; j++) {
    const lat = 90 - TOP - ((j + 0.5) / height) * TALL
    const [up, out] = [sin(lat) * sin(sun.lat), cos(lat)]
    for (let i = 0; i < width; i++, at += 4) {
      const low = up + out * across[i]
      if (low > start) continue
      const gray = low > civil
      if (gray) image.data.set(line, at)
      image.data[at + 3] = gray ? 120 : 80 + 50 * Math.min(1, (civil - low) / (civil - end))
    }
  }
  context.putImageData(image, 0, 0)
}

interface Props {
  time: number
  dark: string
  station: Point | null
  target: Point | null
  spots: Spot[]
  onSpot: (spot: Spot) => void
  onPoint: (point: Point) => void
}

export function WorldMap({ time, dark, station, target, spots, onSpot, onPoint }: Props) {
  const s = useStyles()
  const root = useRef<HTMLDivElement>(null)
  const night = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const [over, setOver] = useState<Spot[]>([])
  const sun = overhead(time)

  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (night.current) drawNight(night.current, overhead(time))
  }, [time, dark])

  /** One pixel in degrees. */
  const px = width ? 360 / width : 0
  const placed = spots.filter((p): p is Spot & Point => p.lat !== undefined && p.lon !== undefined)
  const shown = placed.filter((p, i) => placed.findIndex((q) => q.lat === p.lat && q.lon === p.lon) === i)

  const pointOf = (e: { clientX: number; clientY: number }): Point => {
    const box = root.current!.getBoundingClientRect()
    return {
      lon: wrap(((e.clientX - box.left) / box.width) * 360 - 180),
      lat: 90 - TOP - ((e.clientY - box.top) / box.height) * TALL,
    }
  }
  /** The spots at the place that is nearest. */
  const near = (at: Point) => {
    const away = (p: Point) => Math.hypot(p.lon - at.lon, p.lat - at.lat)
    const [best] = shown.toSorted((a, b) => away(a) - away(b))
    return best && away(best) <= NEAR * px ? placed.filter((p) => p.lat === best.lat && p.lon === best.lon) : []
  }
  const tip = over.length && placed.includes(over[0] as Spot & Point) ? (over[0] as Spot & Point) : null
  const path = station && target ? shortestPath(station, target) : []

  return (
    <div
      ref={root}
      className={s.root}
      onPointerMove={(e) => {
        if (e.pointerType !== 'mouse') return
        const found = near(pointOf(e))
        if (found[0] !== over[0]) setOver(found)
      }}
      onPointerLeave={() => setOver([])}
      onClick={(e) => {
        const at = pointOf(e)
        const [spot] = near(at)
        if (spot) onSpot(spot)
        else onPoint(at)
      }}
    >
      <svg className={s.layer} viewBox={`0 ${TOP} 360 ${TALL}`} aria-hidden="true">
        <Countries />
      </svg>
      <canvas ref={night} className={s.layer} style={{ color: color.tertiary }} width={1440} height={TALL * 4} />
      {px > 0 && (
        <svg
          className={s.layer}
          viewBox={`0 ${TOP} 360 ${TALL}`}
          role="img"
          aria-label={`World map with day and night and ${placed.length} stations`}
        >
          <circle cx={x(sun.lon)} cy={y(sun.lat)} r={9 * px} fill="#ffc53d" stroke="#7a4f00" strokeWidth={1.5 * px} />
          {path.map((part, i) => (
            <path
              key={i}
              d={`M${part.map((p) => `${x(p.lon).toFixed(2)} ${y(p.lat).toFixed(2)}`).join('L')}`}
              fill="none"
              stroke={color.onSurface}
              strokeWidth={2 * px}
              strokeLinejoin="round"
            />
          ))}
          {shown.map((p) => (
            <circle
              key={p.id}
              cx={x(p.lon)}
              cy={y(p.lat)}
              r={5 * px}
              fill={color.primary}
              stroke={color.surface}
              strokeWidth={2 * px}
            />
          ))}
          {target && (
            <circle
              cx={x(target.lon)}
              cy={y(target.lat)}
              r={8 * px}
              fill="none"
              stroke={color.onSurface}
              strokeWidth={3 * px}
            />
          )}
          {station && (
            <rect
              x={x(station.lon) - 6 * px}
              y={y(station.lat) - 6 * px}
              width={12 * px}
              height={12 * px}
              rx={2 * px}
              fill={color.onSurface}
              stroke={color.surface}
              strokeWidth={2 * px}
            />
          )}
        </svg>
      )}
      {tip && (
        <div
          className={s.tip}
          style={{
            [tip.lon > 90 ? 'right' : 'left']: `${(tip.lon > 90 ? 180 - tip.lon : x(tip.lon)) / 3.6}%`,
            top: `${((y(tip.lat) - TOP) / TALL) * 100}%`,
            transform: `translate(${tip.lon > 90 ? -12 : 12}px, ${tip.lat > 0 ? '8px' : 'calc(-100% - 8px)'})`,
          }}
        >
          <Text type="title-small">
            {over
              .slice(0, 3)
              .map((p) => p.call)
              .join(', ')}
            {over.length > 3 && ` and ${over.length - 3} more`}
          </Text>
          <Text type="body-small">{tip.where}</Text>
        </div>
      )}
    </div>
  )
}

import { memo, useEffect, useRef, useState } from 'react'
import { Icon, Text, color, makeStyles, shape } from '../ui'
import type { Spot } from './feeds'
import { cos, shortestPath, sin, toLocator, wrap, type Point } from './geo'
import { BORDERS, LAND } from './land'
import { STRENGTHS, levelOf, valueAt } from './forecast/grid'
import type { Reach } from './forecast/useForecast'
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
  pin: {
    position: 'absolute',
    display: 'flex',
    padding: '4px 4px 2px',
    border: 0,
    borderRadius: '50%',
    backgroundColor: 'transparent',
    color: color.error,
    transform: 'translate(-50%, -100%)',
    cursor: 'grab',
    touchAction: 'none',
    '& svg': { filter: `drop-shadow(0 0 1.5px ${color.surface}) drop-shadow(0 0 1.5px ${color.surface})` },
    '&:active': { cursor: 'grabbing' },
  },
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

/** How often a band gets through from the pin, in steps of one color. */
function drawReach(canvas: HTMLCanvasElement, reach: Reach | null) {
  const context = canvas.getContext('2d')
  if (!context) return
  const { width, height } = canvas
  context.clearRect(0, 0, width, height)
  if (!reach) return
  const fill = getComputedStyle(canvas)
    .color.match(/[\d.]+/g)
    ?.map(Number) ?? [0, 0, 0]
  const image = context.createImageData(width, height)
  for (let j = 0, at = 0; j < height; j++) {
    const lat = 90 - TOP - ((j + 0.5) / height) * TALL
    for (let i = 0; i < width; i++, at += 4) {
      const level = levelOf(valueAt(reach.values, reach.step, lat, ((i + 0.5) / width) * 360 - 180))
      if (level < 0) continue
      image.data.set(fill, at)
      image.data[at + 3] = STRENGTHS[level] * 255
    }
  }
  context.putImageData(image, 0, 0)
}

/** With the arrow keys, in degrees. */
const MOVES: Record<string, [number, number]> = {
  ArrowUp: [5, 0],
  ArrowDown: [-5, 0],
  ArrowLeft: [0, -5],
  ArrowRight: [0, 5],
}

interface Props {
  time: number
  dark: string
  station: Point | null
  target: Point | null
  /** Where the reach is from. */
  pin: Point | null
  reach: Reach | null
  spots: Spot[]
  onSpot: (spot: Spot) => void
  onPoint: (point: Point) => void
  onPin: (point: Point) => void
}

export function WorldMap({ time, dark, station, target, pin, reach, spots, onSpot, onPoint, onPin }: Props) {
  const s = useStyles()
  const root = useRef<HTMLDivElement>(null)
  const night = useRef<HTMLCanvasElement>(null)
  const area = useRef<HTMLCanvasElement>(null)
  /** How far the pin's tip is from the pointer that holds it. */
  const grab = useRef<[number, number] | null>(null)
  const [moving, setMoving] = useState<Point | null>(null)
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
  useEffect(() => {
    if (area.current) drawReach(area.current, reach)
  }, [reach, dark])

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
  const shownPin = moving ?? pin
  const path = pin && target ? shortestPath(pin, target) : []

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
      <canvas ref={area} className={s.layer} style={{ color: color.primary }} width={1080} height={TALL * 3} />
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
      {shownPin && (
        <button
          type="button"
          className={s.pin}
          aria-label={`Pin at ${toLocator(shownPin)}. Move it with the arrow keys.`}
          title="Drag to see the reach from another place"
          style={{ left: `${x(shownPin.lon) / 3.6}%`, top: `${((y(shownPin.lat) - TOP) / TALL) * 100}%` }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            const tip = e.currentTarget.getBoundingClientRect()
            // Stays under the pointer as it was picked up.
            grab.current = [tip.left + tip.width / 2 - e.clientX, tip.bottom - e.clientY]
          }}
          onPointerMove={(e) => {
            e.stopPropagation()
            if (!grab.current) return
            const [dx, dy] = grab.current
            const at = pointOf({ clientX: e.clientX + dx, clientY: e.clientY + dy })
            setMoving({ lon: at.lon, lat: Math.min(84, Math.max(-79, at.lat)) })
          }}
          onPointerUp={() => {
            grab.current = null
            if (moving) onPin(moving)
            setMoving(null)
          }}
          onPointerCancel={() => {
            grab.current = null
            setMoving(null)
          }}
          onKeyDown={(e) => {
            const move = MOVES[e.key]
            if (!move) return
            e.preventDefault()
            const lat = Math.min(84, Math.max(-79, shownPin.lat + move[0]))
            onPin({ lat, lon: wrap(shownPin.lon + move[1]) })
          }}
        >
          <Icon name="location_on_fill" size={32} />
        </button>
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

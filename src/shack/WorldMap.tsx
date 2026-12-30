import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Icon, IconButton, Text, color, makeStyles, mergeClasses, shape } from '../ui'
import type { Spot } from './feeds'
import { cos, shortestPath, sin, toLocator, wrap, type Point } from './geo'
import * as rough from './land'
import { STRENGTHS, levelOf, valueAt } from './forecast/grid'
import type { Reach } from './forecast/useForecast'
import { overhead } from './sun'
import { MAP, MOST, START, placeOf, viewOf, zoomBy, type Place, type View } from './view'

/** Outlines of the land and the borders. */
type Outlines = Record<'LAND' | 'BORDERS', string>

const x = (lon: number) => lon + 180
const y = (lat: number) => 90 - lat
const NORTH = 90 - MAP.top
const SOUTH = NORTH - MAP.tall
/** How near a pointer has to be to a spot, in pixels. */
const NEAR = 14
/** How far a pointer moves before it drags the map, in pixels. */
const DRAG = 5
/** From this zoom the map has more detail. */
const FINE = 1.8

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '4px' },
  full: {
    position: 'fixed',
    inset: 0,
    zIndex: 1001,
    gridTemplateRows: 'minmax(0, 1fr) auto',
    gap: 0,
    backgroundColor: color.surface,
  },
  map: {
    position: 'relative',
    aspectRatio: `360 / ${MAP.tall}`,
    borderRadius: shape.large,
    overflow: 'hidden',
    backgroundColor: color.surfaceContainer,
    cursor: 'crosshair',
    userSelect: 'none',
    '&:focus-visible': { outlineOffset: '-3px' },
  },
  mapFull: { aspectRatio: 'auto', borderRadius: 0 },
  dragged: { cursor: 'grabbing' },
  bar: { display: 'flex', alignItems: 'flex-start', gap: '16px' },
  barFull: {
    padding: '4px 16px',
    paddingBottom: 'max(4px, env(safe-area-inset-bottom))',
  },
  about: { flex: 1, minWidth: 0, display: 'grid', gap: '8px', paddingTop: '12px' },
  buttons: { display: 'flex', flexShrink: 0 },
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

const Countries = memo(({ land }: { land: Outlines }) => (
  <>
    <path d={land.LAND} fill={color.outlineVariant} />
    <path
      d={land.BORDERS}
      fill="none"
      stroke={color.surfaceContainer}
      strokeWidth="1"
      vectorEffect="non-scaling-stroke"
    />
  </>
))

/** Darker as the sun is lower, to the end of twilight, with the gray line in color. */
function drawNight(canvas: HTMLCanvasElement, sun: Point, view: View) {
  const context = canvas.getContext('2d')
  if (!context) return
  const { width, height } = canvas
  const line = getComputedStyle(canvas)
    .color.match(/[\d.]+/g)
    ?.map(Number) ?? [0, 0, 0]
  const image = context.createImageData(width, height)
  const across = Array.from(
    { length: width },
    (_, i) => cos(view.left + ((i + 0.5) / width) * view.width - 180 - sun.lon) * cos(sun.lat),
  )
  const [start, civil, end] = [-0.833, -6, -18].map(sin)
  for (let j = 0, at = 0; j < height; j++) {
    const lat = 90 - view.top - ((j + 0.5) / height) * view.height
    if (lat > NORTH || lat < SOUTH) {
      at += width * 4
      continue
    }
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
function drawReach(canvas: HTMLCanvasElement, reach: Reach | null, view: View) {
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
    const lat = 90 - view.top - ((j + 0.5) / height) * view.height
    if (lat > NORTH || lat < SOUTH) {
      at += width * 4
      continue
    }
    for (let i = 0; i < width; i++, at += 4) {
      const level = levelOf(valueAt(reach.values, reach.step, lat, view.left + ((i + 0.5) / width) * view.width - 180))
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
  /** Whether a spot's station is in the log. */
  worked: (spot: Spot) => boolean
  onSpot: (spot: Spot) => void
  onPoint: (point: Point) => void
  onPin: (point: Point) => void
  /** What is under the map, also in full screen. */
  children: (full: boolean) => ReactNode
}

export function WorldMap({
  time,
  dark,
  station,
  target,
  pin,
  reach,
  spots,
  worked,
  onSpot,
  onPoint,
  onPin,
  children,
}: Props) {
  const s = useStyles()
  const root = useRef<HTMLDivElement>(null)
  const night = useRef<HTMLCanvasElement>(null)
  const area = useRef<HTMLCanvasElement>(null)
  /** How far the pin's tip is from the pointer that holds it. */
  const grab = useRef<[number, number] | null>(null)
  const [moving, setMoving] = useState<Point | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [place, setPlace] = useState<Place>(START)
  const [full, setFull] = useState(false)
  const [land, setLand] = useState<Outlines>(rough)
  /** While it moves, what is slow to draw is drawn with less detail. */
  const [busy, setBusy] = useState(false)
  const settle = useRef(0)
  /** The pointers that are down on the map, by id. */
  const held = useRef(new Map<number, { x: number; y: number }>())
  const [dragging, setDragging] = useState(false)
  /** Whether the last press moved the map, so that it doesn't also choose a place. */
  const dragged = useRef(false)
  const whole = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState<Spot[]>([])
  const sun = overhead(time)

  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, height: e.contentRect.height }))
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [])

  const { width, height } = size
  const view = viewOf(place, width && height ? width / height : 360 / MAP.tall)
  const { zoom } = placeOf(view)
  const viewKey = JSON.stringify(view)
  /** The size that the night and the reach are drawn in. */
  const detail = busy ? 0.35 : Math.min(1.5, 1600 / (width || 1))
  const canvas = { width: Math.max(1, Math.round(width * detail)), height: Math.max(1, Math.round(height * detail)) }

  // Before the browser shows the new view, so that the layers move together.
  useLayoutEffect(() => {
    if (night.current) drawNight(night.current, overhead(time), JSON.parse(viewKey) as View)
  }, [time, dark, viewKey, canvas.width, canvas.height])
  useLayoutEffect(() => {
    if (area.current) drawReach(area.current, reach, JSON.parse(viewKey) as View)
  }, [reach, dark, viewKey, canvas.width, canvas.height])

  const fine = zoom >= FINE
  useEffect(() => {
    // Without a connection it stays as it is.
    if (fine) import('./land-fine').then(setLand, () => {})
  }, [fine])
  useEffect(() => () => clearTimeout(settle.current), [])

  const move = (to: Place) => {
    setPlace(to)
    setBusy(true)
    clearTimeout(settle.current)
    settle.current = window.setTimeout(() => setBusy(false), 150)
  }

  /** Whether it was zoomed in only to fill a tall screen. */
  const filled = useRef(false)
  const open = () => {
    setFull(true)
    // Fills a tall screen instead of being a thin strip on it.
    const tall = window.innerHeight > window.innerWidth
    filled.current = tall && zoom === 1
    if (filled.current) {
      const cover = (360 / MAP.tall) * (window.innerHeight / window.innerWidth)
      setPlace({ ...START, zoom: Math.min(4, cover), x: pin ? x(pin.lon) : START.x })
    }
    // Where it isn't supported, the map still fills the window.
    void whole.current?.requestFullscreen?.().catch(() => {})
  }
  const close = () => {
    setFull(false)
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }
  useEffect(() => {
    if (!full) return
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFull(false)
    }
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('keydown', onKey)
    const { style } = document.documentElement
    const { overflow, scrollbarGutter } = style
    style.overflow = 'hidden'
    style.scrollbarGutter = 'auto'
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('keydown', onKey)
      if (filled.current) setPlace(START)
      style.overflow = overflow
      style.scrollbarGutter = scrollbarGutter
    }
  }, [full])

  /** The point on the map under a pointer. */
  const under = (e: { clientX: number; clientY: number }) => {
    const box = root.current!.getBoundingClientRect()
    return {
      x: view.left + ((e.clientX - box.left) / box.width) * view.width,
      y: view.top + ((e.clientY - box.top) / box.height) * view.height,
    }
  }
  // Added by hand, as React's can't stop the page from scrolling.
  const wheel = useRef<(e: WheelEvent) => void>(() => {})
  useEffect(() => {
    wheel.current = (e) => {
      // On the page the wheel scrolls it. A pinch on a touchpad counts as Ctrl.
      if (!full && !e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : 1)
      const pinch = e.ctrlKey && Math.abs(pixels) < 50
      move(zoomBy(view, Math.exp(-pixels * (pinch ? 0.01 : 0.002)), { zoom, ...under(e) }))
    }
  })
  useEffect(() => {
    const map = root.current!
    const onWheel = (e: WheelEvent) => wheel.current(e)
    map.addEventListener('wheel', onWheel, { passive: false })
    return () => map.removeEventListener('wheel', onWheel)
  }, [])

  const release = (id: number) => {
    held.current.delete(id)
    if (!held.current.size) setDragging(false)
  }
  /** Drags with one pointer, and zooms with two. */
  const drag = (e: { pointerId: number; clientX: number; clientY: number; currentTarget: HTMLElement }) => {
    const from = held.current.get(e.pointerId)
    if (!from) return false
    const to = { x: e.clientX, y: e.clientY }
    const others = [...held.current].filter(([id]) => id !== e.pointerId)
    if (!dragged.current) {
      if (Math.hypot(to.x - from.x, to.y - from.y) < DRAG) return true
      dragged.current = true
      setOver([])
      setDragging(true)
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    held.current.set(e.pointerId, to)
    const now = placeOf(view)
    if (!others.length) {
      move({ zoom, x: now.x - (to.x - from.x) * px, y: now.y - (to.y - from.y) * px })
      return true
    }
    const [, other] = others[0]
    const apart = (p: { x: number; y: number }) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y))
    const middle = under({ clientX: (from.x + other.x) / 2, clientY: (from.y + other.y) / 2 })
    const next = zoomBy(view, apart(to) / apart(from), { zoom, ...middle })
    const by = 360 / next.zoom / width / 2
    move({ ...next, x: next.x - (to.x - from.x) * by, y: next.y - (to.y - from.y) * by })
    return true
  }

  /** One pixel in degrees. */
  const px = width ? view.width / width : 0
  const placed = spots.filter((p): p is Spot & Point => p.lat !== undefined && p.lon !== undefined)
  const shown = placed.filter((p, i) => placed.findIndex((q) => q.lat === p.lat && q.lon === p.lon) === i)

  const pointOf = (e: { clientX: number; clientY: number }): Point => {
    const at = under(e)
    return { lon: wrap(at.x - 180), lat: Math.min(NORTH, Math.max(SOUTH, 90 - at.y)) }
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

  const box = `${view.left} ${view.top} ${view.width} ${view.height}`
  /** Where a point is in the view, in percent. */
  const across = (p: Point) => ((x(p.lon) - view.left) / view.width) * 100
  const downTo = (p: Point) => ((y(p.lat) - view.top) / view.height) * 100
  const late = !!tip && across(tip) > 70

  return (
    <div ref={whole} className={mergeClasses(s.root, full && s.full)}>
      <div
        ref={root}
        className={mergeClasses(s.map, full && s.mapFull, dragging && s.dragged)}
        style={{ touchAction: full || zoom > 1 ? 'none' : 'pan-y' }}
        role="group"
        aria-label="Map"
        tabIndex={0}
        onKeyDown={(e) => {
          const step = MOVES[e.key]
          const by = e.key === '+' || e.key === '=' ? 1.5 : e.key === '-' ? 1 / 1.5 : 0
          if (e.target !== e.currentTarget || (!step && !by) || (step && zoom === 1)) return
          e.preventDefault()
          const now = placeOf(view)
          if (by) move(zoomBy(view, by))
          else move({ zoom, x: now.x + (step[1] * 10) / zoom, y: now.y - (step[0] * 10) / zoom })
        }}
        onPointerDown={(e) => {
          if (e.button) return
          if (!held.current.size) dragged.current = false
          held.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        }}
        onPointerUp={(e) => release(e.pointerId)}
        onPointerCancel={(e) => release(e.pointerId)}
        onPointerMove={(e) => {
          if (drag(e)) return
          if (e.pointerType !== 'mouse') return
          const found = near(pointOf(e))
          if (found[0] !== over[0]) setOver(found)
        }}
        onPointerLeave={(e) => {
          setOver([])
          if (!dragged.current) release(e.pointerId)
        }}
        onClick={(e) => {
          if (dragged.current) return
          const at = pointOf(e)
          const [spot] = near(at)
          if (spot) onSpot(spot)
          else onPoint(at)
        }}
      >
        <svg className={s.layer} viewBox={box} preserveAspectRatio="none" aria-hidden="true">
          {/* Cut off where the map ends, as a full screen can be taller. */}
          <svg y={MAP.top} width={360} height={MAP.tall} viewBox={`0 ${MAP.top} 360 ${MAP.tall}`}>
            <Countries land={fine ? land : rough} />
          </svg>
        </svg>
        <canvas ref={night} className={s.layer} style={{ color: color.tertiary }} {...canvas} />
        <canvas ref={area} className={s.layer} style={{ color: color.primary }} {...canvas} />
        {px > 0 && (
          <svg
            className={s.layer}
            viewBox={box}
            preserveAspectRatio="none"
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
            {shown.map((p) => {
              // A ring if every station there was worked.
              const ring = placed.every((q) => q.lat !== p.lat || q.lon !== p.lon || worked(q))
              return (
                <circle
                  key={p.id}
                  cx={x(p.lon)}
                  cy={y(p.lat)}
                  r={(ring ? 4.5 : 5) * px}
                  fill={ring ? color.surface : color.primary}
                  stroke={ring ? color.primary : color.surface}
                  strokeWidth={(ring ? 3 : 2) * px}
                />
              )
            })}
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
            style={{ left: `${across(shownPin)}%`, top: `${downTo(shownPin)}%` }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation()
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
              e.stopPropagation()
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
              [late ? 'right' : 'left']: `${late ? 100 - across(tip) : across(tip)}%`,
              top: `${downTo(tip)}%`,
              transform: `translate(${late ? -12 : 12}px, ${downTo(tip) < 50 ? '8px' : 'calc(-100% - 8px)'})`,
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
      <div className={mergeClasses(s.bar, full && s.barFull)}>
        <div className={s.about}>{children(full)}</div>
        <div className={s.buttons}>
          <IconButton icon="remove" label="Zoom out" idle={zoom <= 1} onClick={() => move(zoomBy(view, 1 / 1.6))} />
          <IconButton icon="add" label="Zoom in" idle={zoom >= MOST} onClick={() => move(zoomBy(view, 1.6))} />
          <IconButton
            icon={full ? 'fullscreen_exit' : 'fullscreen'}
            label={full ? 'Exit full screen' : 'Full screen'}
            onClick={full ? close : open}
          />
        </div>
      </div>
    </div>
  )
}

/** The part of the map that is shown, in degrees from its top left corner. */
export interface View {
  left: number
  top: number
  width: number
  height: number
}

/** Without the ends of the Arctic and Antarctic. */
export const MAP = { top: 5, tall: 165 }

export const MOST = 16

const between = (x: number, least: number, most: number) => Math.min(most, Math.max(least, x))

/** The middle of the view, and how many times larger it is than the whole width. */
export interface Place {
  zoom: number
  x: number
  y: number
}
export const START: Place = { zoom: 1, x: 180, y: 87.5 }

/** The view for a map of this shape, kept on the map. `shape` is its width over its height. */
export function viewOf({ zoom, x, y }: Place, shape: number): View {
  const { top, tall } = MAP
  const width = 360 / zoom
  const height = width / shape
  const left = between(x - width / 2, 0, 360 - width)
  return {
    left,
    top: height >= tall ? top + (tall - height) / 2 : between(y - height / 2, top, top + tall - height),
    width,
    height,
  }
}

/** The middle of what is shown, which can differ from the place that was asked for near the sides. */
export const placeOf = ({ left, top, width, height }: View): Place => ({
  zoom: 360 / width,
  x: left + width / 2,
  y: top + height / 2,
})

/** Larger or smaller, with one point staying where it is. */
export function zoomBy(view: View, by: number, at = placeOf(view)): Place {
  const now = placeOf(view)
  const zoom = between(now.zoom * by, 1, MOST)
  const scale = now.zoom / zoom
  return { zoom, x: at.x + (now.x - at.x) * scale, y: at.y + (now.y - at.y) * scale }
}

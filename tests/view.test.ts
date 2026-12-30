import { describe, expect, it } from 'vitest'
import { MAP, START, placeOf, viewOf, zoomBy } from '../src/shack/view'

const SHAPE = 360 / MAP.tall

describe('the map view', () => {
  it('starts with the whole map', () => {
    expect(viewOf(START, SHAPE)).toEqual({ left: 0, top: 5, width: 360, height: 165 })
    // In the middle of a screen that is taller.
    expect(viewOf(START, 1.6)).toMatchObject({ left: 0, top: -25, height: 225 })
  })
  it('stays on the map', () => {
    expect(viewOf({ zoom: 4, x: 359, y: 179 }, SHAPE)).toEqual({
      left: 270,
      top: 128.75,
      width: 90,
      height: 41.25,
    })
  })
  it('keeps the point that it zooms on', () => {
    const view = viewOf(START, SHAPE)
    const at = { x: 200, y: 60 }
    const next = viewOf(zoomBy(view, 3, { zoom: 1, ...at }), SHAPE)
    expect((at.x - next.left) / next.width).toBeCloseTo((at.x - view.left) / view.width)
    expect((at.y - next.top) / next.height).toBeCloseTo((at.y - view.top) / view.height)
    expect(placeOf(viewOf(zoomBy(next, 100), SHAPE)).zoom).toBe(16)
    expect(zoomBy(next, 0.01).zoom).toBe(1)
  })
})

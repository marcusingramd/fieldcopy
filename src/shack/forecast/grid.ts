/** The bands that P.533 covers, from 2 to 30 MHz, by the frequency that is used for each. */
export const MHZ: Record<string, number> = {
  '80 m': 3.55,
  '60 m': 5.355,
  '40 m': 7.03,
  '30 m': 10.12,
  '20 m': 14.05,
  '17 m': 18.09,
  '15 m': 21.05,
  '12 m': 24.9,
  '10 m': 28.05,
}

/** The places that the map is worked out for, in degrees. */
export const [NORTH, SOUTH, WEST, EAST] = [85, -80, -180, 180]
export const STEP = 5
export const across = (step: number) => Math.ceil((EAST - WEST) / step)
export const down = (step: number) => Math.floor((NORTH - SOUTH) / step) + 1

/** From this many percent of days, the next color. */
export const LEVELS = [10, 30, 50, 70, 90]
/** How strong each color is. */
export const STRENGTHS = [0.2, 0.36, 0.52, 0.7, 0.9]
/** The place in LEVELS, or -1 below the first. */
export const levelOf = (percent: number) => LEVELS.findLastIndex((x) => percent >= x)

/** The value anywhere on the map, between the four places around it. */
export function valueAt(values: Float32Array, step: number, lat: number, lon: number): number {
  const [w, h] = [across(step), down(step)]
  const x = (lon - WEST) / step
  const y = Math.min(h - 1, Math.max(0, (NORTH - lat) / step))
  const [x0, y0] = [Math.floor(x), Math.min(h - 2, Math.floor(y))]
  const at = (i: number, j: number) => values[j * w + ((i + w) % w)]
  const [fx, fy] = [x - x0, y - y0]
  return (
    (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
    (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
  )
}

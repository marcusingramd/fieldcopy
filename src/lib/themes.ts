import { createDarkTheme, createLightTheme, webDarkTheme, webLightTheme, type Theme } from '@fluentui/react-components'
import { RAMPS } from './ramps'

export const COLORS = {
  blue: { name: 'Blue', swatch: webLightTheme.colorBrandBackground },
  teal: { name: 'Teal', swatch: RAMPS.teal[80] },
  green: { name: 'Green', swatch: RAMPS.green[80] },
  purple: { name: 'Purple', swatch: RAMPS.purple[80] },
  pink: { name: 'Pink', swatch: RAMPS.pink[80] },
  orange: { name: 'Orange', swatch: RAMPS.orange[80] },
}

export type Color = keyof typeof COLORS

const cache = new Map<string, Theme>()

export function themeFor(color: Color, dark: boolean): Theme {
  if (color === 'blue') return dark ? webDarkTheme : webLightTheme
  const key = `${color}-${dark}`
  let theme = cache.get(key)
  if (!theme) {
    // Keeps the web themes' neutrals and font; only the brand colors change.
    theme = dark ? createDarkTheme(RAMPS[color]) : createLightTheme(RAMPS[color])
    cache.set(key, theme)
  }
  return theme
}

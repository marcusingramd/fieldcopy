import { createDarkTheme, createLightTheme, webDarkTheme, webLightTheme, type Theme } from '@fluentui/react-components'
import { RAMPS } from './ramps'

export const COLORS = {
  amber: { name: 'Amber', swatch: '#ffb22e' },
  // Not called blue: that was the default before amber, saved for everyone whether chosen or not.
  classic: { name: 'Blue', swatch: webLightTheme.colorBrandBackground },
  teal: { name: 'Teal', swatch: RAMPS.teal[80] },
  green: { name: 'Green', swatch: RAMPS.green[80] },
  purple: { name: 'Purple', swatch: RAMPS.purple[80] },
  pink: { name: 'Pink', swatch: RAMPS.pink[80] },
  orange: { name: 'Orange', swatch: RAMPS.orange[80] },
}

export type Color = keyof typeof COLORS

// The colors of the logo.
const AMBER = '#ffb22e'
const INK = '#1b1d22'

/** Gives the grays of a theme a tint: cool like the logo's tile, or warm for light backgrounds. */
function tintGrays(theme: Theme, warm: boolean): Theme {
  const tint = ([, hex]: RegExpMatchArray) => {
    const v = parseInt(hex, 16)
    const parts =
      v > 0xf0
        ? warm
          ? [1, 0.985, 0.95]
          : [1, 1, 1]
        : v > 0xb0
          ? warm
            ? [1, 0.98, 0.93]
            : [0.98, 0.99, 1.03]
          : [0.96, 0.99, 1.06]
    return (
      '#' +
      parts
        .map((p) =>
          Math.min(255, Math.round(v * p))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    )
  }
  return Object.fromEntries(
    Object.entries(theme).map(([name, value]) => {
      const gray = /^color(Neutral|Subtle)/.test(name) && String(value).match(/^#([0-9a-f]{2})\1\1$/i)
      return [name, gray && !/^#(fff|000)/i.test(String(value)) ? tint(gray) : value]
    }),
  ) as unknown as Theme
}

/** Amber is too bright for white text or for thin lines on a light page, so it gets dark text and darker lines. */
const ON_AMBER: Partial<Theme> = {
  colorBrandBackground: AMBER,
  colorBrandBackgroundHover: '#f7a516',
  colorBrandBackgroundPressed: '#e09200',
  colorBrandBackgroundSelected: '#f7a516',
  colorBrandBackgroundStatic: AMBER,
  colorNeutralForegroundOnBrand: INK,
}

function amberTheme(dark: boolean): Theme {
  if (dark) {
    return {
      ...tintGrays(createDarkTheme(RAMPS.amber), false),
      ...ON_AMBER,
      colorBrandForeground1: AMBER,
      colorBrandBackground2: '#33291a',
      colorNeutralBackground1: INK,
      colorNeutralBackground1Hover: '#282b32',
      colorNeutralBackground1Pressed: '#15171b',
      colorNeutralBackground1Selected: '#2d3038',
      colorNeutralBackground2: '#22252b',
      colorNeutralBackground3: '#282b32',
      colorNeutralStroke1: '#565b67',
      colorNeutralStroke2: '#3a3e47',
    }
  }
  return {
    ...tintGrays(createLightTheme(RAMPS.amber), true),
    ...ON_AMBER,
    colorCompoundBrandBackground: '#b97a00',
    colorCompoundBrandBackgroundHover: '#a56c00',
    colorCompoundBrandBackgroundPressed: '#925f00',
    colorCompoundBrandStroke: '#b97a00',
    colorCompoundBrandStrokeHover: '#a56c00',
    colorBrandStroke1: '#b97a00',
    colorNeutralForeground1: INK,
    colorNeutralBackground1: '#fffdf8',
    colorNeutralBackground2: '#fbf6ec',
    colorNeutralBackground3: '#f7f0e2',
  }
}

const cache = new Map<string, Theme>()

export function themeFor(color: Color, dark: boolean): Theme {
  if (color === 'classic') return dark ? webDarkTheme : webLightTheme
  const key = `${color}-${dark}`
  let theme = cache.get(key)
  if (!theme) {
    // Keeps the web themes' neutrals and font; only the brand colors change.
    theme = color === 'amber' ? amberTheme(dark) : dark ? createDarkTheme(RAMPS[color]) : createLightTheme(RAMPS[color])
    cache.set(key, theme)
  }
  return theme
}

import { createDarkTheme, createLightTheme, webDarkTheme, webLightTheme, type Theme } from '@fluentui/react-components'
import { RAMPS } from './ramps'

export const COLORS = {
  spruce: { name: 'Spruce', swatch: '#2f7a5c' },
  // Not called blue: that was once the default, saved for everyone whether chosen or not.
  classic: { name: 'Blue', swatch: webLightTheme.colorBrandBackground },
  teal: { name: 'Teal', swatch: RAMPS.teal[80] },
  green: { name: 'Green', swatch: RAMPS.green[80] },
  purple: { name: 'Purple', swatch: RAMPS.purple[80] },
  pink: { name: 'Pink', swatch: RAMPS.pink[80] },
  orange: { name: 'Orange', swatch: RAMPS.orange[80] },
}

export type Color = keyof typeof COLORS

/** Fluent's theme plus the banner's own colors, which FluentProvider also turns into CSS variables. */
export type AppTheme = Theme & { heroBackground: string; heroForeground: string; heroSignal: string }

// The brand colors.
const SPRUCE = '#14382e'
const BLAZE = '#ff6a2b'
const FERN = '#2f7a5c'
const FROST = '#eaf1e6'
const NIGHT = '#0e1f1a'

const FONTS: Partial<Theme> = {
  fontFamilyBase: "'National Park Variable', 'Segoe UI', system-ui, -apple-system, sans-serif",
  fontFamilyMonospace: "'IBM Plex Mono', Consolas, 'Courier New', monospace",
  fontWeightBold: 800,
}

/** Rounder than Fluent's own, like the lettering and the logo. */
const SHAPE: Partial<Theme> = {
  borderRadiusSmall: '6px',
  borderRadiusMedium: '10px',
  borderRadiusLarge: '14px',
  borderRadiusXLarge: '20px',
}

/** Gives the grays of a theme a slight green tint. White and black stay as they are. */
function tintGrays(theme: Theme): Theme {
  const tint = (hex: string) => {
    const v = parseInt(hex, 16)
    return (
      '#' +
      [0.95, 1.01, 0.97]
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
      const gray = /^color(Neutral|Subtle)/.test(name) && /^#([0-9a-f]{2})\1\1$/i.exec(String(value))
      return [name, gray && !/^(ff|00)$/i.test(gray[1]) ? tint(gray[1]) : value]
    }),
  ) as unknown as Theme
}

/** Spruce is almost the dark page color, so buttons there are fern instead. */
function spruceTheme(dark: boolean): Theme {
  if (dark) {
    return {
      ...tintGrays(createDarkTheme(RAMPS.spruce)),
      colorBrandBackground: FERN,
      colorBrandBackgroundHover: '#286b50',
      colorBrandBackgroundPressed: '#215a43',
      colorBrandBackgroundSelected: '#286b50',
      colorBrandBackground2: SPRUCE,
      colorBrandForeground1: '#8fcdb2',
      colorNeutralForeground1: FROST,
      colorNeutralForeground2: '#cfdcd2',
      colorNeutralForeground3: '#a9bdb3',
      colorNeutralBackground1: NIGHT,
      colorNeutralBackground1Hover: '#182e27',
      colorNeutralBackground1Pressed: '#0a1713',
      colorNeutralBackground1Selected: '#1b342c',
      colorNeutralBackground2: '#142a23',
      colorNeutralBackground3: '#1a332b',
      colorNeutralBackground6: '#29463c',
      colorNeutralBackgroundDisabled: '#142a23',
      colorNeutralStrokeDisabled: '#2b463c',
      colorNeutralForegroundDisabled: '#62786e',
      colorNeutralStroke1: '#557468',
      colorNeutralStroke2: '#3c5a4e',
    }
  }
  return {
    ...tintGrays(createLightTheme(RAMPS.spruce)),
    colorBrandBackground: SPRUCE,
    colorBrandBackgroundHover: '#1d4a3d',
    colorBrandBackgroundPressed: '#0d2820',
    colorBrandBackgroundSelected: '#1d4a3d',
    colorBrandBackgroundStatic: SPRUCE,
    colorBrandBackground2: FROST,
    colorBrandForeground1: FERN,
    colorCompoundBrandBackground: FERN,
    colorCompoundBrandBackgroundHover: '#286b50',
    colorCompoundBrandBackgroundPressed: '#215a43',
    colorCompoundBrandStroke: FERN,
    colorCompoundBrandStrokeHover: '#286b50',
    colorBrandStroke1: FERN,
    colorNeutralForeground1: SPRUCE,
    colorNeutralForeground2: '#2c4a40',
    colorNeutralForeground3: '#4c6158',
    colorNeutralBackground2: '#f5f8f3',
    colorNeutralBackground3: FROST,
    colorNeutralStroke2: '#d5dfd6',
  }
}

const cache = new Map<string, AppTheme>()

export function themeFor(color: Color, dark: boolean): AppTheme {
  const key = `${color}-${dark}`
  let theme = cache.get(key)
  if (!theme) {
    const base =
      color === 'spruce'
        ? spruceTheme(dark)
        : color === 'classic'
          ? dark
            ? webDarkTheme
            : webLightTheme
          : dark
            ? createDarkTheme(RAMPS[color])
            : createLightTheme(RAMPS[color])
    theme = {
      ...base,
      ...FONTS,
      ...SHAPE,
      // The banner keeps the brand colors in light and dark, unless the user has picked another color.
      heroBackground: color === 'spruce' ? SPRUCE : base.colorBrandBackground,
      heroForeground: color === 'spruce' ? FROST : base.colorNeutralForegroundOnBrand,
      heroSignal: color === 'spruce' ? BLAZE : base.colorNeutralForegroundOnBrand,
    }
    cache.set(key, theme)
  }
  return theme
}

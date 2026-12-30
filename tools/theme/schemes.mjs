// Writes src/ui/schemes.ts: a Material 3 color scheme for each theme color, light and dark.
// Needs @material/material-color-utilities and a bundler, see the README.
import { writeFileSync } from 'node:fs'
import {
  DynamicScheme,
  Hct,
  MaterialDynamicColors,
  TonalPalette,
  argbFromHex,
  hexFromArgb,
} from '@material/material-color-utilities'

const SEEDS = {
  spruce: '#2f7a5c',
  classic: '#0f6cbd',
  teal: '#038387',
  green: '#107c10',
  purple: '#5c2e91',
  pink: '#c2397f',
  orange: '#c4501b',
}
const BLAZE = '#ff6a2b'
const ROLES = [
  'primary',
  'onPrimary',
  'primaryContainer',
  'onPrimaryContainer',
  'secondary',
  'onSecondary',
  'secondaryContainer',
  'onSecondaryContainer',
  'tertiary',
  'onTertiary',
  'tertiaryContainer',
  'onTertiaryContainer',
  'error',
  'onError',
  'errorContainer',
  'onErrorContainer',
  'surface',
  'surfaceContainerLowest',
  'surfaceContainerLow',
  'surfaceContainer',
  'surfaceContainerHigh',
  'surfaceContainerHighest',
  'onSurface',
  'onSurfaceVariant',
  'outline',
  'outlineVariant',
  'inverseSurface',
  'inverseOnSurface',
  'inversePrimary',
]
const colors = new MaterialDynamicColors()

function scheme(id, dark) {
  const { hue } = Hct.fromInt(argbFromHex(SEEDS[id]))
  const blaze = Hct.fromInt(argbFromHex(BLAZE))
  const s = new DynamicScheme({
    sourceColorHct: Hct.fromInt(argbFromHex(SEEDS[id])),
    variant: 2, // Tonal spot, with a little more color in the surfaces.
    contrastLevel: 0,
    isDark: dark,
    primaryPalette: TonalPalette.fromHueAndChroma(hue, 44),
    secondaryPalette: TonalPalette.fromHueAndChroma(hue, 20),
    tertiaryPalette:
      id === 'spruce'
        ? TonalPalette.fromHueAndChroma(blaze.hue, 60)
        : TonalPalette.fromHueAndChroma((hue + 60) % 360, 32),
    neutralPalette: TonalPalette.fromHueAndChroma(hue, dark ? 14 : 8),
    neutralVariantPalette: TonalPalette.fromHueAndChroma(hue, dark ? 16 : 12),
  })
  const success = TonalPalette.fromHueAndChroma(150, 52)
  // Material's own steps are 10, 12, 17 and 22, which look alike on a dark page.
  const steps = { surfaceContainerLow: 11, surfaceContainer: 15, surfaceContainerHigh: 20, surfaceContainerHighest: 26 }
  return {
    ...Object.fromEntries(
      ROLES.map((r) => {
        const c = colors[r]
        return [r, hexFromArgb((typeof c === 'function' ? c.call(colors) : c).getArgb(s))]
      }),
    ),
    ...(dark &&
      Object.fromEntries(Object.entries(steps).map(([r, tone]) => [r, hexFromArgb(s.neutralPalette.tone(tone))]))),
    success: hexFromArgb(success.tone(dark ? 80 : 40)),
    successContainer: hexFromArgb(success.tone(dark ? 30 : 90)),
    onSuccessContainer: hexFromArgb(success.tone(dark ? 90 : 10)),
  }
}

/** Told apart by hue, for the stations in a conversation. */
const people = (dark) =>
  [130, 45, 245, 310, 10, 195, 80, 345].map((hue) => {
    const p = TonalPalette.fromHueAndChroma(hue, 40)
    return [hexFromArgb(p.tone(dark ? 35 : 88)), hexFromArgb(p.tone(dark ? 92 : 20))]
  })

const all = Object.fromEntries(
  Object.keys(SEEDS).map((id) => [id, { light: scheme(id, false), dark: scheme(id, true) }]),
)
writeFileSync(
  process.argv[2],
  `// Made by tools/theme/schemes.mjs.\n\nexport const SEEDS = ${JSON.stringify(SEEDS)}\n\nexport const SCHEMES = ${JSON.stringify(all)}\n\n` +
    `/** Background and text for each station in a conversation. */\nexport const PEOPLE = ${JSON.stringify({ light: people(false), dark: people(true) })}\n`,
)

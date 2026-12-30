import { PEOPLE, SCHEMES, SEEDS } from './schemes'

export const COLORS = {
  spruce: { name: 'Spruce', swatch: SEEDS.spruce },
  // Not called blue: that was once the default, saved for everyone whether chosen or not.
  classic: { name: 'Blue', swatch: SEEDS.classic },
  teal: { name: 'Teal', swatch: SEEDS.teal },
  green: { name: 'Green', swatch: SEEDS.green },
  purple: { name: 'Purple', swatch: SEEDS.purple },
  pink: { name: 'Pink', swatch: SEEDS.pink },
  orange: { name: 'Orange', swatch: SEEDS.orange },
}

export type Color = keyof typeof COLORS

/** Puts a scheme's colors on the page, where the styles find them. */
export function applyTheme(id: Color, dark: boolean) {
  const scheme = SCHEMES[id][dark ? 'dark' : 'light']
  const { style } = document.documentElement
  for (const [role, value] of Object.entries(scheme)) style.setProperty(`--${role}`, value)
  PEOPLE[dark ? 'dark' : 'light'].forEach(([background, text], i) => {
    style.setProperty(`--person${i}`, background)
    style.setProperty(`--onPerson${i}`, text)
  })
  // The banner keeps the brand colors in light and dark, unless the user has picked another color.
  const [background, text, signal] =
    id === 'spruce'
      ? ['#14382e', '#eaf1e6', '#ff6a2b']
      : [scheme.primaryContainer, scheme.onPrimaryContainer, scheme.tertiary]
  style.setProperty('--hero', background)
  style.setProperty('--onHero', text)
  style.setProperty('--heroSignal', signal)
  style.colorScheme = dark ? 'dark' : 'light'
  // The bars around the installed app.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', scheme.surface)
}

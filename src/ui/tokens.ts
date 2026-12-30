import { SCHEMES } from './schemes'

type Role = keyof typeof SCHEMES.spruce.light

/** Color roles of the current scheme. See https://m3.material.io/styles/color/roles */
export const color = Object.fromEntries(
  Object.keys(SCHEMES.spruce.light).map((role) => [role, `var(--${role})`]),
) as Record<Role, string>
/** Text on something that can't be used now. */
export const disabled = `color-mix(in srgb, ${color.onSurface} 38%, transparent)`

export const shape = {
  extraSmall: '4px',
  small: '8px',
  medium: '12px',
  large: '16px',
  extraLarge: '28px',
  full: '9999px',
}

export const mono = "'IBM Plex Mono', Consolas, 'Courier New', monospace"

/** Window sizes. */
export const COMPACT = '@media (max-width: 599px)'
export const EXPANDED = '@media (min-width: 1024px)'

import { useEffect, useState } from 'react'
import { findCities, type City } from '../shack/cities'
import { readPoint, toLocator, type Point } from '../shack/geo'
import { findPlace, tidy } from '../shack/places'
import { Text, TextField, color, makeStyles, mono } from '../ui'

export const HELP = 'Enter a town, a callsign, a locator such as FM18, or coordinates such as 51.5, -0.12.'

export interface Found extends Point {
  name: string
  where?: string
  /** Whether it is only the country of a callsign. */
  rough: boolean
  city: boolean
}

const ofCity = ({ name, where, lat, lon }: City): Found => ({ name, where, lat, lon, rough: false, city: true })

/** What was typed, or the city that fits it best. */
export async function readText(text: string): Promise<Found | null> {
  const point = readPoint(text)
  if (point) return { ...point, name: toLocator(point), rough: false, city: false }
  const place = findPlace(text)
  if (place)
    return { ...place, name: tidy(text), where: place.country ?? undefined, rough: place.country !== null, city: false }
  const [city] = await findCities(text, 1).catch(() => [])
  return city ? ofCity(city) : null
}

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', flex: '1 1 240px', gap: '4px' },
  list: { display: 'grid', margin: 0, padding: 0, listStyle: 'none' },
  city: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    alignItems: 'center',
    gap: '12px',
    width: '100%',
    minHeight: '48px',
    padding: '6px 16px',
    border: 'none',
    borderRadius: '12px',
    color: color.onSurface,
    backgroundColor: 'transparent',
    font: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
    ':hover': { backgroundColor: color.surfaceContainerHighest },
  },
  name: { display: 'grid' },
  muted: { color: color.onSurfaceVariant },
  mono: { fontFamily: mono, color: color.onSurfaceVariant },
})

interface Props {
  value: string
  /** What is wrong, or empty. */
  error: string
  onChange: (value: string) => void
  onChoose: (found: Found) => void
}

/** Takes a town, coordinates, a locator or a callsign, and lists the towns that fit. */
export function PlaceField({ value, error, onChange, onChoose }: Props) {
  const s = useStyles()
  const [typed, setTyped] = useState(false)
  const [cities, setCities] = useState<City[]>([])
  useEffect(() => {
    let current = true
    const show = (found: City[]) => current && setCities(found)
    // Towns have no digits in their names, and the rest does.
    if (typed && !/\d/.test(value)) findCities(value).then(show, () => show([]))
    else show([])
    return () => {
      current = false
    }
  }, [typed, value])
  return (
    <div className={s.root}>
      <TextField
        kind="words"
        label="Town, coordinates, locator or callsign"
        value={value}
        hint={error}
        error={!!error}
        onChange={(text) => {
          setTyped(true)
          onChange(text)
        }}
      />
      {cities.length > 0 && (
        <ul className={s.list} aria-label="Towns">
          {cities.map((c) => (
            <li key={`${c.name} ${c.lat} ${c.lon}`}>
              <button
                type="button"
                className={s.city}
                onClick={() => {
                  setTyped(false)
                  onChange(c.name)
                  onChoose(ofCity(c))
                }}
              >
                <span className={s.name}>
                  <Text>{c.name}</Text>
                  <Text type="body-small" className={s.muted}>
                    {c.where}
                  </Text>
                </span>
                <span className={s.mono}>{toLocator(c)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

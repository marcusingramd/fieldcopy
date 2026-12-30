import { useEffect, useState, type FormEvent } from 'react'
import {
  Button,
  ButtonGroup,
  COMPACT,
  EXPANDED,
  Icon,
  Link,
  Select,
  Switch,
  Text,
  TextField,
  color,
  makeStyles,
  mergeClasses,
  mono,
  shape,
} from '../ui'
import { WorldMap } from '../shack/WorldMap'
import { BAND_NAMES, WEATHER, bandOf, spotsOf, useFeed, type Latest, type Spot } from '../shack/feeds'
import { AROUND_KM, bearing, distanceKm, toLocator, type Point } from '../shack/geo'
import { findPlace, tidy } from '../shack/places'
import { height, nextSun, overhead } from '../shack/sun'
import { getData, updateSettings, useData, type ShackSettings } from '../lib/store'

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' },
  columns: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '16px',
    [EXPANDED]: { gridTemplateColumns: 'minmax(0, 1fr) 380px', gap: '24px', alignItems: 'start' },
  },
  column: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' },
  card: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '12px',
    padding: '16px',
    borderRadius: shape.large,
    backgroundColor: color.surfaceContainer,
  },
  top: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '12px 40px',
    padding: '12px 24px',
    [COMPACT]: { padding: '12px 16px', gap: '12px 24px' },
  },
  stack: { display: 'grid', justifyItems: 'start' },
  utc: { fontFamily: mono, fontSize: '36px', lineHeight: '44px', fontWeight: 500 },
  time: { fontFamily: mono, fontSize: '22px', lineHeight: '44px', fontWeight: 500 },
  push: { marginLeft: 'auto', [COMPACT]: { marginLeft: 0 } },
  muted: { color: color.onSurfaceVariant },
  heading: { margin: 0 },
  head: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '4px 16px' },
  form: { display: 'flex', flexWrap: 'wrap', alignItems: 'start', gap: '12px', '& > .field': { flex: '1 1 200px' } },
  buttons: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', minHeight: '56px' },
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '4px 20px',
    color: color.onSurfaceVariant,
    '& > span': { display: 'flex', alignItems: 'center', gap: '8px' },
  },
  mark: { width: '12px', height: '12px', flexShrink: 0 },
  target: { display: 'flex', flexWrap: 'wrap', gap: '12px 32px' },
  tiles: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gap: '16px 12px',
    [COMPACT]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
  },
  figure: { display: 'flex', alignItems: 'center', gap: '6px' },
  spots: {
    [EXPANDED]: {
      position: 'sticky',
      top: '24px',
      height: 'calc(100dvh - 48px - var(--bannerHeight, 0px))',
      minHeight: '480px',
      gridTemplateRows: 'auto auto auto auto minmax(0, 1fr)',
      boxSizing: 'border-box',
    },
  },
  list: {
    margin: '0 -16px -16px',
    padding: 0,
    listStyleType: 'none',
    overflowY: 'auto',
    borderTop: `1px solid ${color.outlineVariant}`,
    borderRadius: `0 0 ${shape.large} ${shape.large}`,
    maxHeight: '480px',
    [EXPANDED]: { maxHeight: 'none' },
  },
  spot: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    gap: '0 12px',
    width: '100%',
    padding: '8px 16px',
    border: 0,
    backgroundColor: 'transparent',
    color: 'inherit',
    textAlign: 'left',
    cursor: 'pointer',
    '&[aria-pressed="true"]': { backgroundColor: color.secondaryContainer, color: color.onSecondaryContainer },
    '&:focus-visible': { outlineOffset: '-3px' },
  },
  mono: { fontFamily: mono, fontWeight: 600 },
  whole: { gridColumn: '1 / -1' },
  right: { textAlign: 'right' },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})

const change = (patch: Partial<ShackSettings>) => updateSettings({ shack: { ...getData().settings.shack, ...patch } })

const MINUTE = 60_000
function useNow(every: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let timer = 0
    // On the turn of each second or minute.
    const wait = () => {
      timer = window.setTimeout(
        () => {
          setNow(Date.now())
          wait()
        },
        every - (Date.now() % every),
      )
    }
    wait()
    return () => clearTimeout(timer)
  }, [every])
  return now
}

const utc = (time: number) => new Date(time).toISOString().slice(11, 16)

function ago(time: number, now: number) {
  const minutes = Math.max(0, Math.floor((now - time) / MINUTE))
  if (minutes < 60) return `${minutes} min`
  return minutes < 48 * 60 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 60 / 24)} days`
}

function Clocks() {
  const s = useStyles()
  const now = useNow(1000)
  const date = new Date(now)
  const day = { weekday: 'short', day: 'numeric', month: 'short' } as const
  return (
    <>
      <div className={s.stack}>
        <span className={s.utc}>{date.toISOString().slice(11, 19)}</span>
        <Text type="body-small" className={s.muted}>
          UTC, {date.toLocaleDateString(undefined, { ...day, timeZone: 'UTC' })}
        </Text>
      </div>
      <div className={s.stack}>
        <span className={s.time}>{date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
        <Text type="body-small" className={s.muted}>
          Local, {date.toLocaleDateString(undefined, day)}
        </Text>
      </div>
    </>
  )
}

const HELP = 'Enter a locator such as FM18, or a callsign.'

function StationForm({ station, units, onDone }: ShackSettings & { onDone?: () => void }) {
  const s = useStyles()
  const [text, setText] = useState(station)
  const [error, setError] = useState('')
  const save = (value: string) => {
    change({ station: tidy(value) })
    onDone?.()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (findPlace(text)) save(text)
    else setError(HELP)
  }
  const locate = () =>
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => save(toLocator({ lat: coords.latitude, lon: coords.longitude })),
      () => setError("Your location couldn't be found. Enter a locator or a callsign."),
      { timeout: 15_000, maximumAge: 60 * MINUTE },
    )
  return (
    <section className={s.card}>
      <Text as="h2" type="title-medium" className={s.heading}>
        Your station
      </Text>
      <form className={s.form} onSubmit={submit}>
        <TextField label="Locator or callsign" value={text} hint={error} error={!!error} onChange={setText} />
        <div className={s.buttons}>
          <Button submit variant="filled">
            Save
          </Button>
          {'geolocation' in navigator && (
            <Button icon="my_location" onClick={locate}>
              Use my location
            </Button>
          )}
          {onDone && (
            <Button variant="text" onClick={onDone}>
              Cancel
            </Button>
          )}
        </div>
      </form>
      <div>
        <ButtonGroup
          label="Distances in"
          options={[
            { value: 'km', label: 'Kilometers' },
            { value: 'miles', label: 'Miles' },
          ]}
          value={units}
          onChange={(value) => change({ units: value })}
        />
      </div>
    </section>
  )
}

/** When something was fetched, or that it can't be. */
function Updated({ at, failed, now }: Pick<Latest<unknown>, 'at' | 'failed'> & { now: number }) {
  const s = useStyles()
  return (
    <Text type="body-small" className={s.muted} role="status">
      {failed ? (at ? `No connection, last updated ${ago(at, now)} ago` : 'No connection') : at ? `${utc(at)} UTC` : ''}
    </Text>
  )
}

function SpaceWeather({ now }: { now: number }) {
  const s = useStyles()
  const { data, at, failed } = useFeed('weather', WEATHER)
  const show = (value: number | string | null | undefined, unit = '') => (value == null ? '–' : `${value}${unit}`)
  const level = (letter: string, value: number | null | undefined) => (value == null ? '–' : `${letter}${value}`)
  const tiles: [string, string, boolean?][] = [
    ['Solar flux', show(data?.flux)],
    ['Sunspots', show(data?.sunspots)],
    ['K index', show(data?.k == null ? null : Math.round(data.k * 10) / 10), (data?.k ?? 0) >= 5],
    ['A index', show(data?.a)],
    ['X-rays', show(data?.xray), /^[MX]/.test(data?.xray ?? '')],
    ['Solar wind', show(data?.wind, ' km/s')],
    ['Radio blackout', level('R', data?.blackout), !!data?.blackout],
    ['Magnetic storm', level('G', data?.storm), !!data?.storm],
  ]
  return (
    <section className={s.card}>
      <div className={s.head}>
        <Text as="h2" type="title-medium" className={s.heading}>
          Space weather
        </Text>
        <Updated at={at} failed={failed} now={now} />
      </div>
      <div className={s.tiles}>
        {tiles.map(([name, value, high]) => (
          <div key={name} className={s.stack}>
            <Text type="body-small" className={s.muted}>
              {name}
            </Text>
            <span className={s.figure}>
              <Text type="title-large">{value}</Text>
              {high && <Icon name="warning" size={20} label="High" style={{ color: color.error }} />}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

interface Target extends Point {
  name: string
  where?: string
  /** Only the middle of a country, so distances are rough. */
  rough: boolean
  spot?: string
}

export function Shack() {
  const s = useStyles()
  const { settings } = useData()
  const { shack } = settings
  const now = useNow(MINUTE)
  const [editing, setEditing] = useState(false)
  const [target, setTarget] = useState<Target | null>(null)
  const [search, setSearch] = useState('')
  const [missing, setMissing] = useState(false)
  const station = findPlace(shack.station)
  const sun = overhead(now)

  const { data, at, failed } = useFeed(...spotsOf(shack.source, shack.band))
  const spots = (data ?? []).filter(
    (p) => (!shack.morse || p.mode === 'CW') && (!shack.band || bandOf(p.khz) === shack.band),
  )

  const length = (km: number) =>
    `${Math.round(shack.units === 'miles' ? km / 1.609344 : km).toLocaleString()} ${shack.units === 'miles' ? 'mi' : 'km'}`
  const direction = (degrees: number) => `${String(Math.round(degrees) % 360).padStart(3, '0')}°`
  const light = (at: Point) => {
    const degrees = height(at, sun)
    return degrees > -0.833 ? 'Day' : degrees > -6 ? 'Gray line' : 'Night'
  }

  const choose = (p: Spot) => {
    if (p.lat === undefined || p.lon === undefined) return
    setTarget({
      name: p.call,
      where: p.reference ? `${p.where} (${p.reference})` : p.where,
      lat: p.lat,
      lon: p.lon,
      rough: !p.reference,
      spot: p.id,
    })
  }
  const find = (e: FormEvent) => {
    e.preventDefault()
    const place = findPlace(search)
    setMissing(!place)
    if (place)
      setTarget({ ...place, name: tidy(search), where: place.country ?? undefined, rough: place.country !== null })
  }

  const chosen = station &&
    target && {
      distance: (target.rough || station.country ? 'About ' : '') + length(distanceKm(station, target)),
      bearing: direction(bearing(station, target)),
    }

  const facts: [string, string][] = []
  if (target) {
    if (station && chosen)
      facts.push(
        ['Distance', chosen.distance],
        ['Bearing', chosen.bearing],
        [
          'Long path',
          `${direction(bearing(station, target) + 180)}, ${length(AROUND_KM - distanceKm(station, target))}`,
        ],
      )
    facts.push(['Locator', target.rough ? toLocator(target).slice(0, 4) : toLocator(target)], ['Light', light(target)])
  }
  const times = station && nextSun(station, now)

  return (
    <div className={s.root}>
      <div className={mergeClasses(s.card, s.top)}>
        <Clocks />
        {station && times && (
          <>
            {(
              [
                ['Sunrise', times.rise],
                ['Sunset', times.set],
              ] as const
            ).map(([name, time]) => (
              <div key={name} className={s.stack}>
                <span className={s.time}>{time ? utc(time) : '–'}</span>
                <Text type="body-small" className={s.muted}>
                  {name}, UTC
                </Text>
              </div>
            ))}
            <div className={s.stack}>
              <span className={s.time}>{shack.station}</span>
              <Text type="body-small" className={s.muted}>
                {light(station)}
              </Text>
            </div>
            {!editing && (
              <Button className={s.push} onClick={() => setEditing(true)}>
                Change station
              </Button>
            )}
          </>
        )}
      </div>
      {(!station || editing) && <StationForm {...shack} onDone={station ? () => setEditing(false) : undefined} />}
      <div className={s.columns}>
        <div className={s.column}>
          <WorldMap
            time={now}
            dark={`${settings.theme} ${settings.color}`}
            station={station}
            target={target}
            spots={spots}
            onSpot={choose}
            onPoint={(p) => setTarget({ ...p, name: toLocator(p), rough: false })}
          />
          <Text type="body-small" className={s.legend}>
            <span>
              <span className={s.mark} style={{ borderRadius: '50%', backgroundColor: color.primary }} />
              Spots
            </span>
            {station && (
              <span>
                <span className={s.mark} style={{ borderRadius: '2px', backgroundColor: color.onSurface }} />
                Your station
              </span>
            )}
            <span>
              <span className={s.mark} style={{ borderRadius: '50%', backgroundColor: '#ffc53d' }} />
              Sun overhead
            </span>
            <span>
              <span className={s.mark} style={{ borderRadius: '2px', backgroundColor: color.tertiary, opacity: 0.6 }} />
              Gray line
            </span>
          </Text>
          <section className={s.card}>
            <Text as="h2" type="title-medium" className={s.heading}>
              Distance and bearing
            </Text>
            <form className={s.form} onSubmit={find}>
              <TextField
                label="Locator or callsign"
                value={search}
                hint={missing ? HELP : undefined}
                error={missing}
                onChange={setSearch}
              />
              <div className={s.buttons}>
                <Button submit variant="tonal">
                  Find
                </Button>
              </div>
            </form>
            {target && (
              <>
                <div className={s.stack}>
                  <Text type="title-large" className={s.mono}>
                    {target.name}
                  </Text>
                  {target.where && <Text className={s.muted}>{target.where}</Text>}
                </div>
                <div className={s.target}>
                  {facts.map(([name, value]) => (
                    <div key={name} className={s.stack}>
                      <Text type="body-small" className={s.muted}>
                        {name}
                      </Text>
                      <Text type="title-medium">{value}</Text>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
          <SpaceWeather now={now} />
        </div>
        <section className={mergeClasses(s.card, s.spots)}>
          <div className={s.head}>
            <Text as="h2" type="title-medium" className={s.heading}>
              On the air
            </Text>
            <Updated at={at} failed={failed} now={now} />
          </div>
          <ButtonGroup
            fill
            label="Spots from"
            options={[
              { value: 'dx', label: 'DX' },
              { value: 'pota', label: 'POTA' },
              { value: 'sota', label: 'SOTA' },
            ]}
            value={shack.source}
            onChange={(source) => change({ source })}
          />
          <Select
            label="Band"
            value={shack.band}
            onChange={(band) => change({ band })}
            options={[{ value: '', label: 'All bands' }, ...BAND_NAMES.map((b) => ({ value: b, label: b }))]}
          />
          <Switch label="Morse only" checked={shack.morse} onChange={(morse) => change({ morse })} />
          {spots.length ? (
            <ul className={s.list}>
              {spots.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={mergeClasses('state', s.spot)}
                    aria-pressed={target?.spot === p.id}
                    onClick={() => choose(p)}
                  >
                    <Text type="body-large" className={mergeClasses(s.mono, s.cut)}>
                      {p.call}
                    </Text>
                    <Text type="body-large" className={mergeClasses(s.mono, s.right)}>
                      {p.khz.toFixed(1)}
                    </Text>
                    <Text type="body-small" className={s.cut}>
                      {p.reference ? `${p.reference}, ${p.where}` : p.where}
                    </Text>
                    <Text type="body-small" className={s.right}>
                      {[p.mode, ago(p.time, now)].filter(Boolean).join(', ')}
                    </Text>
                    {target?.spot === p.id && chosen && (
                      <Text type="title-small" className={s.whole}>
                        {chosen.distance} at {chosen.bearing}
                      </Text>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Text className={s.muted}>{data ? 'No spots right now.' : failed ? '' : 'Loading…'}</Text>
          )}
        </section>
      </div>
      <Text type="body-small" className={s.muted}>
        Spots come from{' '}
        <Link href="https://www.hamqth.com" external>
          HamQTH
        </Link>
        ,{' '}
        <Link href="https://pota.app" external>
          POTA
        </Link>{' '}
        and{' '}
        <Link href="https://www.sota.org.uk" external>
          SOTA
        </Link>
        , and space weather from{' '}
        <Link href="https://www.swpc.noaa.gov" external>
          NOAA
        </Link>
        . These sites can see your IP address, but your station's location is not sent to them.
      </Text>
    </div>
  )
}

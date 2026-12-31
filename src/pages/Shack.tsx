import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { HELP, PlaceField, readText, type Found } from '../components/PlaceField'
import { ContactDialog, type Draft } from '../components/ContactForm'
import { MODES as MODES_LOGGED, bandFor, baseCall, workedBands } from '../log/contact'
import { useLog } from '../log/log'
import {
  Button,
  ButtonGroup,
  COMPACT,
  EXPANDED,
  Icon,
  Link,
  Message,
  Select,
  Slider,
  Switch,
  Text,
  color,
  makeStyles,
  mergeClasses,
  mono,
  shape,
} from '../ui'
import { WorldMap } from '../shack/WorldMap'
import { BAND_NAMES, SUNSPOTS, WEATHER, bandOf, spotsOf, useFeed, type Latest, type Spot } from '../shack/feeds'
import type { SpaceWeather as Weather } from '../shack/feeds'
import { ForecastChart, ForecastLegend } from '../shack/forecast/BandForecast'
import { MHZ } from '../shack/forecast/grid'
import { useForecast } from '../shack/forecast/useForecast'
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
  actions: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '4px 20px',
    color: color.onSurfaceVariant,
    '& > span': { display: 'flex', alignItems: 'center', gap: '8px' },
  },
  mark: { width: '12px', height: '12px', flexShrink: 0 },
  fields: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gap: '12px',
    [COMPACT]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
  },
  hour: { display: 'flex', alignItems: 'center', gap: '16px', '& > .slider': { flex: 1 }, minHeight: '40px' },
  clock: { width: '84px', flexShrink: 0 },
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
  call: { display: 'flex', alignItems: 'center', gap: '6px', '& > svg': { flexShrink: 0 } },
  log: {
    padding: '4px 16px 12px',
    backgroundColor: color.secondaryContainer,
    '& > .button': { backgroundColor: color.surface, color: color.onSurface },
  },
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

function StationForm({ station, units, onDone }: ShackSettings & { onDone?: () => void }) {
  const s = useStyles()
  const [text, setText] = useState(station)
  const [error, setError] = useState('')
  const save = (value: string) => {
    change({ station: tidy(value) })
    onDone?.()
  }
  // A callsign or a rough locator stays as it was typed.
  const choose = (found: Found) => save(findPlace(text) && !found.city ? text : toLocator(found))
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const found = await readText(text)
    if (found) choose(found)
    else setError(HELP)
  }
  const locate = () =>
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => save(toLocator({ lat: coords.latitude, lon: coords.longitude })),
      () => setError("Your location couldn't be found. Enter it instead."),
      { timeout: 15_000, maximumAge: 60 * MINUTE },
    )
  return (
    <section className={s.card}>
      <Text as="h2" type="title-medium" className={s.heading}>
        Your station
      </Text>
      <form className={s.form} onSubmit={submit}>
        <PlaceField value={text} error={error} onChange={setText} onChoose={choose} />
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

function SpaceWeather({ data, at, failed, now }: Latest<Weather> & { now: number }) {
  const s = useStyles()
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

/** The signal that each mode needs, in dB over the noise in 1 Hz. */
const MODES = {
  morse: { name: 'Morse', needed: 24 },
  voice: { name: 'Voice', needed: 38 },
  ft8: { name: 'FT8', needed: 13 },
}
const WATTS = [5, 10, 25, 50, 100, 200, 400, 1000]
const ANTENNAS = [
  { value: '0', label: 'Vertical or low wire' },
  { value: '2', label: 'Dipole' },
  { value: '7', label: 'Beam' },
]
/** P.533 is based on the older sunspot number, which is about 0.7 of the one in use since 2015. */
const OLDER = 0.7
/** About the middle of the solar cycle, for when NOAA's forecast can't be had. */
const TYPICAL = 80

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
  /** Where the pin was moved, or null while it is at the station. */
  const [moved, setMoved] = useState<Point | null>(null)
  const pin = moved ?? station
  const rough = !moved && !!station?.country
  /** The hour that the forecast is for, or null for the current one. */
  const [chosenHour, setHour] = useState<number | null>(null)
  const sun = overhead(now)

  const { data, at, failed } = useFeed(...spotsOf(shack.source, shack.band))
  const spots = (data ?? []).filter(
    (p) => (!shack.morse || p.mode === 'CW') && (!shack.band || bandOf(p.khz) === shack.band),
  )

  const { contacts, activations } = useLog()
  const worked = useMemo(() => workedBands(contacts), [contacts])
  /** Whether a station is in the log, on the same band or only on others. */
  const workedOn = (p: Spot): 'band' | 'other' | null => {
    const bands = worked.get(baseCall(p.call))
    return bands ? (bands.has(bandFor(p.khz)) ? 'band' : 'other') : null
  }
  const [draft, setDraft] = useState<Draft | null>(null)

  const weather = useFeed('weather', WEATHER)
  const { data: cycle } = useFeed('sunspots', SUNSPOTS)
  const today = new Date(now)
  const sunspots = Math.round((cycle?.[today.toISOString().slice(0, 7)] ?? TYPICAL) * OLDER)
  const thisHour = today.getUTCHours()
  const hour = chosenHour ?? thisHour
  const reachBand = shack.reachBand in MHZ ? shack.reachBand : '20 m'
  const {
    chart,
    reach,
    failed: noForecast,
  } = useForecast({
    conditions: {
      month: today.getUTCMonth() + 1,
      sunspots: Math.max(1, sunspots),
      power: 10 * Math.log10(shack.watts / 1000) + shack.gain,
      needed: MODES[shack.mode].needed,
    },
    from: pin && { lat: pin.lat, lon: pin.lon },
    to: target && { lat: target.lat, lon: target.lon },
    reach: shack.reach ? { band: reachBand, hour } : null,
  })
  const disturbed = !!weather.data && ((weather.data.k ?? 0) >= 5 || !!weather.data.blackout || !!weather.data.storm)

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
  const show = ({ lat, lon, name, where, rough }: Found) => {
    setMissing(false)
    setTarget({ lat, lon, name, where, rough })
  }
  const find = async (e: FormEvent) => {
    e.preventDefault()
    const found = await readText(search)
    if (found) show(found)
    else setMissing(true)
  }

  const chosen = pin &&
    target && {
      distance: (target.rough || rough ? 'About ' : '') + length(distanceKm(pin, target)),
      bearing: direction(bearing(pin, target)),
    }

  const facts: [string, string][] = []
  if (target) {
    if (pin && chosen)
      facts.push(
        ['Distance', chosen.distance],
        ['Bearing', chosen.bearing],
        ['Long path', `${direction(bearing(pin, target) + 180)}, ${length(AROUND_KM - distanceKm(pin, target))}`],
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
            time={chosenHour === null ? now : new Date(now).setUTCHours(chosenHour, 0, 0, 0)}
            dark={`${settings.theme} ${settings.color}`}
            station={station}
            target={target}
            pin={pin}
            reach={reach}
            spots={spots}
            worked={(p) => !!workedOn(p)}
            onSpot={choose}
            onPoint={(p) => setTarget({ ...p, name: toLocator(p), rough: false })}
            onPin={setMoved}
          >
            {(full) => (
              <>
                <Text type="body-small" className={s.legend}>
                  <span>
                    <span className={s.mark} style={{ borderRadius: '50%', backgroundColor: color.primary }} />
                    Spots
                  </span>
                  {spots.some(workedOn) && (
                    <span>
                      <span
                        className={s.mark}
                        style={{
                          borderRadius: '50%',
                          border: `3px solid ${color.primary}`,
                          backgroundColor: color.surface,
                        }}
                      />
                      Worked
                    </span>
                  )}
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
                    <span
                      className={s.mark}
                      style={{ borderRadius: '2px', backgroundColor: color.tertiary, opacity: 0.6 }}
                    />
                    Gray line
                  </span>
                </Text>
                {pin && shack.reach && <ForecastLegend band={reachBand} />}
                {full && target && chosen && (
                  <Text type="title-small">
                    {target.name}: {chosen.distance} at {chosen.bearing}
                  </Text>
                )}
              </>
            )}
          </WorldMap>
          <section className={s.card}>
            <div className={s.head}>
              <Text as="h2" type="title-medium" className={s.heading}>
                Band forecast
              </Text>
              {pin && (
                <Text type="body-small" className={s.muted}>
                  {today.toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' })}, from{' '}
                  {moved ? toLocator(moved) : shack.station}
                </Text>
              )}
            </div>
            <div className={s.fields}>
              <Select
                label="Band"
                value={reachBand}
                onChange={(band) => change({ reachBand: band })}
                options={Object.keys(MHZ).map((b) => ({ value: b, label: b }))}
              />
              <Select
                label="Mode"
                value={shack.mode}
                onChange={(mode) => change({ mode: mode as ShackSettings['mode'] })}
                options={Object.entries(MODES).map(([value, { name }]) => ({ value, label: name }))}
              />
              <Select
                label="Power"
                value={String(shack.watts)}
                onChange={(watts) => change({ watts: Number(watts) })}
                options={WATTS.map((w) => ({ value: String(w), label: `${w} W` }))}
              />
              <Select
                label="Antenna"
                value={String(shack.gain)}
                onChange={(gain) => change({ gain: Number(gain) })}
                options={ANTENNAS}
              />
            </div>
            <div className={s.hour}>
              <Text type="title-small" className={s.clock}>
                {String(hour).padStart(2, '0')}:00 UTC
              </Text>
              <Slider
                label="Hour"
                text={`${hour}:00 UTC`}
                min={0}
                max={23}
                step={1}
                value={hour}
                onChange={(h) => setHour(h)}
              />
              <Button idle={chosenHour === null} onClick={() => setHour(null)}>
                Now
              </Button>
            </div>
            <Switch label="Show reach on the map" checked={shack.reach} onChange={(on) => change({ reach: on })} />
            {noForecast && <Message tone="error">The forecast couldn't load. Check your connection.</Message>}
            {disturbed && (
              <Message tone="warning">
                The sun is disturbing radio at the moment, so bands may be worse than in the forecast.
              </Message>
            )}
            {!pin ? (
              <Text className={s.muted}>Enter your station, or choose a place on the map and move the pin there.</Text>
            ) : !target ? (
              <Text className={s.muted}>Choose a station or a place on the map to see every band by hour.</Text>
            ) : (
              chart && (
                <>
                  <Text type="title-small">To {target.name}</Text>
                  <ForecastChart
                    chart={chart}
                    band={reachBand}
                    hour={hour}
                    now={thisHour}
                    onChoose={(band, h) => {
                      change({ reachBand: band })
                      setHour(h === thisHour ? null : h)
                    }}
                  />
                </>
              )
            )}
            {pin && target && <ForecastLegend />}
            {(moved || target) && (
              <div className={s.actions}>
                {target && (
                  <Button onClick={() => setMoved({ lat: target.lat, lon: target.lon })}>
                    Move pin to {target.name}
                  </Button>
                )}
                {moved && station && <Button onClick={() => setMoved(null)}>Move pin to your station</Button>}
              </div>
            )}
          </section>
          <section className={s.card}>
            <Text as="h2" type="title-medium" className={s.heading}>
              Distance and bearing
            </Text>
            <form className={s.form} onSubmit={find}>
              <PlaceField value={search} error={missing ? HELP : ''} onChange={setSearch} onChoose={show} />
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
          <SpaceWeather {...weather} now={now} />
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
                    <Text type="body-large" className={mergeClasses(s.mono, s.cut, s.call)}>
                      {p.call}
                      {workedOn(p) && (
                        <Icon
                          name={workedOn(p) === 'band' ? 'check_circle' : 'check'}
                          size={18}
                          label={workedOn(p) === 'band' ? 'Worked on this band' : 'Worked on another band'}
                        />
                      )}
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
                  {target?.spot === p.id && (
                    <div className={s.log}>
                      <Button
                        icon="add"
                        onClick={() =>
                          setDraft({
                            call: p.call,
                            khz: p.khz,
                            mode: MODES_LOGGED.includes(p.mode) ? p.mode : undefined,
                            reference: p.reference ?? '',
                          })
                        }
                      >
                        Log contact
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Text className={s.muted}>{data ? 'No spots right now.' : failed ? '' : 'Loading…'}</Text>
          )}
        </section>
      </div>
      {draft && (
        <ContactDialog
          draft={draft}
          activation={activations.find((a) => a.to === null)}
          onClose={() => setDraft(null)}
        />
      )}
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
        . The band forecast uses the ITU's{' '}
        <Link href="https://www.itu.int/rec/R-REC-P.533/en" external>
          P.533
        </Link>{' '}
        method, for typical conditions in the month. These sites can see your IP address, but your station's location is
        not sent to them.
      </Text>
    </div>
  )
}

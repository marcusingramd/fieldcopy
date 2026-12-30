import { useState } from 'react'
import { Text, color, makeStyles, mergeClasses } from '../../ui'
import { LEVELS, STRENGTHS, levelOf } from './grid'
import type { Chart } from './useForecast'

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' },
  table: {
    width: '100%',
    tableLayout: 'fixed',
    borderCollapse: 'separate',
    borderSpacing: '2px',
    '& th': { padding: 0, fontWeight: 400, fontSize: '12px', color: color.onSurfaceVariant, textAlign: 'left' },
    '& th[scope="col"]': { overflow: 'visible', whiteSpace: 'nowrap' },
    '& td': { padding: 0 },
  },
  bands: { width: '40px' },
  cell: {
    display: 'block',
    width: '100%',
    height: '24px',
    padding: 0,
    border: 0,
    borderRadius: '3px',
    cursor: 'pointer',
    '&:hover': { outline: `2px solid ${color.onSurface}` },
  },
  chosen: { outline: `2px solid ${color.onSurface}` },
  now: { fontWeight: '700 !important', color: `${color.onSurface} !important` },
  legend: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px', color: color.onSurfaceVariant },
  scale: { display: 'flex', gap: '2px', '& span': { width: '24px', height: '12px', borderRadius: '2px' } },
})

/** The same steps as on the map. */
const shade = (level: number) =>
  `color-mix(in srgb, ${color.primary} ${level < 0 ? 0 : STRENGTHS[level] * 100}%, ${color.surfaceContainerHighest})`

/** With a band, it is for the map. */
export function ForecastLegend({ band }: { band?: string }) {
  const s = useStyles()
  return (
    <Text type="body-small" className={s.legend}>
      {band ? `Days ${band} should reach` : 'Days it should work'}: {LEVELS[0]}%
      <span className={s.scale}>
        {LEVELS.map((x, i) => (
          <span key={x} style={{ backgroundColor: shade(i) }} />
        ))}
      </span>
      {LEVELS.at(-1)}%
    </Text>
  )
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00 UTC`

interface Props {
  chart: Chart
  band: string
  hour: number
  now: number
  onChoose: (band: string, hour: number) => void
}

/** Each band by hour of the day, with the one that is on the map marked. */
export function ForecastChart({ chart, band, hour, now, onChoose }: Props) {
  const s = useStyles()
  const [over, setOver] = useState<[string, number] | null>(null)
  const [shownBand, shownHour] = over ?? [band, hour]
  const percent = chart[shownBand]?.[shownHour]
  return (
    <div className={s.root}>
      <table className={s.table} onPointerLeave={() => setOver(null)}>
        <thead>
          <tr>
            <th className={s.bands} />
            {HOURS.map((h) => (
              <th key={h} scope="col" className={h === now ? s.now : undefined} aria-label={clock(h)}>
                {h % 6 === 0 ? String(h).padStart(2, '0') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Object.entries(chart).map(([name, values]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {values.map((value, h) => (
                <td key={h}>
                  <button
                    type="button"
                    // The same can be chosen above with the keyboard.
                    tabIndex={-1}
                    className={mergeClasses(s.cell, name === band && h === hour && s.chosen)}
                    style={{ backgroundColor: shade(levelOf(value)) }}
                    aria-label={`${Math.round(value)}%`}
                    onPointerEnter={() => setOver([name, h])}
                    onClick={() => onChoose(name, h)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {percent !== undefined && (
        <Text type="title-small">
          {shownBand} at {clock(shownHour)}: {Math.round(percent)}% of days
        </Text>
      )}
    </div>
  )
}

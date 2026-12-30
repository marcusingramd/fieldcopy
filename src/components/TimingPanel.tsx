import { Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import {
  KINDS,
  STANDARD,
  ditLength,
  keyedWpm,
  standardMarks,
  typical,
  type Kind,
  type Mark,
  type Timing,
} from '../lib/timing'
import type { KeyingSettings } from '../lib/store'

/** Within this much of the standard counts as good. */
const TOLERANCE = 0.25

const useStyles = makeStyles({
  root: {
    display: 'grid',
    gap: '10px',
    width: '100%',
    maxWidth: '480px',
    padding: '12px 16px',
    boxSizing: 'border-box',
    borderRadius: tokens.borderRadiusLarge,
    backgroundColor: tokens.colorNeutralBackground2,
    fontVariantNumeric: 'tabular-nums',
    fontSize: tokens.fontSizeBase200,
    lineHeight: tokens.lineHeightBase200,
    '@media (max-width: 599px)': { padding: '10px 12px' },
  },
  wide: { maxWidth: 'none' },
  speed: { display: 'flex', justifyContent: 'space-between', gap: '4px 12px', flexWrap: 'wrap' },
  strips: { display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '4px 12px', alignItems: 'center' },
  strip: { position: 'relative', height: '10px' },
  mark: { position: 'absolute', height: '100%', borderRadius: '2px', backgroundColor: tokens.colorNeutralForeground3 },
  yours: { backgroundColor: tokens.colorCompoundBrandBackground },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    '& th': { fontWeight: tokens.fontWeightRegular, textAlign: 'right', padding: '1px 0 1px 8px' },
    '& td': { textAlign: 'right', padding: '1px 0 1px 8px', whiteSpace: 'nowrap' },
    '& th:first-child': { textAlign: 'left', paddingLeft: 0 },
  },
  verdict: { width: '72px' },
  muted: { color: tokens.colorNeutralForeground3 },
  good: { color: tokens.colorPaletteGreenForeground1 },
  off: { color: tokens.colorPaletteRedForeground1 },
})

const ms = (seconds: number) => `${Math.round(seconds * 1000)} ms`
const speed = (wpm: number) => `${Math.round(wpm)} WPM (${Math.round(wpm * 5)} CPM)`

function verdict(yours: number, standard: number) {
  const ratio = yours / standard
  if (ratio > 1 + TOLERANCE) return 'Too long'
  // The same factor either way.
  return ratio < 1 / (1 + TOLERANCE) ? 'Too short' : 'Good'
}

interface Props {
  timing: Timing
  keying: KeyingSettings
  /** What there is to measure. */
  kinds: Kind[]
  /** Leaves out the last character. */
  summary?: boolean
  /** Fills the space it is in. */
  wide?: boolean
}

/** The user's timing beside the standard at the chosen speed. */
export function TimingPanel({ timing, keying, kinds, summary, wide }: Props) {
  const s = useStyles()
  const dit = ditLength(keying)
  const wpm = keyedWpm(timing)
  const straight = keying.type === 'straight'
  // The keyer times dits, dahs and the gaps inside letters for paddles.
  const rows = KINDS.filter((k) => kinds.includes(k) && (straight || k === 'letter' || k === 'word'))
  const { last } = timing
  const standard = last ? standardMarks(last.code, dit) : []
  const end = (marks: Mark[]) => (marks.length ? marks[marks.length - 1].start + marks[marks.length - 1].length : 0)
  const width = Math.max(end(standard), end(last?.marks ?? []), dit * 9)

  const strip = (marks: Mark[], className?: string) => (
    <div className={s.strip}>
      {marks.map((m, i) => (
        <span
          key={i}
          className={mergeClasses(s.mark, className)}
          style={{ left: `${(m.start / width) * 100}%`, width: `${(m.length / width) * 100}%` }}
        />
      ))}
    </div>
  )

  return (
    <div className={mergeClasses(s.root, wide && s.wide)}>
      <div className={s.speed}>
        <Text size={200} weight="semibold">
          Your speed: {wpm ? speed(wpm) : '–'}
        </Text>
        <Text size={200} className={s.muted}>
          Set to {keying.wpm} WPM
        </Text>
      </div>
      {straight && !summary && last && (
        <div className={s.strips} aria-hidden="true">
          <span>You</span>
          {strip(last?.marks ?? [], s.yours)}
          <span className={s.muted}>Standard</span>
          {strip(standard)}
        </div>
      )}
      {rows.length > 0 && (
        <table className={s.table}>
          <thead className={s.muted}>
            <tr>
              <th scope="col">Timing</th>
              <th scope="col">You</th>
              <th scope="col">Standard</th>
              <th scope="col" className={s.verdict} aria-label="Result" />
            </tr>
          </thead>
          <tbody>
            {rows.map((kind) => {
              const yours = typical(timing.recent[kind])
              const target = STANDARD[kind].dits * dit
              const result = yours === null ? '' : verdict(yours, target)
              return (
                <tr key={kind}>
                  <th scope="row">{STANDARD[kind].name}</th>
                  <td>{yours === null ? '–' : ms(yours)}</td>
                  <td className={s.muted}>{ms(target)}</td>
                  <td className={result === 'Good' ? s.good : s.off}>{result}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}

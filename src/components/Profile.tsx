import { useState } from 'react'
import { Button, Input, Link, ProgressBar, Text, makeStyles, tokens } from '@fluentui/react-components'
import { Edit20Regular, LockClosed20Regular } from '@fluentui/react-icons'
import { ALL_CODES, isLearned } from '../lib/codes'
import { MODES, isDone, isMastered } from '../lib/levels'
import { ALL_CHARS } from '../lib/morse'
import { NAME_LENGTH, updateName, useData } from '../lib/store'
import { ROUND } from '../lib/words'

const useStyles = makeStyles({
  root: {
    marginBottom: '48px',
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '20px',
  },
  top: { display: 'flex', alignItems: 'center', gap: '8px', minHeight: '32px' },
  heading: { margin: 0, minWidth: 0, overflowWrap: 'anywhere' },
  form: { display: 'flex', gap: '8px', flex: 1, maxWidth: '400px' },
  input: { flex: 1, minWidth: 0 },
  push: { marginLeft: 'auto', flexShrink: 0 },
  mastered: { display: 'grid', gap: '8px' },
  line: { display: 'flex', justifyContent: 'space-between', gap: '16px', '& > :last-child': { whiteSpace: 'nowrap' } },
  stats: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    gap: '12px',
    margin: 0,
    '@media (max-width: 599px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
  },
  stat: {
    display: 'flex',
    flexDirection: 'column-reverse',
    justifyContent: 'flex-end',
    padding: '12px 16px',
    borderRadius: tokens.borderRadiusLarge,
    backgroundColor: tokens.colorNeutralBackground2,
    '& dt': { color: tokens.colorNeutralForeground3 },
    '& dd': {
      margin: 0,
      fontSize: tokens.fontSizeHero700,
      lineHeight: tokens.lineHeightHero700,
      fontWeight: tokens.fontWeightSemibold,
      fontVariantNumeric: 'tabular-nums',
    },
  },
  muted: { color: tokens.colorNeutralForeground3 },
  notice: { textAlign: 'justify', '@media (max-width: 599px)': { textAlign: 'left' } },
  local: { display: 'flex', gap: '8px', '& svg': { flexShrink: 0 } },
})

/** Name, progress and best scores. */
export function Profile({ onStart }: { onStart: () => void }) {
  const s = useStyles()
  const { name, progress } = useData()
  const [draft, setDraft] = useState<string | null>(null)
  const { mode, best } = progress
  const { levels } = MODES[mode]
  const mastered = ALL_CHARS.filter((c) => isMastered(progress, c)).length
  const done = levels.filter((_, i) => isDone(progress, mode, i)).length
  const practiced = progress.experience === 'alphabet'
  const fresh = !practiced && !Object.keys(progress.chars).length && !Object.keys(progress.codes).length

  const bars = [
    { label: 'Characters mastered', value: mastered, max: ALL_CHARS.length },
    {
      label: 'Prosigns, Q-codes and abbreviations learned',
      value: ALL_CODES.filter((c) => isLearned(progress, c.id)).length,
      max: ALL_CODES.length,
    },
  ]
  const stats = [
    practiced
      ? { label: 'Speed (WPM)', value: best.speed || '–' }
      : { label: 'Levels complete', value: `${done}/${levels.length}` },
    { label: 'Falling signals', value: best.falling || '–' },
    { label: 'Word copy', value: best.words ? `${best.words}/${ROUND}` : '–' },
    { label: 'Callsigns', value: best.callsigns ? `${best.callsigns}/${ROUND}` : '–' },
    { label: 'Keyed characters', value: best.keyedCharacters ? `${best.keyedCharacters}%` : '–' },
    { label: 'Keyed words', value: best.keyedWords ? `${best.keyedWords}%` : '–' },
  ]

  return (
    <section className={s.root}>
      <div className={s.top}>
        {draft === null ? (
          <>
            <Text as="h2" size={500} weight="semibold" className={s.heading}>
              {name || (fresh ? 'Welcome' : 'Progress')}
            </Text>
            {name ? (
              <Button
                appearance="subtle"
                icon={<Edit20Regular />}
                aria-label="Change name"
                onClick={() => setDraft(name)}
              />
            ) : (
              <Button appearance="subtle" icon={<Edit20Regular />} onClick={() => setDraft('')}>
                Set name
              </Button>
            )}
          </>
        ) : (
          <form
            className={s.form}
            onSubmit={(e) => {
              e.preventDefault()
              updateName(draft)
              setDraft(null)
            }}
            onKeyDown={(e) => e.key === 'Escape' && setDraft(null)}
          >
            <Input
              className={s.input}
              autoFocus
              autoComplete="off"
              aria-label="Your name"
              placeholder="Your name"
              maxLength={NAME_LENGTH}
              value={draft}
              onChange={(_, d) => setDraft(d.value)}
            />
            <Button type="submit" appearance="primary">
              Save
            </Button>
          </form>
        )}
        {draft === null &&
          (fresh ? (
            <Button appearance="primary" className={s.push} onClick={onStart}>
              Start level 1
            </Button>
          ) : (
            <Button as="a" href={practiced ? '#activities' : '#learn'} appearance="primary" className={s.push}>
              {practiced ? 'Practice' : 'Continue'}
            </Button>
          ))}
      </div>
      {fresh ? (
        <Text size={400} className={s.notice}>
          Start with your first two letters, {[...levels[0]].slice(0, 2).join(' and ')}, or read about how Morse code
          works below. Your scores will show here once you have finished some practice.
        </Text>
      ) : (
        <>
          {bars.map((b) => (
            <div key={b.label} className={s.mastered}>
              <div className={s.line}>
                <Text>{b.label}</Text>
                <Text>
                  {b.value} of {b.max}
                </Text>
              </div>
              <ProgressBar value={b.value / b.max} thickness="large" aria-label={b.label} />
            </div>
          ))}
          <dl className={s.stats}>
            {stats.map((x) => (
              <div key={x.label} className={s.stat}>
                <dt>{x.label}</dt>
                <dd>{x.value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <div className={s.local}>
        <LockClosed20Regular />
        <Text className={s.notice}>
          Your name, progress and settings are only saved in this browser, on this device. Nothing is uploaded. If you
          clear your browser data they will be deleted, so it's a good idea to export a backup in{' '}
          <Link inline href="#options">
            Settings
          </Link>
          .
        </Text>
      </div>
    </section>
  )
}

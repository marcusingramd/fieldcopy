import type { ReactNode } from 'react'
import { Button, ButtonGroup, Icon, Progress, Text, color, disabled, makeStyles, mergeClasses } from '../ui'
import { CodeText } from '../components/CodeText'
import { Box, Boxes } from '../components/Box'
import { HowToLearn } from '../components/Guide'
import {
  ALL_CODES,
  CODE_GROUPS,
  CODE_LEVELS,
  isCodeLevelDone,
  isCodeLevelUnlocked,
  isLearned,
  type CodeGroup,
} from '../lib/codes'
import { MODES, isDone, isUnlocked, masteredCount, type Mode } from '../lib/levels'
import { ALL_CHARS } from '../lib/morse'
import { updateProgress, useData } from '../lib/store'

const useStyles = makeStyles({
  top: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px 16px',
    marginBottom: '16px',
  },
  bar: { flexBasis: '100%' },
  guide: { marginBottom: '16px' },
  muted: { color: color.onSurfaceVariant },
  row: {
    display: 'grid',
    gridTemplateColumns: '32px 1fr auto 88px',
    alignItems: 'center',
    gap: '12px',
    minHeight: '64px',
    padding: '0 12px 0 20px',
    '@media (max-width: 599px)': { gridTemplateColumns: '20px 1fr auto auto', padding: '0 8px 0 16px' },
  },
  group: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px', marginBottom: '32px' },
  heading: { margin: 0 },
  codes: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '2px 16px',
    padding: '8px 0',
    fontSize: '16px',
    lineHeight: '24px',
    fontWeight: 600,
  },
  chars: { letterSpacing: '0.35em' },
  locked: { color: disabled },
  score: { display: 'flex', alignItems: 'center', gap: '6px', fontVariantNumeric: 'tabular-nums' },
  done: { color: color.success },
  action: { display: 'flex', justifyContent: 'flex-end' },
})

const CODES_TEXT: Record<CodeGroup, string> = {
  prosigns: 'Short signals that keep a contact running smoothly. Letters with a line above are sent as one signal.',
  qcodes: 'Three-letter codes that stand for common phrases. Add a question mark to turn most of them into a question.',
  abbreviations: 'Shortened words and phrases you will hear in most contacts.',
}

interface Row {
  key: string
  number: number
  label: ReactNode
  name: string
  done: boolean
  unlocked: boolean
  score: number | undefined
  current: boolean
  onStart: () => void
}

function Levels({ rows }: { rows: Row[] }) {
  const s = useStyles()
  return (
    <ol className="list">
      {rows.map(({ key, number, label, name, done, unlocked, score, current, onStart }) => (
        <li key={key} className={mergeClasses('item', s.row, !unlocked && s.locked)}>
          <Text className={unlocked ? s.muted : undefined}>{number}</Text>
          {label}
          <span className={s.score}>
            {score !== undefined && <Text className={s.muted}>{Math.round(score * 100)}%</Text>}
            {done && <Icon name="check_circle_fill" size={20} className={s.done} label="Complete" />}
          </span>
          <span className={s.action}>
            {unlocked ? (
              <Button
                variant={current ? 'filled' : 'text'}
                aria-label={`${done ? 'Practice' : 'Start'} ${name}`}
                onClick={onStart}
              >
                {done ? 'Practice' : 'Start'}
              </Button>
            ) : (
              <Icon name="lock" size={20} label="Locked" style={{ marginRight: 12 }} />
            )}
          </span>
        </li>
      ))}
    </ol>
  )
}

interface Props {
  /** Shows the prosign levels instead of the character ones. */
  codes: boolean
  onStart: (mode: Mode | 'codes', level: number) => void
}

export function Learn({ codes, onStart }: Props) {
  const s = useStyles()
  const { progress } = useData()
  const { mode } = progress
  const { levels } = MODES[mode]
  const current = levels.findIndex((_, i) => !isDone(progress, mode, i))
  const currentCode = CODE_LEVELS.findIndex((_, i) => !isCodeLevelDone(progress, i))
  const value = codes ? ALL_CODES.filter((c) => isLearned(progress, c.id)).length : masteredCount(progress)
  const max = codes ? ALL_CODES.length : ALL_CHARS.length

  return (
    <>
      <div className={s.top}>
        <ButtonGroup
          label="Levels"
          value={codes ? 'codes' : mode}
          onChange={(value) => {
            if (value === 'codes') return void (location.hash = 'prosigns')
            updateProgress((p) => ({ ...p, mode: value }))
            location.hash = 'learn'
          }}
          options={[
            ...(Object.keys(MODES) as Mode[]).map((id) => ({ value: id, label: MODES[id].name })),
            { value: 'codes' as const, label: 'Prosigns' },
          ]}
        />
        <Text className={s.muted}>
          {value} of {max} {codes ? 'learned' : 'mastered'}
        </Text>
        <div className={s.bar}>
          <Progress
            value={value / max}
            label={codes ? 'Prosigns, Q-codes and abbreviations learned' : 'Characters mastered'}
          />
        </div>
      </div>
      {!codes && (
        <div className={s.guide}>
          <Boxes>
            <Box title="How to learn Morse code">
              <HowToLearn />
            </Box>
          </Boxes>
        </div>
      )}
      {codes ? (
        (Object.keys(CODE_GROUPS) as CodeGroup[]).map((group) => (
          <section key={group} className={s.group}>
            <Text as="h2" className={s.heading} type="title-medium">
              {CODE_GROUPS[group].name}
            </Text>
            <Text className={s.muted}>{CODES_TEXT[group]}</Text>
            <Levels
              rows={CODE_LEVELS.flatMap((level, i) =>
                level.group !== group
                  ? []
                  : {
                      key: `${group}-${level.number}`,
                      number: level.number,
                      name: `${CODE_GROUPS[group].name} level ${level.number}`,
                      label: (
                        <span className={s.codes}>
                          {level.items.map((c) => (
                            <CodeText key={c.id} id={c.id} />
                          ))}
                        </span>
                      ),
                      done: isCodeLevelDone(progress, i),
                      unlocked: isCodeLevelUnlocked(progress, i),
                      score: progress.scores.codes[i],
                      current: i === currentCode,
                      onStart: () => onStart('codes', i),
                    },
              )}
            />
          </section>
        ))
      ) : (
        <Levels
          rows={levels.map((chars, i) => ({
            key: chars,
            number: i + 1,
            name: `level ${i + 1}`,
            label: (
              <Text className={s.chars} type="title-large">
                {chars}
              </Text>
            ),
            done: isDone(progress, mode, i),
            unlocked: isUnlocked(progress, mode, i),
            score: progress.scores[mode][i],
            current: i === current,
            onStart: () => onStart(mode, i),
          }))}
        />
      )}
    </>
  )
}

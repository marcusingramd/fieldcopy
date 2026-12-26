import { Button, Tab, TabList, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { CheckmarkCircle20Filled, LockClosed20Regular } from '@fluentui/react-icons'
import { Notice } from '../components/Notice'
import { MODES, isDone, isMastered, isUnlocked, type Mode } from '../lib/levels'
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
  tabs: { marginLeft: '-10px' },
  muted: { color: tokens.colorNeutralForeground3 },
  list: { listStyleType: 'none', margin: 0, padding: 0, borderTop: `1px solid ${tokens.colorNeutralStroke2}` },
  row: {
    display: 'grid',
    gridTemplateColumns: '32px 1fr auto 88px',
    alignItems: 'center',
    gap: '12px',
    height: '60px',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  chars: { letterSpacing: '0.35em' },
  locked: { color: tokens.colorNeutralForegroundDisabled },
  score: { display: 'flex', alignItems: 'center', gap: '6px', fontVariantNumeric: 'tabular-nums' },
  done: { color: tokens.colorPaletteGreenForeground1 },
  action: { display: 'flex', justifyContent: 'flex-end' },
})

export function Learn({ onStart }: { onStart: (mode: Mode, level: number) => void }) {
  const s = useStyles()
  const { progress } = useData()
  const { mode } = progress
  const { levels } = MODES[mode]
  const current = levels.findIndex((_, i) => !isDone(progress, mode, i))
  const mastered = ALL_CHARS.filter((c) => isMastered(progress, c)).length

  return (
    <>
      <Notice />
      <div className={s.top}>
        <TabList
          className={s.tabs}
          selectedValue={mode}
          onTabSelect={(_, d) => updateProgress((p) => ({ ...p, mode: d.value as Mode }))}
        >
          {Object.entries(MODES).map(([id, m]) => (
            <Tab key={id} value={id}>
              {m.name}
            </Tab>
          ))}
        </TabList>
        <Text className={s.muted}>
          {mastered} of {ALL_CHARS.length} mastered
        </Text>
      </div>
      <ol className={s.list}>
        {levels.map((chars, i) => {
          const done = isDone(progress, mode, i)
          const unlocked = isUnlocked(progress, mode, i)
          const score = progress.scores[mode][i]
          return (
            <li key={chars} className={mergeClasses(s.row, !unlocked && s.locked)}>
              <Text className={unlocked ? s.muted : undefined}>{i + 1}</Text>
              <Text size={500} weight="semibold" className={s.chars}>
                {chars}
              </Text>
              <span className={s.score}>
                {score !== undefined && <Text className={s.muted}>{Math.round(score * 100)}%</Text>}
                {done && <CheckmarkCircle20Filled className={s.done} aria-label="Complete" />}
              </span>
              <span className={s.action}>
                {unlocked ? (
                  <Button
                    appearance={i === current ? 'primary' : 'subtle'}
                    aria-label={`${done ? 'Practice' : 'Start'} level ${i + 1}`}
                    onClick={() => onStart(mode, i)}
                  >
                    {done ? 'Practice' : 'Start'}
                  </Button>
                ) : (
                  <LockClosed20Regular aria-label="Locked" style={{ marginRight: 12 }} />
                )}
              </span>
            </li>
          )
        })}
      </ol>
    </>
  )
}

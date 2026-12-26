import { useCallback, useEffect, useState } from 'react'
import { Button, ProgressBar, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { Dismiss24Regular, Speaker248Regular } from '@fluentui/react-icons'
import { Code } from '../components/Code'
import { Keypad } from '../components/Keypad'
import { SilentToggle } from '../components/SilentToggle'
import { play, stop } from '../lib/audio'
import { keepStorage } from '../lib/device'
import { MODES, PASS, PROMPTS, buildPrompts, isDone, isMastered, poolFor, recordAnswer, type Mode } from '../lib/levels'
import { getData, updateProgress, useData } from '../lib/store'
import { inToolbar, useKeydown } from '../lib/useKeydown'

type Step = { kind: 'teach'; char: string } | { kind: 'prompt'; char: string; scored: boolean }

const REQUEUE_AFTER = 3
const NEXT_DELAY = 700

const useStyles = makeStyles({
  root: {
    minHeight: '100dvh',
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    maxWidth: '720px',
    margin: '0 auto',
    padding: '12px 16px calc(16px + env(safe-area-inset-bottom))',
  },
  bar: { display: 'flex', alignItems: 'center', gap: '12px', height: '40px' },
  count: { minWidth: '44px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  stage: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '20px',
    minHeight: '320px',
    '@media (min-width: 600px)': { maxHeight: '520px' },
  },
  char: { fontSize: '96px', lineHeight: '112px', fontWeight: tokens.fontWeightSemibold },
  code: { fontSize: '28px', height: '28px' },
  listen: {
    width: '112px',
    height: '112px',
    minWidth: '112px',
    '& .fui-Button__icon': { width: '48px', height: '48px', fontSize: '48px' },
  },
  shown: { height: '112px', display: 'flex', alignItems: 'center' },
  note: { height: '20px' },
  slot: { height: '40px', display: 'flex', alignItems: 'center', gap: '8px' },
  right: { color: tokens.colorPaletteGreenForeground1 },
  wrong: { color: tokens.colorPaletteRedForeground1 },
  muted: { color: tokens.colorNeutralForeground3 },
})

interface Props {
  mode: Mode
  level: number
  onExit: () => void
  onNext: () => void
}

function buildSteps(mode: Mode, level: number): Step[] {
  const { progress } = getData()
  const teach = isDone(progress, mode, level)
    ? []
    : [...MODES[mode].levels[level]].filter((c) => !isMastered(progress, c))
  return [
    ...teach.map((char): Step => ({ kind: 'teach', char })),
    ...buildPrompts(progress, mode, level).map((char): Step => ({ kind: 'prompt', char, scored: true })),
  ]
}

export function Session({ mode, level, onExit, onNext }: Props) {
  const s = useStyles()
  const { silent } = useData().settings
  const [steps, setSteps] = useState(() => buildSteps(mode, level))
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState<string | null>(null)
  const [results, setResults] = useState<{ char: string; correct: boolean }[]>([])

  const step = steps[index] as Step | undefined
  const pool = poolFor(mode, level)
  const correct = answer !== null && answer === step?.char
  const score = results.filter((r) => r.correct).length / PROMPTS

  const replay = useCallback(() => {
    if (step) play(step.char, getData().settings)
  }, [step])

  const advance = useCallback(() => {
    setAnswer(null)
    setIndex((i) => i + 1)
  }, [])

  const respond = (char: string) => {
    if (step?.kind !== 'prompt' || answer !== null) return
    const ok = char === step.char
    setAnswer(char)
    updateProgress((p) => recordAnswer(p, step.char, ok))
    if (ok) stop()
    else {
      replay()
      const upcoming = steps.slice(index + 1)
      const queued = upcoming.some((u) => u.kind === 'prompt' && !u.scored && u.char === step.char)
      if (!queued) {
        const at = Math.min(index + 1 + REQUEUE_AFTER, steps.length)
        setSteps(steps.toSpliced(at, 0, { kind: 'prompt', char: step.char, scored: false }))
      }
    }
    if (step.scored) setResults([...results, { char: step.char, correct: ok }])
  }

  const restart = () => {
    setSteps(buildSteps(mode, level))
    setIndex(0)
    setAnswer(null)
    setResults([])
  }

  useEffect(() => {
    replay()
    return stop
  }, [replay])

  useEffect(() => {
    if (!correct) return
    const timer = setTimeout(advance, NEXT_DELAY)
    return () => clearTimeout(timer)
  }, [correct, advance])

  const finished = !step
  useEffect(() => {
    if (!finished) return
    keepStorage()
    updateProgress((p) => ({
      ...p,
      scores: {
        ...p.scores,
        [mode]: { ...p.scores[mode], [level]: Math.max(score, p.scores[mode][level] ?? 0) },
      },
    }))
  }, [finished, mode, level, score])

  useKeydown((e) => {
    if (e.key === 'Escape') return onExit()
    if (!step || inToolbar(e)) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const waiting = step.kind === 'teach' || (answer !== null && !correct)
      if (waiting && e.key === 'Enter') advance()
      else if (waiting || answer === null) replay()
      return
    }
    const char = e.key.toUpperCase()
    if (pool.includes(char)) {
      e.preventDefault()
      respond(char)
    }
  })

  const exit = (
    <Button data-toolbar appearance="subtle" icon={<Dismiss24Regular />} aria-label="Exit" onClick={onExit} />
  )

  if (!step) {
    const passed = score >= PASS
    const missed = [...new Set(results.filter((r) => !r.correct).map((r) => r.char))]
    const hasNext = passed && level + 1 < MODES[mode].levels.length
    return (
      <div className={s.root}>
        <div className={s.bar}>{exit}</div>
        <div className={s.stage}>
          <Text className={s.char}>{Math.round(score * 100)}%</Text>
          <Text size={500}>{passed ? `Level ${level + 1} passed` : `${PASS * 100}% to pass`}</Text>
          {missed.length > 0 && <Text className={s.muted}>Missed: {missed.join(' ')}</Text>}
          <div className={s.slot}>
            <Button size="large" appearance={hasNext ? 'secondary' : 'primary'} onClick={restart}>
              {passed ? 'Repeat' : 'Try again'}
            </Button>
            {hasNext && (
              <Button size="large" appearance="primary" onClick={onNext}>
                Next level
              </Button>
            )}
          </div>
        </div>
      </div>
    )
  }

  const reveal = step.kind === 'teach' || answer !== null
  return (
    <div className={s.root}>
      <div className={s.bar}>
        {exit}
        <ProgressBar value={results.length / PROMPTS} thickness="large" aria-label="Progress" />
        <Text className={mergeClasses(s.count, s.muted)}>
          {results.length}/{PROMPTS}
        </Text>
        <SilentToggle />
      </div>
      <div className={s.stage} aria-live="polite">
        {reveal ? (
          <>
            <div className={mergeClasses(s.char, correct && s.right)}>{step.char}</div>
            <Code char={step.char} className={mergeClasses(s.code, correct && s.right)} />
          </>
        ) : (
          <>
            {silent ? (
              <div className={s.shown}>
                <Code char={step.char} className={s.code} />
              </div>
            ) : (
              <Button
                className={s.listen}
                shape="circular"
                icon={<Speaker248Regular />}
                aria-label="Replay"
                onClick={replay}
              />
            )}
            <div className={s.code} />
          </>
        )}
        <Text className={mergeClasses(s.note, s.wrong)}>{answer !== null && !correct && `You chose ${answer}`}</Text>
        <div className={s.slot}>
          {step.kind === 'teach' || (answer !== null && !correct) ? (
            <>
              {!silent && (
                <Button size="large" onClick={replay}>
                  Replay
                </Button>
              )}
              <Button size="large" appearance="primary" onClick={advance}>
                {step.kind === 'teach' ? 'Next' : 'Continue'}
              </Button>
            </>
          ) : null}
        </div>
      </div>
      <Keypad chars={pool} disabled={answer !== null} hidden={step.kind === 'teach'} onPress={respond} />
    </div>
  )
}

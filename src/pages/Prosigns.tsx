import { useCallback, useEffect, useState } from 'react'
import { Button, ProgressBar, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { Dismiss24Regular, Speaker248Regular } from '@fluentui/react-icons'
import { CodeText, Signal } from '../components/CodeText'
import { SilentToggle } from '../components/SilentToggle'
import { play, stop } from '../lib/audio'
import { CODE_GROUPS, CODE_LEVELS, CODE_PROMPTS, buildCodeRound, codePrompt } from '../lib/codes'
import { keepStorage } from '../lib/device'
import { PASS, recordCode } from '../lib/levels'
import { getData, updateProgress, useData } from '../lib/store'
import { inToolbar, useKeydown } from '../lib/useKeydown'

const REQUEUE_AFTER = 2
const NEXT_DELAY = 1300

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
  spacer: { flex: 1 },
  count: { minWidth: '44px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  stage: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px',
    minHeight: '340px',
    '@media (min-width: 600px)': { maxHeight: '480px' },
  },
  body: { maxWidth: '420px', textAlign: 'center' },
  signal: { minHeight: '112px', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  listen: {
    width: '112px',
    height: '112px',
    minWidth: '112px',
    '& .fui-Button__icon': { width: '48px', height: '48px', fontSize: '48px' },
  },
  code: { fontSize: '72px', lineHeight: '112px', fontWeight: tokens.fontWeightSemibold },
  pattern: { fontSize: '16px', minHeight: '16px', justifyContent: 'center' },
  meaning: { minHeight: '28px', textAlign: 'center' },
  note: { minHeight: '20px', textAlign: 'center' },
  slot: { minHeight: '40px', display: 'flex', alignItems: 'center', gap: '8px' },
  right: { color: tokens.colorPaletteGreenForeground1 },
  wrong: { color: tokens.colorPaletteRedForeground1 },
  muted: { color: tokens.colorNeutralForeground3 },
  big: { fontSize: '96px', lineHeight: '112px', fontWeight: tokens.fontWeightSemibold },
  choices: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: '8px',
    width: '100%',
    maxWidth: '560px',
    margin: '0 auto',
  },
  choice: { minWidth: 0, minHeight: '60px', padding: '8px 12px', touchAction: 'manipulation' },
})

interface Props {
  level: number
  onExit: () => void
  onNext: () => void
}

/** A level of prosigns, Q-codes or abbreviations. */
export function Prosigns({ level, onExit, onNext }: Props) {
  const s = useStyles()
  const { silent } = useData().settings
  const { group, number } = CODE_LEVELS[level]
  const [steps, setSteps] = useState(() => buildCodeRound(getData().progress, level))
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState<string | null>(null)
  // Forward one for each right answer, back one for each wrong, as in Learn.
  const [position, setPosition] = useState(0)
  const [results, setResults] = useState<{ id: string; correct: boolean }[]>([])

  const step = steps.at(index)
  const correct = answer !== null && answer === step?.item.meaning
  const wrong = answer !== null && !correct
  const score = results.length ? results.filter((r) => r.correct).length / results.length : 0

  const restart = () => {
    setSteps(buildCodeRound(getData().progress, level))
    setIndex(0)
    setAnswer(null)
    setPosition(0)
    setResults([])
  }

  const replay = useCallback(() => {
    if (step) play(step.item.id, getData().settings)
  }, [step])

  const advance = useCallback(() => {
    setAnswer(null)
    setIndex((i) => i + 1)
  }, [])

  const respond = (meaning: string) => {
    if (step?.kind !== 'prompt' || answer !== null) return
    const ok = meaning === step.item.meaning
    setAnswer(meaning)
    updateProgress((p) => recordCode(p, step.item.id, ok, silent))
    setResults([...results, { id: step.item.id, correct: ok }])
    if (ok) return setPosition(position + 1)
    replay()
    setPosition(Math.max(0, position - 1))
    const at = Math.min(index + 1 + REQUEUE_AFTER, steps.length)
    const next = steps.toSpliced(at, 0, codePrompt(group, step.item))
    if (position > 0) {
      const asked = steps.filter((x) => x.kind === 'prompt')
      next.push(codePrompt(group, asked[Math.floor(Math.random() * asked.length)].item))
    }
    setSteps(next)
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
      scores: { ...p.scores, codes: { ...p.scores.codes, [level]: Math.max(score, p.scores.codes[level] ?? 0) } },
    }))
  }, [finished, level, score])

  useKeydown((e) => {
    if (e.key === 'Escape') return onExit()
    if (!step || inToolbar(e)) return
    const waiting = step.kind === 'teach' || wrong
    if (e.key === 'Enter' && waiting) advance()
    else if (e.key === ' ') {
      if (!correct) replay()
    } else if (step.kind === 'prompt' && /^[1-4]$/.test(e.key)) respond(step.choices[Number(e.key) - 1])
    else return
    e.preventDefault()
  })

  const bar = (
    <div className={s.bar}>
      <Button data-toolbar appearance="subtle" icon={<Dismiss24Regular />} aria-label="Exit" onClick={onExit} />
      {step ? (
        <>
          <ProgressBar
            value={position / CODE_PROMPTS}
            color={wrong ? 'error' : 'brand'}
            thickness="large"
            aria-label="Progress"
          />
          <Text className={mergeClasses(s.count, s.muted)}>
            {position}/{CODE_PROMPTS}
          </Text>
        </>
      ) : (
        <span className={s.spacer} />
      )}
      <SilentToggle />
    </div>
  )

  if (!step) {
    const missed = [...new Set(results.filter((r) => !r.correct).map((r) => r.id))]
    const passed = score >= PASS
    const hasNext = passed && level + 1 < CODE_LEVELS.length
    return (
      <div key="result" className={s.root}>
        {bar}
        <div className={s.stage}>
          <Text as="h2" className={s.big} style={{ margin: 0 }}>
            {Math.round(score * 100)}%
          </Text>
          <Text size={500}>
            {passed ? `${CODE_GROUPS[group].name} level ${number} passed` : `${PASS * 100}% to pass`}
          </Text>
          {missed.length > 0 && (
            <Text className={mergeClasses(s.body, s.muted)}>
              Missed:{' '}
              {missed.map((id, i) => (
                <span key={id}>
                  {i > 0 && ', '}
                  <CodeText id={id} />
                </span>
              ))}
            </Text>
          )}
          <div className={s.slot}>
            <Button autoFocus={!hasNext} size="large" appearance={hasNext ? 'secondary' : 'primary'} onClick={restart}>
              {passed ? 'Repeat' : 'Try again'}
            </Button>
            {hasNext && (
              <Button autoFocus size="large" appearance="primary" onClick={onNext}>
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
      {bar}
      <div className={s.stage} aria-live="polite">
        <div className={s.signal}>
          {reveal ? (
            <span className={mergeClasses(s.code, correct && s.right)}>
              <CodeText id={step.item.id} />
            </span>
          ) : silent ? (
            <Signal text={step.item.id} className={s.pattern} />
          ) : (
            <Button
              className={s.listen}
              shape="circular"
              icon={<Speaker248Regular />}
              aria-label="Replay"
              onClick={replay}
            />
          )}
        </div>
        {reveal ? <Signal text={step.item.id} className={s.pattern} /> : <div className={s.pattern} />}
        <Text size={500} className={s.meaning}>
          {reveal && step.item.meaning}
        </Text>
        <Text className={mergeClasses(s.note, s.wrong)}>{wrong && `You chose: ${answer}`}</Text>
        <div className={s.slot}>
          {(step.kind === 'teach' || wrong) && (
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
          )}
        </div>
      </div>
      <div className={s.choices} style={{ visibility: step.kind === 'teach' ? 'hidden' : undefined, minHeight: 128 }}>
        {step.kind === 'prompt' &&
          step.choices.map((meaning) => (
            <Button
              key={meaning}
              className={s.choice}
              disabledFocusable={answer !== null}
              onClick={() => respond(meaning)}
            >
              {meaning}
            </Button>
          ))}
      </div>
    </div>
  )
}

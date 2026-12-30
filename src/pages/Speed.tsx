import { useCallback, useEffect, useState } from 'react'
import { Button, Icon, IconButton, Progress, Text, color, makeStyles, mergeClasses, mono } from '../ui'
import { Code } from '../components/Code'
import { Keypad } from '../components/Keypad'
import { SilentToggle, setSilent } from '../components/SilentToggle'
import { StartScreen } from '../components/StartScreen'
import { ValueSlider } from '../components/ValueSlider'
import { play, stop } from '../lib/audio'
import { keepStorage } from '../lib/device'
import { knownChars, recordAnswer } from '../lib/levels'
import { betterSpeed, speedText } from '../lib/points'
import { getData, updateProgress, updateSettings, useData } from '../lib/store'
import { inToolbar, useKeydown } from '../lib/useKeydown'
import {
  MAX_SPEED,
  MIN_SPEED,
  SPEED_ROUND,
  buildSpeedRound,
  charactersIn,
  compare,
  nextSpeed,
  speedReached,
  startSpeed,
} from '../lib/words'

const NEXT_DELAY = 900
const MAX_LENGTH = 8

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
    minHeight: '320px',
    '@media (min-width: 600px)': { maxHeight: '480px' },
  },
  speed: { fontVariantNumeric: 'tabular-nums' },
  signal: {
    minHeight: '96px',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px 32px',
  },
  listen: { fontSize: '48px', color: color.primary },
  code: { fontSize: '18px' },
  answer: { display: 'grid', justifyItems: 'center', gap: '12px' },
  word: {
    height: '56px',
    minWidth: '200px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '40px',
    fontFamily: mono,
    fontWeight: 500,
    letterSpacing: '0.04em',
    paddingLeft: '0.04em',
    borderBottom: `2px solid ${color.outline}`,
  },
  note: { height: '20px' },
  slot: { minHeight: '40px', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px' },
  right: { color: color.success },
  wrong: { color: color.error },
  muted: { color: color.onSurfaceVariant },
  big: { fontSize: '96px', lineHeight: '112px', fontWeight: 600 },
  controls: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', marginTop: '12px' },
})

/** Words get faster as they are copied and slower when missed, which settles at the user's copying speed. */
export function Speed({ onExit }: { onExit: () => void }) {
  const s = useStyles()
  const { settings, progress } = useData()
  const { silent } = settings
  const best = progress.speed
  const [characters, setCharacters] = useState(0)
  const [words, setWords] = useState<string[] | null>(null)
  const [pool, setPool] = useState<string[]>([])
  const [speeds, setSpeeds] = useState<number[]>([])
  const [answers, setAnswers] = useState<boolean[]>([])
  const [typed, setTyped] = useState('')
  const [submitted, setSubmitted] = useState(false)

  /** Starting speed, if changed from the suggested one. */
  const [chosen, setChosen] = useState<number | null>(null)
  const first = chosen ?? startSpeed(best.wpm, settings.effectiveWpm)

  const index = speeds.length - 1
  const speed = speeds[index]
  const finished = words !== null && speeds.length > words.length
  const word = finished ? undefined : words?.[index]
  const correct = submitted && typed === word
  const wrong = submitted && !correct
  const reached = finished ? speedReached(speeds.slice(0, -1)) : 0

  const start = () => {
    const { progress } = getData()
    setPool(knownChars(progress))
    setCharacters(charactersIn(progress, 'words'))
    setWords(buildSpeedRound(progress))
    setSpeeds([first])
    setAnswers([])
    setTyped('')
    setSubmitted(false)
  }

  const hear = useCallback(() => {
    if (!word) return
    const { settings } = getData()
    play(word, { ...settings, effectiveWpm: speed, wpm: Math.max(settings.wpm, speed) })
  }, [word, speed])

  const advance = useCallback(() => {
    setTyped('')
    setSubmitted(false)
    setSpeeds((all) => [...all, nextSpeed(all[all.length - 1], answers)])
  }, [answers])

  const add = (char: string) => {
    if (!submitted) setTyped((t) => (t.length < MAX_LENGTH ? t + char : t))
  }
  const remove = () => {
    if (!submitted) setTyped((t) => t.slice(0, -1))
  }

  // An empty answer counts as a miss, so a word that went by too fast can be skipped.
  const submit = () => {
    if (!word || submitted) return
    const ok = typed === word
    const copied = compare(word, typed)
    stop()
    setSubmitted(true)
    setAnswers([...answers, ok])
    updateProgress((p) => [...word].reduce((next, char, i) => recordAnswer(next, char, copied[i], false), p))
  }

  // Speed can only be measured by ear, so silent mode ends the round.
  useEffect(() => {
    if (silent) setWords(null)
  }, [silent])

  useEffect(() => {
    hear()
    return stop
  }, [hear])

  useEffect(() => {
    if (!correct) return
    const timer = setTimeout(advance, NEXT_DELAY)
    return () => clearTimeout(timer)
  }, [correct, advance])

  useEffect(() => {
    if (!finished) return
    keepStorage()
    updateProgress((p) => ({ ...p, speed: betterSpeed(p.speed, { wpm: reached, characters }) }))
  }, [finished, reached, characters])

  useKeydown((e) => {
    if (e.key === 'Escape') return onExit()
    if (!word || inToolbar(e)) return
    const char = e.key.toUpperCase()
    if (e.key === 'Enter') {
      if (wrong) advance()
      else submit()
    } else if (e.key === ' ') {
      if (wrong) hear()
    } else if (e.key === 'Backspace') remove()
    else if (pool.includes(char)) add(char)
    else return
    e.preventDefault()
  })

  const bar = (
    <div className={s.bar}>
      <IconButton data-toolbar icon="close" label="Exit" onClick={onExit} />
      {word ? (
        <>
          <Progress value={answers.length / SPEED_ROUND} label="Progress" />
          <Text className={mergeClasses(s.count, s.muted)}>
            {answers.length}/{SPEED_ROUND}
          </Text>
        </>
      ) : (
        <span className={s.spacer} />
      )}
      <SilentToggle />
    </div>
  )

  if (!words) {
    return (
      <div className={s.root}>
        {bar}
        <StartScreen
          title="Speed"
          text={
            silent
              ? 'Speed practice needs sound.'
              : 'You hear each word once. Type it, then press Enter. Words get faster when you are right and slower when you miss.'
          }
          stats={[
            { label: 'Best WPM', value: best.wpm || '–' },
            { label: 'Usual WPM', value: settings.effectiveWpm },
            { label: 'Characters', value: charactersIn(progress, 'words') },
          ]}
          settings={
            !silent && (
              <ValueSlider
                label="Starting speed"
                unit="WPM"
                min={MIN_SPEED}
                max={MAX_SPEED}
                value={first}
                onChange={setChosen}
              />
            )
          }
          startLabel={silent ? 'Turn off silent mode' : 'Start'}
          onStart={silent ? () => setSilent(false) : start}
        />
      </div>
    )
  }

  if (!word) {
    const inUse = settings.effectiveWpm === reached
    return (
      <div className={s.root}>
        {bar}
        <div className={s.stage}>
          <Text className={s.big}>{reached}</Text>
          <Text type="title-large">WPM</Text>
          <Text className={s.muted}>
            {answers.filter(Boolean).length} of {SPEED_ROUND} words, {characters} characters
          </Text>
          <Text className={s.muted}>Best {speedText(best)}</Text>
          <div className={s.slot}>
            <Button
              medium

              idle={inUse}
              onClick={() => updateSettings({ effectiveWpm: reached, wpm: Math.max(settings.wpm, reached) })}
            >
              {inUse ? `Everything now plays at ${reached} WPM` : `Use ${reached} WPM everywhere`}
            </Button>
            <Button medium onClick={() => setWords(null)}>
              Change
            </Button>
            <Button variant="filled" medium onClick={start}>
              Play again
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const copied = wrong ? compare(word, typed) : []
  return (
    <div className={s.root}>
      {bar}
      <div className={s.stage}>
        <Text className={s.speed} type="title-large">
          {speed} WPM
        </Text>
        <div className={s.signal}>
          {submitted ? (
            [...word].map((c, i) => (
              <Code
                key={i}
                char={c}
                className={mergeClasses(s.code, correct && s.right, wrong && !copied[i] && s.wrong)}
              />
            ))
          ) : (
            <Icon name="volume_up_fill" className={s.listen} />
          )}
        </div>
        <div className={s.answer} aria-live="polite">
          <div className={mergeClasses(s.word, correct && s.right)}>
            {wrong
              ? [...word].map((c, i) => (
                  <span key={i} className={mergeClasses(!copied[i] && s.wrong)}>
                    {c}
                  </span>
                ))
              : typed}
          </div>
          <Text className={mergeClasses(s.note, s.wrong)}>{wrong && typed && `You typed ${typed}`}</Text>
        </div>
        <div className={s.slot}>
          {wrong && (
            <>
              <Button medium onClick={hear}>
                Replay
              </Button>
              <Button variant="filled" medium onClick={advance}>
                Continue
              </Button>
            </>
          )}
        </div>
      </div>
      <Keypad chars={pool} disabled={submitted} onPress={add} />
      <div className={s.controls}>
        <IconButton icon="backspace" label="Delete" idle={submitted || !typed} onClick={remove} />
        <Button variant="filled" medium idle={submitted} onClick={submit}>
          {typed || submitted ? 'Enter' : 'Skip'}
        </Button>
      </div>
    </div>
  )
}

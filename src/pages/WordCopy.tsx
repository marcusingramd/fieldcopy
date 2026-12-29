import { useCallback, useEffect, useState } from 'react'
import { Button, ProgressBar, Tab, TabList, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { Backspace24Regular, Dismiss24Regular, Speaker248Regular } from '@fluentui/react-icons'
import { Code } from '../components/Code'
import { Keypad } from '../components/Keypad'
import { SpeedSettings } from '../components/SpeedSettings'
import { StartScreen } from '../components/StartScreen'
import { SilentToggle } from '../components/SilentToggle'
import { play, stop } from '../lib/audio'
import { keepStorage } from '../lib/device'
import { knownChars, recordAnswer } from '../lib/levels'
import { copiedCount, worth } from '../lib/points'
import { getData, recordPoints, updateProgress, updateSettings, useData } from '../lib/store'
import { inToolbar, useKeydown } from '../lib/useKeydown'
import { ROUND, buildRound, canCopyCallsigns, charactersIn, compare, type CopyMode } from '../lib/words'

interface Prompt {
  word: string
  scored: boolean
}

interface Result {
  word: string
  correct: boolean
  points: number
  read: boolean
}

const REQUEUE_AFTER = 3
const NEXT_DELAY = 1000
const MAX_LENGTH = 12
const GOOD_ROUND = 9
const GAP_STEP = 2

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
  signal: {
    minHeight: '112px',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px 32px',
  },
  listen: {
    width: '112px',
    height: '112px',
    minWidth: '112px',
    '& .fui-Button__icon': { width: '48px', height: '48px', fontSize: '48px' },
  },
  code: { fontSize: '18px' },
  answer: { display: 'grid', justifyItems: 'center', gap: '12px' },
  word: {
    height: '56px',
    minWidth: '200px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '40px',
    fontFamily: tokens.fontFamilyMonospace,
    fontWeight: tokens.fontWeightMedium,
    letterSpacing: '0.04em',
    paddingLeft: '0.04em',
    borderBottom: `2px solid ${tokens.colorNeutralStroke1}`,
  },
  note: { height: '20px' },
  slot: { height: '40px', display: 'flex', alignItems: 'center', gap: '8px' },
  right: { color: tokens.colorPaletteGreenForeground1 },
  wrong: { color: tokens.colorPaletteRedForeground1 },
  muted: { color: tokens.colorNeutralForeground3 },
  body: { maxWidth: '400px', textAlign: 'center' },
  big: { fontSize: '96px', lineHeight: '112px', fontWeight: tokens.fontWeightSemibold },
  controls: { display: 'flex', justifyContent: 'center', gap: '8px', marginTop: '12px' },
})

export function WordCopy({ onExit }: { onExit: () => void }) {
  const s = useStyles()
  const { settings, progress } = useData()
  const { silent } = settings
  const [mode, setMode] = useState<CopyMode>('words')
  const [prompts, setPrompts] = useState<Prompt[] | null>(null)
  const [index, setIndex] = useState(0)
  const [typed, setTyped] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [results, setResults] = useState<Result[]>([])
  /** What the round is made from and how fast it plays. */
  const [round, setRound] = useState({ characters: 0, wpm: 0 })
  const [replayed, setReplayed] = useState(false)
  /** Whether the current word was shown, as it is in silent mode. */
  const [read, setRead] = useState(false)
  const [shortened, setShortened] = useState(false)
  const [pool, setPool] = useState<string[]>([])

  const prompt = prompts?.[index]
  const correct = submitted && typed === prompt?.word
  const wrong = submitted && !correct
  const right = results.filter((r) => r.correct).length
  const points = Math.round(results.reduce((sum, r) => sum + r.points, 0))

  const start = () => {
    const { progress } = getData()
    setPool(knownChars(progress))
    setRound({ characters: charactersIn(progress, mode), wpm: settings.effectiveWpm })
    setReplayed(false)
    setRead(false)
    setPrompts(buildRound(progress, mode).map((word) => ({ word, scored: true })))
    setIndex(0)
    setTyped('')
    setSubmitted(false)
    setResults([])
    setShortened(false)
  }

  const replay = useCallback(() => {
    if (prompt) play(prompt.word, getData().settings)
  }, [prompt])

  const advance = useCallback(() => {
    setTyped('')
    setSubmitted(false)
    setReplayed(false)
    setRead(false)
    setIndex((i) => i + 1)
  }, [])

  const hearAgain = () => {
    if (!submitted) setReplayed(true)
    replay()
  }

  const add = (char: string) => {
    if (!submitted) setTyped((t) => (t.length < MAX_LENGTH ? t + char : t))
  }
  const remove = () => {
    if (!submitted) setTyped((t) => t.slice(0, -1))
  }

  const submit = () => {
    if (!prompts || !prompt || submitted || !typed) return
    const ok = typed === prompt.word
    const copied = compare(prompt.word, typed)
    setSubmitted(true)
    updateProgress((p) => [...prompt.word].reduce((next, char, i) => recordAnswer(next, char, copied[i], silent), p))
    if (ok) stop()
    else {
      replay()
      // Each missed word comes back once.
      if (prompt.scored) {
        const at = Math.min(index + 1 + REQUEUE_AFTER, prompts.length)
        setPrompts(prompts.toSpliced(at, 0, { word: prompt.word, scored: false }))
      }
    }
    if (prompt.scored) {
      const shown = read || silent
      const earned = shown ? 0 : copiedCount(prompt.word, typed) * worth(round.characters, round.wpm)
      setResults([...results, { word: prompt.word, correct: ok, points: replayed ? earned / 2 : earned, read: shown }])
    }
  }

  useEffect(() => {
    if (silent && prompt) setRead(true)
  }, [silent, prompt])

  useEffect(() => {
    replay()
    return stop
  }, [replay])

  useEffect(() => {
    if (!correct) return
    const timer = setTimeout(advance, NEXT_DELAY)
    return () => clearTimeout(timer)
  }, [correct, advance])

  const finished = prompts !== null && !prompt
  // Farnsworth: once words are copied well, bring the gaps closer to normal.
  const spaced = settings.effectiveWpm < settings.wpm
  const closer = Math.min(settings.wpm, settings.effectiveWpm + GAP_STEP)
  useEffect(() => {
    if (!finished) return
    keepStorage()
    recordPoints(mode, points)
  }, [finished, mode, points])

  useKeydown((e) => {
    if (e.key === 'Escape') return onExit()
    if (!prompt || inToolbar(e)) return
    const char = e.key.toUpperCase()
    if (e.key === 'Enter') {
      if (wrong) advance()
      else submit()
    } else if (e.key === ' ') {
      if (!correct) hearAgain()
    } else if (e.key === 'Backspace') remove()
    else if (pool.includes(char)) add(char)
    else return
    e.preventDefault()
  })

  const bar = (
    <div className={s.bar}>
      <Button data-toolbar appearance="subtle" icon={<Dismiss24Regular />} aria-label="Exit" onClick={onExit} />
      {prompt ? (
        <>
          <ProgressBar value={results.length / ROUND} thickness="large" aria-label="Progress" />
          <Text className={mergeClasses(s.count, s.muted)}>
            {results.length}/{ROUND}
          </Text>
        </>
      ) : (
        <span className={s.spacer} />
      )}
      <SilentToggle />
    </div>
  )

  if (!prompts) {
    const callsigns = canCopyCallsigns(progress)
    const best = progress.points
    return (
      <div className={s.root}>
        {bar}
        <StartScreen
          title="Word copy"
          options={
            <TabList
              appearance="subtle-circular"
              selectedValue={mode}
              onTabSelect={(_, d) => setMode(d.value as CopyMode)}
            >
              <Tab value="words">Words</Tab>
              <Tab value="callsigns" disabled={!callsigns}>
                Callsigns
              </Tab>
            </TabList>
          }
          text={
            <>
              {silent ? 'Read' : 'Listen to'} each {mode === 'words' ? 'word' : 'callsign'}, type it, then press Enter.{' '}
              {!callsigns && 'Learn a number to unlock callsigns.'}
            </>
          }
          stats={[
            { label: 'Best words', value: best.words || '–' },
            { label: 'Best callsigns', value: best.callsigns || '–' },
            { label: 'Characters in play', value: charactersIn(progress, mode) },
          ]}
          settings={!silent && <SpeedSettings />}
          onStart={start}
        />
      </div>
    )
  }

  if (!prompt) {
    const missed = results.filter((r) => !r.correct).map((r) => r.word)
    return (
      <div className={s.root}>
        {bar}
        <div className={s.stage}>
          {results.every((r) => r.read) ? (
            <>
              <Text className={s.big}>
                {right}/{ROUND}
              </Text>
              <Text className={s.muted}>No points in silent mode</Text>
            </>
          ) : (
            <>
              <Text className={s.big}>{points}</Text>
              <Text size={500}>Points</Text>
              <Text className={s.muted}>
                {right} of {ROUND} {mode}, {round.characters} characters, {round.wpm} WPM
              </Text>
              <Text className={s.muted}>Best {Math.max(progress.points[mode], points)}</Text>
            </>
          )}
          {missed.length > 0 && <Text className={mergeClasses(s.body, s.muted)}>Missed: {missed.join(', ')}</Text>}
          {shortened ? (
            <Text className={s.muted}>Overall speed is now {settings.effectiveWpm} WPM.</Text>
          ) : (
            right >= GOOD_ROUND &&
            spaced &&
            !silent && (
              <Button
                appearance="outline"
                onClick={() => {
                  updateSettings({ effectiveWpm: closer })
                  setShortened(true)
                }}
              >
                Shorten the gaps ({settings.effectiveWpm} to {closer} WPM)
              </Button>
            )
          )}
          <div className={s.slot}>
            <Button size="large" onClick={() => setPrompts(null)}>
              Change
            </Button>
            <Button size="large" appearance="primary" onClick={start}>
              Play again
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const copied = wrong ? compare(prompt.word, typed) : []
  const showCode = silent || submitted
  return (
    <div className={s.root}>
      {bar}
      <div className={s.stage}>
        <div className={s.signal}>
          {showCode ? (
            [...prompt.word].map((c, i) => (
              <Code
                key={i}
                char={c}
                className={mergeClasses(s.code, correct && s.right, wrong && !copied[i] && s.wrong)}
              />
            ))
          ) : (
            <Button
              className={s.listen}
              shape="circular"
              icon={<Speaker248Regular />}
              aria-label="Replay"
              onClick={hearAgain}
            />
          )}
        </div>
        <div className={s.answer} aria-live="polite">
          <div className={mergeClasses(s.word, correct && s.right)}>
            {wrong
              ? [...prompt.word].map((c, i) => (
                  <span key={i} className={mergeClasses(!copied[i] && s.wrong)}>
                    {c}
                  </span>
                ))
              : typed}
          </div>
          <Text className={mergeClasses(s.note, s.wrong)}>{wrong && `You typed ${typed}`}</Text>
        </div>
        <div className={s.slot}>
          {wrong && (
            <>
              {!silent && (
                <Button size="large" onClick={hearAgain}>
                  Replay
                </Button>
              )}
              <Button size="large" appearance="primary" onClick={advance}>
                Continue
              </Button>
            </>
          )}
        </div>
      </div>
      <Keypad chars={pool} disabled={submitted} onPress={add} />
      <div className={s.controls}>
        <Button
          size="large"
          icon={<Backspace24Regular />}
          aria-label="Delete"
          disabledFocusable={submitted || !typed}
          onClick={remove}
        />
        <Button size="large" appearance="primary" disabledFocusable={submitted || !typed} onClick={submit}>
          Enter
        </Button>
      </div>
    </div>
  )
}

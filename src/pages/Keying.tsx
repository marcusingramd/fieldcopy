import { useEffect, useState } from 'react'
import { Button, ProgressBar, Tab, TabList, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { Dismiss24Regular } from '@fluentui/react-icons'
import { Code } from '../components/Code'
import { CodeText } from '../components/CodeText'
import { KeyPads } from '../components/KeyPads'
import { KeyedNote, KeyedText, readKeyed, type KeyedItem } from '../components/KeyedText'
import { KeyingSettings, KeyingSpeed } from '../components/KeyingSettings'
import { StartScreen } from '../components/StartScreen'
import { TimingPanel } from '../components/TimingPanel'
import { SilentToggle } from '../components/SilentToggle'
import { wake } from '../lib/audio'
import { findProsign } from '../lib/codes'
import { keepStorage } from '../lib/device'
import { knownChars, pickReview } from '../lib/levels'
import { MORSE, decodeChar } from '../lib/morse'
import { worth } from '../lib/points'
import { getData, recordPoints, updateSettings, useData } from '../lib/store'
import { addTiming, ditLength, emptyTiming, type Kind, type Mark } from '../lib/timing'
import { useKey } from '../lib/useKey'
import { useKeydown } from '../lib/useKeydown'
import { buildRound, charactersIn } from '../lib/words'

type Mode = 'characters' | 'words' | 'free'

const CHARACTERS = 20
const NEXT_DELAY = 500
const FREE_LENGTH = 60

/** Gaps that can be measured in each mode, along with the tones. */
const MEASURED: Record<Mode, Kind[]> = {
  characters: ['dit', 'dah', 'element'],
  words: ['dit', 'dah', 'element', 'letter'],
  free: ['dit', 'dah', 'element', 'letter', 'word'],
}

const TEXT: Record<Mode, string> = {
  characters: 'Key each character shown.',
  words: 'Key each word shown, pausing between letters.',
  free: 'Key anything you like and see it as text. Prosigns are recognized too.',
}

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
    paddingBottom: '16px',
    '@media (min-width: 600px)': { maxHeight: '560px' },
  },
  body: { maxWidth: '400px', textAlign: 'center' },
  slot: { display: 'flex', gap: '8px', marginTop: '8px' },
  target: {
    fontSize: '72px',
    lineHeight: '88px',
    fontWeight: tokens.fontWeightSemibold,
    '@media (max-width: 599px)': { fontSize: '56px', lineHeight: '72px' },
  },
  small: { '@media (max-width: 599px)': { fontSize: '44px' } },
  ahead: { color: tokens.colorNeutralForegroundDisabled },
  free: {
    width: '100%',
    minHeight: '88px',
    fontSize: '32px',
    lineHeight: '44px',
    fontFamily: tokens.fontFamilyMonospace,
    fontWeight: tokens.fontWeightMedium,
    textAlign: 'center',
    overflowWrap: 'anywhere',
  },
  signal: { height: '28px', fontSize: '24px', display: 'flex', alignItems: 'center' },
  note: { minHeight: '20px', display: 'flex', alignItems: 'center', gap: '12px' },
  hint: { fontSize: '12px' },
  right: { color: tokens.colorPaletteGreenForeground1 },
  wrong: { color: tokens.colorPaletteRedForeground1 },
  muted: { color: tokens.colorNeutralForeground3 },
  big: { fontSize: '96px', lineHeight: '112px', fontWeight: tokens.fontWeightSemibold },
})

export function Keying({ onExit }: { onExit: () => void }) {
  const s = useStyles()
  const { settings, progress } = useData()
  const { keying } = settings
  const [phase, setPhase] = useState<'setup' | 'ready' | 'playing' | 'over'>(keying.configured ? 'ready' : 'setup')
  const [mode, setMode] = useState<Mode>('characters')
  const [prompts, setPrompts] = useState<string[]>([])
  const [index, setIndex] = useState(0)
  /** Letters of the current prompt keyed so far. */
  const [letter, setLetter] = useState(0)
  const [results, setResults] = useState<{ char: string; correct: boolean }[]>([])
  /** The last wrong signal, until the letter is keyed correctly. */
  const [mistake, setMistake] = useState<string | null>(null)
  /** How many characters the round is made from. */
  const [characters, setCharacters] = useState(0)
  const [items, setItems] = useState<KeyedItem[]>([])
  const [timing, setTiming] = useState(emptyTiming)

  const prompt = prompts[index] ?? ''
  const complete = phase === 'playing' && mode !== 'free' && letter >= prompt.length
  const right = results.filter((r) => r.correct).length
  const points = Math.round(right * worth(characters, keying.wpm))

  const addItem = (item: KeyedItem) => setItems((all) => [...all, item].slice(-FREE_LENGTH))

  const onChar = (code: string, marks: Mark[]) => {
    if (phase !== 'playing') return
    setTiming((t) => ({ ...t, last: { code, marks } }))
    if (mode === 'free') return addItem(readKeyed(code))
    const char = decodeChar(code)
    if (complete) return
    const target = prompt[letter]
    if (char !== target) return setMistake(code)
    setResults([...results, { char: target, correct: mistake === null }])
    setMistake(null)
    setLetter(letter + 1)
  }
  const onWord = () => {
    if (phase === 'playing' && mode === 'free') addItem({ char: ' ' })
  }
  const onTiming = (kind: Kind, seconds: number) => {
    if (phase !== 'playing') return
    if (kind === 'letter' || kind === 'word') {
      if (mode === 'characters') return
      // Within a prompted word every pause is between letters. Pauses before a word or after a mistake do not count.
      if (mode === 'words') {
        if (letter === 0 || complete || mistake !== null) return
        kind = 'letter'
      }
    }
    setTiming((t) => addTiming(t, kind, seconds, ditLength(keying)))
  }
  const isUnfinished = (code: string) => {
    const target = MORSE[prompt[letter]]
    return mode !== 'free' && !!target && target !== code && target.startsWith(code)
  }
  const { signal, down, press, release } = useKey(phase === 'playing', { onChar, onWord, onTiming, isUnfinished })

  useKeydown((e) => {
    if (e.key === 'Escape') onExit()
  })

  useEffect(() => {
    if (!complete) return
    const timer = setTimeout(() => {
      if (index + 1 < prompts.length) {
        setIndex(index + 1)
        setLetter(0)
        return
      }
      keepStorage()
      recordPoints(mode === 'words' ? 'keyedWords' : 'keyedCharacters', points)
      setPhase('over')
    }, NEXT_DELAY)
    return () => clearTimeout(timer)
  }, [complete, index, prompts, mode, points])

  const start = () => {
    wake()
    const { progress } = getData()
    const pool = knownChars(progress)
    setCharacters(mode === 'words' ? charactersIn(progress, 'words') : pool.length)
    setPrompts(
      mode === 'words'
        ? buildRound(progress, 'words')
        : Array.from({ length: CHARACTERS }, () => pickReview(progress, pool)),
    )
    setIndex(0)
    setLetter(0)
    setResults([])
    setMistake(null)
    setItems([])
    setTiming(emptyTiming())
    setPhase('playing')
  }

  const bar = (
    <div className={s.bar}>
      <Button data-toolbar appearance="subtle" icon={<Dismiss24Regular />} aria-label="Exit" onClick={onExit} />
      {phase === 'playing' && mode !== 'free' ? (
        <>
          <ProgressBar
            value={index / prompts.length}
            color={mistake === null ? 'brand' : 'error'}
            thickness="large"
            aria-label="Progress"
          />
          <Text className={mergeClasses(s.count, s.muted)}>
            {index}/{prompts.length}
          </Text>
        </>
      ) : (
        <span className={s.spacer} />
      )}
      <SilentToggle />
    </div>
  )

  if (phase === 'setup') {
    return (
      <div className={s.root}>
        {bar}
        <div className={s.stage}>
          <Text as="h1" size={700} weight="bold" style={{ margin: 0 }}>
            Your key
          </Text>
          <Text className={s.body}>
            {keying.type === 'straight'
              ? 'With a straight key you use one key. Press it briefly for a dit and hold it longer for a dah.'
              : 'With paddles you use two keys, one for dits and one for dahs. Hold both to alternate between them.'}
          </Text>
          <KeyingSettings />
          <Button
            size="large"
            appearance="primary"
            onClick={() => {
              updateSettings({ keying: { ...keying, configured: true } })
              setPhase('ready')
            }}
          >
            Done
          </Button>
        </div>
      </div>
    )
  }

  if (phase === 'ready') {
    const best = progress.points
    return (
      <div className={s.root}>
        {bar}
        <StartScreen
          title="Keying"
          options={
            <TabList appearance="subtle-circular" selectedValue={mode} onTabSelect={(_, d) => setMode(d.value as Mode)}>
              <Tab value="characters">Characters</Tab>
              <Tab value="words">Words</Tab>
              <Tab value="free">Free</Tab>
            </TabList>
          }
          text={TEXT[mode]}
          stats={[
            { label: 'Best characters', value: best.keyedCharacters || '–' },
            { label: 'Best words', value: best.keyedWords || '–' },
            {
              label: 'Characters in play',
              value: mode === 'words' ? charactersIn(progress, 'words') : knownChars(progress).length,
            },
          ]}
          settings={<KeyingSpeed />}
          extra={
            <Button size="large" onClick={() => setPhase('setup')}>
              Change keys
            </Button>
          }
          onStart={start}
        />
      </div>
    )
  }

  if (phase === 'over') {
    const missed = [...new Set(results.filter((r) => !r.correct).map((r) => r.char))]
    return (
      <div className={s.root}>
        {bar}
        <div className={s.stage}>
          <Text className={s.big}>{points}</Text>
          <Text size={500}>Points</Text>
          <Text className={s.muted}>
            {Math.round((right / results.length) * 100)}% correct, {characters} characters, {keying.wpm} WPM
          </Text>
          <Text className={s.muted}>
            Best {mode === 'words' ? progress.points.keyedWords : progress.points.keyedCharacters}
          </Text>
          {missed.length > 0 && <Text className={mergeClasses(s.body, s.muted)}>Missed: {missed.join(' ')}</Text>}
          <TimingPanel summary timing={timing} keying={keying} kinds={MEASURED[mode]} />
          <div className={s.slot}>
            <Button size="large" onClick={() => setPhase('ready')}>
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

  const wrongChar = mistake === null ? null : decodeChar(mistake)
  const wrongProsign = mistake === null ? undefined : findProsign(mistake)
  return (
    <div className={s.root}>
      {bar}
      <div className={s.stage}>
        {mode === 'free' ? (
          <div className={s.free} aria-live="polite">
            <KeyedText items={items} />
          </div>
        ) : (
          <div className={mergeClasses(s.target, prompt.length > 5 && s.small, complete && s.right)}>
            {[...prompt].map((c, i) => (
              <span
                key={i}
                className={mergeClasses(
                  i < letter && s.right,
                  i > letter && s.ahead,
                  i === letter && mistake !== null && s.wrong,
                )}
              >
                {c}
              </span>
            ))}
          </div>
        )}
        <div className={s.signal}>{signal.code && <Code code={signal.code} />}</div>
        <div className={s.note} aria-live="polite">
          {mode === 'free' ? (
            <>
              <KeyedNote items={items} />
              <Button
                disabledFocusable={!items.length}
                onClick={() => {
                  setItems([])
                  setTiming(emptyTiming())
                }}
              >
                Clear
              </Button>
            </>
          ) : (
            mistake !== null && (
              <>
                <Text className={s.wrong}>
                  {wrongChar ? (
                    `You keyed ${wrongChar}`
                  ) : wrongProsign ? (
                    <>
                      You keyed <CodeText id={wrongProsign.id} />
                    </>
                  ) : (
                    'Not a character'
                  )}
                </Text>
                <Text>{prompt[letter]} is</Text>
                <Code code={MORSE[prompt[letter]]} className={s.hint} />
              </>
            )
          )}
        </div>
        <TimingPanel timing={timing} keying={keying} kinds={MEASURED[mode]} />
      </div>
      <KeyPads down={down} onPress={press} onRelease={release} />
    </div>
  )
}

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Button, ProgressBar, Tab, TabList, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { Dismiss24Regular } from '@fluentui/react-icons'
import { Code } from '../components/Code'
import { KeyingSettings, KeyingSpeed } from '../components/KeyingSettings'
import { StartScreen } from '../components/StartScreen'
import { SilentToggle } from '../components/SilentToggle'
import { wake } from '../lib/audio'
import { keepStorage } from '../lib/device'
import { Keyer, type Contact } from '../lib/keyer'
import { knownChars, pickReview } from '../lib/levels'
import { MORSE, decodeChar } from '../lib/morse'
import { getData, updateProgress, updateSettings, useData } from '../lib/store'
import { buildRound } from '../lib/words'

type Mode = 'characters' | 'words' | 'free'

const CHARACTERS = 20
const NEXT_DELAY = 500
const FREE_LENGTH = 60

const TEXT: Record<Mode, string> = {
  characters: 'Key each character shown.',
  words: 'Key each word shown, pausing between letters.',
  free: 'Key anything you like and see it as text.',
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
    '@media (min-width: 600px)': { maxHeight: '480px' },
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
    fontWeight: tokens.fontWeightSemibold,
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
  pads: { display: 'flex', gap: '12px' },
  pad: {
    flex: 1,
    height: '128px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px',
    borderRadius: tokens.borderRadiusXLarge,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    backgroundColor: tokens.colorNeutralBackground2,
    cursor: 'pointer',
    touchAction: 'none',
    userSelect: 'none',
    WebkitUserSelect: 'none',
    WebkitTouchCallout: 'none',
  },
  pressed: { backgroundColor: tokens.colorBrandBackground, color: tokens.colorNeutralForegroundOnBrand },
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
  const [text, setText] = useState('')
  const [signal, setSignal] = useState({ code: '', on: false })
  const [down, setDown] = useState<Contact[]>([])

  const prompt = prompts[index] ?? ''
  const complete = phase === 'playing' && mode !== 'free' && letter >= prompt.length
  const score = results.length ? Math.round((results.filter((r) => r.correct).length / results.length) * 100) : 0

  const onChar = (code: string) => {
    if (phase !== 'playing') return
    const char = decodeChar(code)
    if (mode === 'free') return setText((t) => (t + (char ?? '?')).slice(-FREE_LENGTH))
    if (complete) return
    const target = prompt[letter]
    if (char !== target) return setMistake(code)
    setResults([...results, { char: target, correct: mistake === null }])
    setMistake(null)
    setLetter(letter + 1)
  }
  const onWord = () => {
    if (phase === 'playing' && mode === 'free') setText((t) => (t && !t.endsWith(' ') ? t + ' ' : t))
  }
  const handlers = useRef({ onChar, onWord })
  useEffect(() => {
    handlers.current = { onChar, onWord }
  })

  const [keyer] = useState(
    () =>
      new Keyer({
        onSignal: (code, on) => setSignal({ code, on }),
        onChar: (code) => handlers.current.onChar(code),
        onWord: () => handlers.current.onWord(),
      }),
  )

  const press = (contact: Contact) => {
    keyer.press(contact)
    setDown((d) => (d.includes(contact) ? d : [...d, contact]))
  }
  const release = (contact: Contact) => {
    keyer.release(contact)
    setDown((d) => d.filter((c) => c !== contact))
  }

  // Raw listeners, because keying needs releases and may use Ctrl or Shift.
  useEffect(() => {
    const contactFor = (code: string): Contact | null => {
      if (keying.type === 'straight') return code === keying.straight.code ? 'straight' : null
      return code === keying.dit.code ? 'dit' : code === keying.dah.code ? 'dah' : null
    }
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onExit()
      const contact = phase === 'playing' && contactFor(e.code)
      if (!contact) return
      e.preventDefault()
      if (!e.repeat) press(contact)
    }
    const onUp = (e: KeyboardEvent) => {
      const contact = phase === 'playing' && contactFor(e.code)
      if (!contact) return
      e.preventDefault()
      release(contact)
    }
    const onBlur = () => {
      keyer.reset()
      setDown([])
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', onBlur)
    }
  })

  useEffect(() => {
    setDown([])
    return () => keyer.reset()
  }, [keyer, phase])

  useEffect(() => {
    if (!complete) return
    const timer = setTimeout(() => {
      if (index + 1 < prompts.length) {
        setIndex(index + 1)
        setLetter(0)
        return
      }
      const field = mode === 'words' ? 'keyedWords' : 'keyedCharacters'
      keepStorage()
      updateProgress((p) => ({ ...p, best: { ...p.best, [field]: Math.max(p.best[field], score) } }))
      setPhase('over')
    }, NEXT_DELAY)
    return () => clearTimeout(timer)
  }, [complete, index, prompts, mode, score])

  const start = () => {
    wake()
    const { progress } = getData()
    const pool = knownChars(progress)
    setPrompts(
      mode === 'words'
        ? buildRound(progress, 'words')
        : Array.from({ length: CHARACTERS }, () => pickReview(progress, pool)),
    )
    setIndex(0)
    setLetter(0)
    setResults([])
    setMistake(null)
    setText('')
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
          <Text as="h1" size={700} weight="semibold" style={{ margin: 0 }}>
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
    const { best } = progress
    return (
      <div className={s.root}>
        {bar}
        <StartScreen
          title="Keying"
          options={
            <TabList selectedValue={mode} onTabSelect={(_, d) => setMode(d.value as Mode)}>
              <Tab value="characters">Characters</Tab>
              <Tab value="words">Words</Tab>
              <Tab value="free">Free</Tab>
            </TabList>
          }
          text={TEXT[mode]}
          stats={[
            { label: 'Best characters', value: best.keyedCharacters ? `${best.keyedCharacters}%` : '–' },
            { label: 'Best words', value: best.keyedWords ? `${best.keyedWords}%` : '–' },
            { label: 'Characters in use', value: knownChars(progress).length },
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
          <Text className={s.big}>{score}%</Text>
          <Text size={500}>Best {mode === 'words' ? progress.best.keyedWords : progress.best.keyedCharacters}%</Text>
          {missed.length > 0 && <Text className={mergeClasses(s.body, s.muted)}>Missed: {missed.join(' ')}</Text>}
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

  const pad = (contact: Contact, name: string) => (
    <div
      key={contact}
      role="button"
      aria-label={name}
      className={mergeClasses(s.pad, down.includes(contact) && s.pressed)}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        press(contact)
      }}
      onPointerUp={() => release(contact)}
      onPointerCancel={() => release(contact)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Text size={500} weight="semibold">
        {name}
      </Text>
      <Text size={200}>{keying[contact].label}</Text>
    </div>
  )

  const wrongChar = mistake === null ? null : decodeChar(mistake)
  return (
    <div className={s.root}>
      {bar}
      <div className={s.stage}>
        {mode === 'free' ? (
          <div className={s.free} aria-live="polite">
            {text}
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
            <Button disabledFocusable={!text} onClick={() => setText('')}>
              Clear
            </Button>
          ) : (
            mistake !== null && (
              <>
                <Text className={s.wrong}>{wrongChar ? `You keyed ${wrongChar}` : 'Not a character'}</Text>
                <Text>{prompt[letter]} is</Text>
                <Code code={MORSE[prompt[letter]]} className={s.hint} />
              </>
            )
          )}
        </div>
      </div>
      <div className={s.pads}>
        {keying.type === 'straight' ? pad('straight', 'Key') : [pad('dit', 'Dit'), pad('dah', 'Dah')]}
      </div>
    </div>
  )
}

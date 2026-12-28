import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Button, Tab, TabList, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { Dismiss24Regular, Pause24Regular, Speaker220Regular } from '@fluentui/react-icons'
import { Code } from '../components/Code'
import { Keypad } from '../components/Keypad'
import { SpeedSettings } from '../components/SpeedSettings'
import { StartScreen } from '../components/StartScreen'
import { SilentToggle } from '../components/SilentToggle'
import { duration, play, stop } from '../lib/audio'
import { keepStorage } from '../lib/device'
import { knownChars, masteredCount, pickReview, recordAnswer } from '../lib/levels'
import { LETTERS } from '../lib/morse'
import { getData, updateProgress, useData } from '../lib/store'
import { inToolbar, useKeydown } from '../lib/useKeydown'
import { pickWord } from '../lib/words'

type Mode = 'characters' | 'words'

interface Signal {
  id: number
  /** One character, or a word. */
  text: string
  /** Position in the field, 0–1. */
  x: number
  y: number
  /** Seconds to reach the ground. */
  fall: number
  state: 'falling' | 'cleared' | 'landed'
  /** Seconds since cleared or landed. */
  age: number
}

interface Game {
  signals: Signal[]
  score: number
  lives: number
  /** Seconds until the next signal. */
  next: number
  /** Seconds left of the lost-life highlight. */
  hurt: number
  missed: string[]
  /** Letters typed so far of a word. */
  typed: string
}

const LIVES = 5
const FALL = { start: 9, min: 4 }
const GAP = { start: 3.6, min: 1.5 }
const PACE = 0.975
/** Extra seconds for each further letter of a word. */
const TYPING = 0.5
const LINGER = { cleared: 0.35, landed: 1.4 }

const newGame = (): Game => ({ signals: [], score: 0, lives: LIVES, next: 0.4, hurt: 0, missed: [], typed: '' })

/** Words get longer as the score rises. In silent mode they stay short enough to fit on a phone. */
const wordLength = (score: number, silent: boolean) => Math.min(silent ? 4 : 5, 3 + Math.floor(score / 8))

const useStyles = makeStyles({
  root: {
    height: '100dvh',
    minHeight: '480px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    width: '100%',
    maxWidth: '720px',
    margin: '0 auto',
    padding: '12px 16px calc(16px + env(safe-area-inset-bottom))',
  },
  bar: { display: 'flex', alignItems: 'center', gap: '4px', height: '40px', flexShrink: 0 },
  stats: {
    flex: 1,
    display: 'flex',
    justifyContent: 'center',
    gap: '24px',
    fontVariantNumeric: 'tabular-nums',
  },
  field: {
    position: 'relative',
    flex: 1,
    overflow: 'hidden',
    borderBottom: `2px solid ${tokens.colorNeutralStroke1}`,
  },
  signal: {
    position: 'absolute',
    height: '48px',
    minWidth: '64px',
    padding: '0 14px',
    gap: '10px',
    whiteSpace: 'nowrap',
    touchAction: 'manipulation',
  },
  code: { fontSize: '12px' },
  small: { fontSize: '9px' },
  playing: { ...borderColor(tokens.colorBrandStroke1), color: tokens.colorBrandForeground1 },
  cleared: { ...borderColor(tokens.colorPaletteGreenBorder2), color: tokens.colorPaletteGreenForeground1 },
  landed: { ...borderColor(tokens.colorPaletteRedBorder2), color: tokens.colorPaletteRedForeground1 },
  hurt: { color: tokens.colorPaletteRedForeground1 },
  panel: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    gap: '16px',
    paddingBottom: '56px',
  },
  buttons: { display: 'flex', gap: '8px' },
  big: { fontSize: '96px', lineHeight: '112px', fontWeight: tokens.fontWeightSemibold },
  muted: { color: tokens.colorNeutralForeground3 },
})

function borderColor(color: string) {
  return { borderTopColor: color, borderRightColor: color, borderBottomColor: color, borderLeftColor: color }
}

export function Falling({ onExit }: { onExit: () => void }) {
  const s = useStyles()
  const { settings, progress } = useData()
  const { silent } = settings
  const [mode, setMode] = useState<Mode>('characters')
  const bestField = mode === 'words' ? 'fallingWords' : 'falling'
  const [phase, setPhase] = useState<'ready' | 'playing' | 'paused' | 'over'>('ready')
  const [playingId, setPlayingId] = useState<number | null>(null)
  const [, render] = useReducer((n: number) => n + 1, 0)
  // Mutated by the frame loop; `render` redraws it.
  const game = useRef(newGame())
  const nextId = useRef(0)
  // Fixed for the round, so keys do not move mid-game.
  const pool = useMemo(() => {
    const known = knownChars(getData().progress)
    return mode === 'words' ? known.filter((c) => LETTERS.includes(c)) : known
  }, [mode, phase === 'ready' || phase === 'over'])

  const hear = (signal: Signal) => {
    if (getData().settings.silent) return
    setPlayingId(signal.id)
    play(signal.text, getData().settings, () => setPlayingId(null))
  }

  const pickText = () => {
    if (mode === 'characters') return pickReview(getData().progress, pool)
    const g = game.current
    const falling = g.signals.filter((x) => x.state === 'falling').map((x) => x.text)
    return pickWord(pool, wordLength(g.score, silent), falling)
  }

  const spawn = () => {
    const g = game.current
    const text = pickText()
    const typing = (text.length - 1) * TYPING
    const pace = PACE ** g.score
    const sound = silent ? 0 : duration(text, settings)
    const lastX = g.signals.at(-1)?.x ?? 0.5
    const signal: Signal = {
      id: nextId.current++,
      text,
      // Always well to one side of the previous signal.
      x: (lastX + 0.3 + Math.random() * 0.4) % 1,
      y: 0,
      fall: Math.max(FALL.min, FALL.start * pace) + sound + typing,
      state: 'falling',
      age: 0,
    }
    g.signals.push(signal)
    // Leave time to hear one signal before the next begins.
    g.next = Math.max(GAP.min, GAP.start * pace, sound + typing + 0.6)
    hear(signal)
  }

  const record = (text: string, correct: boolean) =>
    updateProgress((p) => [...text].reduce((next, c) => recordAnswer(next, c, correct, silent), p))

  const loseLife = () => {
    const g = game.current
    g.lives--
    g.hurt = 0.6
    if (g.lives > 0) return
    stop()
    setPlayingId(null)
    keepStorage()
    updateProgress((p) => ({ ...p, best: { ...p.best, [bestField]: Math.max(p.best[bestField], g.score) } }))
    setPhase('over')
  }

  const tick = (dt: number) => {
    const g = game.current
    if (g.lives <= 0) return
    for (const signal of g.signals) {
      if (signal.state !== 'falling') {
        signal.age += dt
        continue
      }
      signal.y += dt / signal.fall
      if (signal.y < 1) continue
      signal.y = 1
      signal.state = 'landed'
      if (!g.missed.includes(signal.text)) g.missed.push(signal.text)
      const copied = signal.text.startsWith(g.typed) ? g.typed : ''
      // Of a word, the letters typed were right and the next one was not. The rest were not reached.
      record(copied, true)
      record(signal.text[copied.length], false)
      if (!lowest(g.typed)) g.typed = ''
      loseLife()
      if (g.lives <= 0) return
    }
    g.signals = g.signals.filter((x) => x.state === 'falling' || x.age < LINGER[x.state])
    g.next -= dt
    g.hurt -= dt
    if (!g.signals.some((x) => x.state === 'falling')) g.next = Math.min(g.next, 0.5)
    if (g.next <= 0) spawn()
    render()
  }
  const tickRef = useRef(tick)
  useEffect(() => {
    tickRef.current = tick
  })

  useEffect(() => {
    if (phase !== 'playing') return
    let last = performance.now()
    let frame = requestAnimationFrame(function loop(now) {
      frame = requestAnimationFrame(loop)
      tickRef.current(Math.min((now - last) / 1000, 0.05))
      last = now
    })
    return () => cancelAnimationFrame(frame)
  }, [phase])

  const pause = () => {
    stop()
    setPlayingId(null)
    setPhase((p) => (p === 'playing' ? 'paused' : p))
  }

  useEffect(() => {
    const onHide = () => {
      if (document.hidden) pause()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('blur', pause)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('blur', pause)
      stop()
    }
  }, [])

  const start = () => {
    game.current = newGame()
    setPhase('playing')
  }

  /** The falling signal nearest the ground that starts with these letters. */
  function lowest(start = ''): Signal | undefined {
    return game.current.signals
      .filter((x) => x.state === 'falling' && x.text.startsWith(start))
      .sort((a, b) => b.y - a.y)[0]
  }

  const respond = (char: string) => {
    const g = game.current
    if (phase !== 'playing' || g.lives <= 0) return
    const typed = g.typed + char
    const hit = lowest(typed)
    if (hit?.text === typed) {
      hit.state = 'cleared'
      g.score++
      g.typed = ''
      if (hit.id === playingId) {
        stop()
        setPlayingId(null)
      }
      record(hit.text, true)
    } else if (hit) g.typed = typed
    else if (lowest()) loseLife()
    render()
  }

  useKeydown((e) => {
    if (e.key === 'Escape') return onExit()
    if (phase !== 'playing' || inToolbar(e)) return
    const char = e.key.toUpperCase()
    if (e.key === ' ') {
      const signal = lowest(game.current.typed)
      if (signal) hear(signal)
    } else if (pool.includes(char)) respond(char)
    else if (e.key !== 'Enter') return
    e.preventDefault()
  })

  const g = game.current
  /** The word being typed. */
  const current = g.typed ? lowest(g.typed) : undefined
  const active = phase === 'playing' || phase === 'paused'
  return (
    <div className={s.root}>
      <div className={s.bar}>
        <Button data-toolbar appearance="subtle" icon={<Dismiss24Regular />} aria-label="Exit" onClick={onExit} />
        <div className={s.stats}>
          {active && (
            <>
              <Text>Score {g.score}</Text>
              <Text className={mergeClasses(g.hurt > 0 && s.hurt)}>Lives {g.lives}</Text>
            </>
          )}
        </div>
        {phase === 'playing' && (
          <Button data-toolbar appearance="subtle" icon={<Pause24Regular />} aria-label="Pause" onClick={pause} />
        )}
        <SilentToggle />
      </div>

      {phase === 'ready' && (
        <StartScreen
          title="Falling signals"
          options={
            <TabList selectedValue={mode} onTabSelect={(_, d) => setMode(d.value as Mode)}>
              <Tab value="characters">Characters</Tab>
              <Tab value="words">Words</Tab>
            </TabList>
          }
          text={
            <>
              Type each {mode === 'words' ? 'word' : 'character'} before its signal reaches the bottom. You lose a life
              if you miss one or press the wrong key. {!silent && 'Tap a signal to hear it again.'}
            </>
          }
          stats={[
            { label: 'Best characters', value: progress.best.falling || '–' },
            { label: 'Best words', value: progress.best.fallingWords || '–' },
            { label: 'Characters mastered', value: masteredCount(progress) },
          ]}
          settings={!silent && <SpeedSettings />}
          onStart={start}
        />
      )}

      {phase === 'paused' && (
        <div className={s.panel}>
          <Text size={700} weight="semibold">
            Paused
          </Text>
          <Button size="large" appearance="primary" autoFocus onClick={() => setPhase('playing')}>
            Resume
          </Button>
        </div>
      )}

      {phase === 'over' && (
        <div className={s.panel}>
          <Text className={s.big}>{g.score}</Text>
          <Text size={500}>Best {progress.best[bestField]}</Text>
          {g.missed.length > 0 && (
            <Text className={s.muted}>Missed: {g.missed.join(mode === 'words' ? ', ' : ' ')}</Text>
          )}
          <div className={s.buttons}>
            <Button size="large" onClick={() => setPhase('ready')}>
              Change
            </Button>
            <Button size="large" appearance="primary" onClick={start}>
              Play again
            </Button>
          </div>
        </div>
      )}

      {phase === 'playing' && (
        <>
          <div className={mergeClasses(s.field, g.hurt > 0 && s.landed)}>
            {g.signals.map((x) => (
              <Button
                key={x.id}
                tabIndex={-1}
                className={mergeClasses(
                  s.signal,
                  x.id === playingId && s.playing,
                  x.state === 'cleared' && s.cleared,
                  x.state === 'landed' && s.landed,
                )}
                style={{
                  left: `${x.x * 100}%`,
                  top: `${x.y * 100}%`,
                  transform: `translate(${-x.x * 100}%, ${-x.y * 100}%)`,
                }}
                aria-label={x.state === 'falling' ? 'Signal' : x.text}
                onClick={() => x.state === 'falling' && hear(x)}
              >
                {(x.state !== 'falling' || x === current) && (
                  <Text size={500} weight="semibold">
                    {x.state === 'falling' ? g.typed : x.text}
                  </Text>
                )}
                {silent || (x.state !== 'falling' && mode === 'characters')
                  ? [...x.text].map((c, i) => <Code key={i} char={c} className={mode === 'words' ? s.small : s.code} />)
                  : x.state === 'falling' && <Speaker220Regular />}
              </Button>
            ))}
          </div>
          <Keypad chars={pool} onPress={respond} />
        </>
      )}
    </div>
  )
}

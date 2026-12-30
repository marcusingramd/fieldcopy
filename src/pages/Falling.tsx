import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Button, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { Dismiss24Regular, Pause24Regular, Speaker220Regular } from '@fluentui/react-icons'
import { Code } from '../components/Code'
import { Keypad } from '../components/Keypad'
import { SpeedSettings } from '../components/SpeedSettings'
import { StartScreen } from '../components/StartScreen'
import { SilentToggle } from '../components/SilentToggle'
import { duration, play, stop } from '../lib/audio'
import { keepStorage } from '../lib/device'
import { knownChars, masteredCount, pickReview, recordAnswer } from '../lib/levels'
import { worth } from '../lib/points'
import { getData, recordPoints, updateProgress, useData } from '../lib/store'
import { inToolbar, useKeydown } from '../lib/useKeydown'

interface Signal {
  id: number
  char: string
  /** Position in the field, 0–1. */
  x: number
  y: number
  /** Seconds to reach the ground. */
  fall: number
  state: 'falling' | 'cleared' | 'landed'
  /** Seconds since cleared or landed. */
  age: number
  /** Whether it was shown, as it is in silent mode. */
  read: boolean
}

interface Game {
  signals: Signal[]
  cleared: number
  points: number
  lives: number
  /** Seconds until the next signal. */
  next: number
  /** Seconds left of the lost-life highlight. */
  hurt: number
  missed: string[]
}

const LIVES = 5
const FALL = { start: 9, min: 4 }
const GAP = { start: 3.6, min: 1.5 }
const PACE = 0.975
const LINGER = { cleared: 0.35, landed: 1.4 }

const newGame = (): Game => ({ signals: [], cleared: 0, points: 0, lives: LIVES, next: 0.4, hurt: 0, missed: [] })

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
  // Puts the title where the other activities have it.
  start: { gap: 0 },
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
  const [phase, setPhase] = useState<'ready' | 'playing' | 'paused' | 'over'>('ready')
  const [playingId, setPlayingId] = useState<number | null>(null)
  const [, render] = useReducer((n: number) => n + 1, 0)
  // Mutated by the frame loop; `render` redraws it.
  const game = useRef(newGame())
  const nextId = useRef(0)
  // Fixed for the round, so keys do not move mid-game.
  const pool = useMemo(() => knownChars(getData().progress), [phase === 'ready' || phase === 'over'])

  const hear = (signal: Signal) => {
    if (getData().settings.silent) return
    setPlayingId(signal.id)
    play(signal.char, getData().settings, () => setPlayingId(null))
  }

  const spawn = () => {
    const g = game.current
    const pace = PACE ** g.cleared
    const sound = silent ? 0 : duration(pickNext.current, settings)
    const lastX = g.signals.at(-1)?.x ?? 0.5
    const signal: Signal = {
      id: nextId.current++,
      char: pickNext.current,
      // Always well to one side of the previous signal.
      x: (lastX + 0.3 + Math.random() * 0.4) % 1,
      y: 0,
      fall: Math.max(FALL.min, FALL.start * pace) + sound,
      state: 'falling',
      age: 0,
      read: silent,
    }
    g.signals.push(signal)
    // Leave time to hear one signal before the next begins.
    g.next = Math.max(GAP.min, GAP.start * pace, sound + 0.6)
    pickNext.current = pickReview(getData().progress, pool)
    hear(signal)
  }
  const pickNext = useRef('')

  const loseLife = () => {
    const g = game.current
    g.lives--
    g.hurt = 0.6
    if (g.lives > 0) return
    stop()
    setPlayingId(null)
    keepStorage()
    recordPoints('falling', g.points)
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
      if (silent) signal.read = true
      signal.y += dt / signal.fall
      if (signal.y < 1) continue
      signal.y = 1
      signal.state = 'landed'
      if (!g.missed.includes(signal.char)) g.missed.push(signal.char)
      updateProgress((p) => recordAnswer(p, signal.char, false, silent))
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
    pickNext.current = pickReview(getData().progress, pool)
    setPhase('playing')
  }

  /** The falling signal nearest the ground, optionally of one character. */
  const lowest = (char?: string) =>
    game.current.signals
      .filter((x) => x.state === 'falling' && (!char || x.char === char))
      .sort((a, b) => b.y - a.y)[0] as Signal | undefined

  const respond = (char: string) => {
    if (phase !== 'playing' || game.current.lives <= 0) return
    const hit = lowest(char)
    if (hit) {
      hit.state = 'cleared'
      game.current.cleared++
      if (!hit.read && !silent) game.current.points += worth(pool.length, settings.effectiveWpm)
      if (hit.id === playingId) {
        stop()
        setPlayingId(null)
      }
      updateProgress((p) => recordAnswer(p, hit.char, true, silent))
    } else if (lowest()) {
      loseLife()
    }
    render()
  }

  useKeydown((e) => {
    if (e.key === 'Escape') return onExit()
    if (phase !== 'playing' || inToolbar(e)) return
    const char = e.key.toUpperCase()
    if (e.key === ' ') {
      const signal = lowest()
      if (signal) hear(signal)
    } else if (pool.includes(char)) respond(char)
    else if (e.key !== 'Enter') return
    e.preventDefault()
  })

  const g = game.current
  const active = phase === 'playing' || phase === 'paused'
  return (
    <div className={mergeClasses(s.root, phase === 'ready' && s.start)}>
      <div className={s.bar}>
        <Button data-toolbar appearance="subtle" icon={<Dismiss24Regular />} aria-label="Exit" onClick={onExit} />
        <div className={s.stats}>
          {active && (
            <>
              <Text>{silent ? `Caught ${g.cleared}` : `Score ${Math.round(g.points)}`}</Text>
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
          text={
            <>
              Type each character before its signal reaches the bottom. You lose a life if you miss one or press the
              wrong key. {!silent && 'Tap a signal to hear it again.'}
            </>
          }
          stats={[
            { label: 'Best score', value: progress.points.falling || '–' },
            { label: 'Characters', value: pool.length },
            { label: 'Mastered', value: masteredCount(progress) },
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
          {g.points === 0 && silent ? (
            <>
              <Text className={s.big}>{g.cleared}</Text>
              <Text size={500}>Caught</Text>
              <Text className={s.muted}>No points in silent mode</Text>
            </>
          ) : (
            <>
              <Text className={s.big}>{Math.round(g.points)}</Text>
              <Text size={500}>Points</Text>
              <Text className={s.muted}>
                {g.cleared} caught, {pool.length} characters, {settings.effectiveWpm} WPM
              </Text>
              <Text className={s.muted}>Best {progress.points.falling}</Text>
            </>
          )}
          {g.missed.length > 0 && <Text className={s.muted}>Missed: {g.missed.join(' ')}</Text>}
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
                aria-label={x.state === 'falling' ? 'Signal' : x.char}
                onClick={() => x.state === 'falling' && hear(x)}
              >
                {x.state !== 'falling' && (
                  <Text size={500} weight="semibold">
                    {x.char}
                  </Text>
                )}
                {silent || x.state !== 'falling' ? <Code char={x.char} className={s.code} /> : <Speaker220Regular />}
              </Button>
            ))}
          </div>
          <Keypad chars={pool} onPress={respond} />
        </>
      )}
    </div>
  )
}

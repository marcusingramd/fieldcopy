import { useEffect, useRef, useState } from 'react'
import { Text, makeStyles, tokens } from '@fluentui/react-components'

/** Decibels, where 0 is the loudest possible. Below this nothing is coming in at all. */
const SILENT = -75
const LOUD = -15
/** Seconds without sound before saying so. */
const PATIENCE = 2
/** How far the tone must stand above its quietest and fall below its loudest for the key to count as down, 0–1. */
const DOWN = 0.6

const useStyles = makeStyles({
  root: {
    display: 'grid',
    gap: '10px',
    padding: '12px 16px',
    borderRadius: tokens.borderRadiusLarge,
    backgroundColor: tokens.colorNeutralBackground2,
  },
  row: { display: 'flex', alignItems: 'center', gap: '10px', minHeight: '22px' },
  lamp: {
    width: '14px',
    height: '14px',
    flexShrink: 0,
    borderRadius: '50%',
    border: `2px solid ${tokens.colorNeutralStroke1}`,
    boxSizing: 'border-box',
    '&[data-on]': { backgroundColor: tokens.colorBrandForeground1, border: 'none' },
  },
  muted: { color: tokens.colorNeutralForeground3 },
  track: {
    flex: 1,
    height: '6px',
    borderRadius: '3px',
    overflow: 'hidden',
    backgroundColor: tokens.colorNeutralStroke2,
  },
  level: {
    height: '100%',
    borderRadius: '3px',
    backgroundColor: tokens.colorBrandForeground1,
    transformOrigin: 'left',
    transform: 'scaleX(0)',
  },
})

interface Props {
  analyser: AnalyserNode | null
  /** Pitch being decoded, or null if there is no signal. */
  hz: number | null
  wpm: number | null
  /** Whether the sound comes from another tab. */
  shared: boolean
}

/** Shows that sound is coming in, whether there is Morse in it, and a lamp that follows the key. */
export function Activity({ analyser, hz, wpm, shared }: Props) {
  const s = useStyles()
  const lamp = useRef<HTMLSpanElement>(null)
  const level = useRef<HTMLDivElement>(null)
  const pitch = useRef(hz)
  const [silent, setSilent] = useState(false)
  useEffect(() => {
    pitch.current = hz
  }, [hz])

  useEffect(() => {
    if (!analyser) return
    const sound = new Float32Array(analyser.fftSize)
    const pitches = new Float32Array(analyser.frequencyBinCount)
    const binHz = analyser.context.sampleRate / analyser.fftSize
    let heard = performance.now()
    let shown = SILENT
    let high = -Infinity
    let low = Infinity
    let frame = requestAnimationFrame(function draw(now) {
      frame = requestAnimationFrame(draw)
      analyser.getFloatTimeDomainData(sound)
      const loudness = 10 * Math.log10(sound.reduce((sum, x) => sum + x * x, 0) / sound.length + 1e-12)
      if (loudness > SILENT) heard = now
      setSilent(now - heard > PATIENCE * 1000)
      shown = Math.max(loudness, shown - 1)
      if (level.current)
        level.current.style.transform = `scaleX(${Math.max(0, Math.min(1, (shown - SILENT) / (LOUD - SILENT)))})`
      const at = pitch.current
      let on = false
      if (at !== null) {
        analyser.getFloatFrequencyData(pitches)
        const bin = Math.round(at / binHz)
        const tone = Math.max(-120, pitches[bin - 1], pitches[bin], pitches[bin + 1])
        // The range of the last few seconds, so it works for loud and faint signals alike.
        high = Math.max(tone, high - 0.1)
        low = Math.min(tone, low + 0.1)
        on = high - low > 8 && tone > low + (high - low) * DOWN
      } else {
        high = -Infinity
        low = Infinity
      }
      lamp.current?.toggleAttribute('data-on', on)
    })
    return () => cancelAnimationFrame(frame)
  }, [analyser])

  if (!analyser) return null
  return (
    <div className={s.root}>
      <div className={s.row}>
        <span ref={lamp} className={s.lamp} aria-hidden="true" />
        <Text weight="semibold" role="status">
          {silent && hz === null ? 'No sound coming in' : hz === null ? 'Listening for Morse' : 'Decoding'}
        </Text>
        <Text className={s.muted}>
          {silent && hz === null
            ? shared
              ? 'Check that the tab is playing and not muted.'
              : 'Check the input in Settings.'
            : hz !== null && `${Math.round(hz)} Hz${wpm ? `, ${wpm} WPM` : ''}`}
        </Text>
      </div>
      <div className={s.row} style={{ minHeight: 0 }}>
        <Text size={200} className={s.muted}>
          Sound level
        </Text>
        <div className={s.track} aria-hidden="true">
          <div ref={level} className={s.level} />
        </div>
      </div>
    </div>
  )
}

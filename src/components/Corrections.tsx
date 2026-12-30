import { useEffect, useRef, useState, type RefObject } from 'react'
import { COMPACT, IconButton, Text, color, makeStyles, mono, shape } from '../ui'
import type { Passage } from '../decoder/passages'
import { clock } from './Recordings'

const useStyles = makeStyles({
  root: { display: 'grid', gap: '4px', maxHeight: '60vh', overflowY: 'auto', margin: 0, padding: 0, listStyle: 'none' },
  row: {
    display: 'grid',
    gridTemplateColumns: '40px 48px minmax(0, 1fr) 40px',
    alignItems: 'center',
    gap: '8px',
    [COMPACT]: { gridTemplateColumns: '40px minmax(0, 1fr) 40px', gap: '4px' },
  },
  time: { color: color.onSurfaceVariant, fontVariantNumeric: 'tabular-nums', [COMPACT]: { display: 'none' } },
  text: {
    boxSizing: 'border-box',
    width: '100%',
    height: '44px',
    padding: '0 12px',
    border: 0,
    borderRadius: shape.small,
    backgroundColor: color.surfaceContainerHighest,
    color: color.onSurface,
    fontFamily: mono,
    fontSize: '16px',
    textTransform: 'uppercase',
    ':focus': { outline: `2px solid ${color.primary}`, outlineOffset: '-2px' },
  },
  checked: { color: color.primary },
})

interface Props {
  passages: Passage[]
  player: RefObject<HTMLAudioElement | null>
  onChange: (passages: Passage[]) => void
}

/** Plays a recording a line at a time, with the text of each to correct. */
export function Corrections({ passages, player, onChange }: Props) {
  const s = useStyles()
  const [playing, setPlaying] = useState<number | null>(null)
  const fields = useRef<(HTMLInputElement | null)[]>([])

  useEffect(() => {
    const audio = player.current
    if (!audio || playing === null) return
    const { from, to } = passages[playing]
    let frame = 0
    const watch = () => {
      if (audio.currentTime >= to) return audio.pause()
      frame = requestAnimationFrame(watch)
    }
    const ended = () => setPlaying(null)
    audio.currentTime = from
    void audio.play().catch(ended)
    frame = requestAnimationFrame(watch)
    audio.addEventListener('pause', ended)
    return () => {
      cancelAnimationFrame(frame)
      audio.removeEventListener('pause', ended)
      audio.pause()
    }
    // The times stay the same while the text is corrected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, player])

  const change = (i: number, patch: Partial<Passage>) =>
    onChange(passages.map((p, k) => (k === i ? { ...p, ...patch } : p)))

  if (!passages.length) return <Text>No text was decoded in this recording.</Text>
  return (
    <ul className={s.root}>
      {passages.map(({ from, text, checked }, i) => (
        <li key={i} className={s.row}>
          <IconButton
            icon={playing === i ? 'stop_fill' : 'play_arrow_fill'}
            label={`${playing === i ? 'Stop' : 'Play'} ${clock(from)}`}
            onClick={() => setPlaying(playing === i ? null : i)}
          />
          <Text className={s.time}>{clock(from)}</Text>
          <input
            ref={(field) => void (fields.current[i] = field)}
            className={s.text}
            aria-label={`Text at ${clock(from)}`}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={text}
            onChange={(e) => change(i, { text: e.target.value.toUpperCase(), checked: true })}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              e.preventDefault()
              if (!checked) change(i, { checked: true })
              if (i + 1 >= passages.length) return
              fields.current[i + 1]?.focus()
              setPlaying(i + 1)
            }}
          />
          <IconButton
            icon={checked ? 'check_circle_fill' : 'check_circle'}
            className={checked ? s.checked : undefined}
            label={`Correct ${clock(from)}`}
            aria-pressed={checked}
            onClick={() => change(i, { checked: !checked })}
          />
        </li>
      ))}
    </ul>
  )
}

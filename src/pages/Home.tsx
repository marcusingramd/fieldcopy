import { useEffect, type ReactNode } from 'react'
import { Button, Link, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { Play20Regular, Speaker224Regular, SpeakerMute24Regular } from '@fluentui/react-icons'
import { Activities, DECODER, FALLING, KEYER, KEYING, SPEED, WORDS, type Activity } from '../components/Activities'
import { Code } from '../components/Code'
import { Hero } from '../components/Hero'
import { Profile } from '../components/Profile'
import { LearnThumb, ReferenceThumb } from '../components/Thumbs'
import { play, stop } from '../lib/audio'
import { MODES, type Mode } from '../lib/levels'
import { MORSE } from '../lib/morse'
import { useData } from '../lib/store'

const LEARN: Activity = {
  href: '#learn',
  name: 'Learn',
  text: 'Learn a few new characters in each level, then test yourself. There are also levels for prosigns, Q-codes and abbreviations.',
  thumb: <LearnThumb />,
}

const REFERENCE: Activity = {
  href: '#reference',
  name: 'Reference',
  text: 'Look up any character, or translate between text and Morse.',
  thumb: <ReferenceThumb />,
}

// The default speeds, where the gap between letters works out at about 11 dits.
const FARNSWORTH = { wpm: 20, effectiveWpm: 10 }
const FARNSWORTH_GAP = 11
const FARNSWORTH_COLUMNS = 31

const NARROW = '@media (max-width: 599px)'

const useStyles = makeStyles({
  section: { marginBottom: '48px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' },
  heading: { margin: 0 },
  text: {
    margin: 0,
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase500,
    textAlign: 'justify',
    [NARROW]: { textAlign: 'left' },
  },
  pair: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' },
  panel: {
    minWidth: 0,
    display: 'grid',
    justifyItems: 'center',
    gap: '8px',
    padding: '16px 12px',
    borderRadius: tokens.borderRadiusLarge,
    backgroundColor: tokens.colorNeutralBackground2,
  },
  tap: { fontWeight: tokens.fontWeightRegular, cursor: 'pointer' },
  wave: { display: 'block', width: '100%', maxWidth: '240px', color: tokens.colorBrandForeground1 },
  muted: { color: tokens.colorNeutralForeground3 },
  timing: { display: 'grid', rowGap: '8px', alignItems: 'center', justifyItems: 'center' },
  mark: { width: '100%', height: '16px', borderRadius: '8px', backgroundColor: tokens.colorCompoundBrandBackground },
  gap: { width: 'calc(100% - 8px)', borderTop: `1px dashed ${tokens.colorNeutralStroke1}` },
  small: { height: '10px' },
  diagram: {
    padding: '20px 16px 16px',
    borderRadius: tokens.borderRadiusLarge,
    backgroundColor: tokens.colorNeutralBackground2,
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '16px',
    justifyItems: 'start',
    '& > [role="img"]': { width: '100%' },
  },
  order: { display: 'flex', justifyContent: 'space-between', width: '100%', maxWidth: '260px' },
  orderChar: { display: 'grid', justifyItems: 'center', alignContent: 'space-between', gap: '10px' },
  orderCode: { fontSize: '7px', height: '8px' },
  example: { fontSize: '16px', height: '24px', color: tokens.colorBrandForeground1 },
})

/** A tone burst inside a frame three dits wide. */
function Wave({ units }: { units: number }) {
  const s = useStyles()
  const unit = 40
  const points: string[] = []
  for (let x = 0; x <= units * unit; x++) {
    const edge = Math.min(1, x / 5, (units * unit - x) / 5)
    points.push(`${x},${(20 - 16 * edge * Math.sin((x / 8) * 2 * Math.PI)).toFixed(1)}`)
  }
  const width = 3 * unit
  return (
    <svg className={s.wave} viewBox={`0 0 ${width} 40`} fill="none" stroke="currentColor" aria-hidden="true">
      <path d={`M0 20H${width}`} opacity="0.3" />
      <polyline points={points.join(' ')} transform={`translate(${(width - units * unit) / 2} 0)`} strokeWidth="1.5" />
    </svg>
  )
}

/** A word drawn to scale, one grid column per dit. */
function Timing({
  word,
  lengths,
  trailing,
  between = 3,
  columns,
}: {
  word: string
  lengths?: boolean
  trailing?: boolean
  /** Gap between letters. */
  between?: number
  /** Total width, to draw two words to the same scale. */
  columns?: number
}) {
  const s = useStyles()
  const cells: ReactNode[] = []
  let column = 1
  const gap = (units: number) => {
    const at = `${column} / span ${units}`
    if (lengths) {
      cells.push(
        <Text key={`n${column}`} size={200} className={s.muted} style={{ gridRow: 1, gridColumn: at }}>
          {units}
        </Text>,
      )
    }
    if (lengths || units === 7) {
      cells.push(<span key={`g${column}`} className={s.gap} style={{ gridRow: 2, gridColumn: at }} />)
    }
    column += units
  }
  ;[...word].forEach((char, i) => {
    if (i > 0) gap(between)
    const first = column
    ;[...MORSE[char]].forEach((symbol, j) => {
      if (j > 0) gap(1)
      const units = symbol === '-' ? 3 : 1
      const at = `${column} / span ${units}`
      if (lengths) {
        cells.push(
          <Text key={`n${column}`} size={200} weight="semibold" style={{ gridRow: 1, gridColumn: at }}>
            {units}
          </Text>,
        )
      }
      cells.push(
        <span
          key={`m${column}`}
          className={mergeClasses(s.mark, !lengths && s.small)}
          style={{ gridRow: 2, gridColumn: at }}
        />,
      )
      column += units
    })
    cells.push(
      <Text key={`c${first}`} weight="semibold" style={{ gridRow: 3, gridColumn: `${first} / ${column}` }}>
        {char}
      </Text>,
    )
  })
  if (trailing) gap(7)
  return (
    <div
      className={s.timing}
      style={{ gridTemplateColumns: `repeat(${columns ?? column - 1}, minmax(0, 1fr))` }}
      role="img"
      aria-label={`${word} in Morse code, drawn to scale`}
    >
      {cells}
    </div>
  )
}

function Order({ mode }: { mode: Mode }) {
  const s = useStyles()
  const { name, levels } = MODES[mode]
  return (
    <div className={s.panel}>
      <Text weight="semibold">{name}</Text>
      <div className={s.order}>
        {[...levels.join('').slice(0, 5)].map((c) => (
          <span key={c} className={s.orderChar}>
            <Text size={500} weight="semibold">
              {c}
            </Text>
            <Code char={c} className={s.orderCode} />
          </span>
        ))}
      </div>
    </div>
  )
}

export function Home({ onStart }: { onStart: () => void }) {
  const s = useStyles()
  const { settings, progress } = useData()
  const practiced = progress.experience === 'alphabet'
  useEffect(() => stop, [])

  const hear = (text: string, timing = { wpm: settings.wpm, effectiveWpm: settings.wpm }) =>
    play(text, { ...settings, ...timing })
  const heading = (text: string) => (
    <Text as="h2" size={500} weight="semibold" className={s.heading}>
      {text}
    </Text>
  )
  const playButton = (text: string, timing?: typeof FARNSWORTH) =>
    !settings.silent && (
      <Button icon={<Play20Regular />} onClick={() => hear(text, timing)}>
        Play
      </Button>
    )
  const symbol = (name: string, text: string, char: string, units: number) => {
    const content = (
      <>
        <Wave units={units} />
        <Text weight="semibold">{name}</Text>
        <Text className={s.muted}>{text}</Text>
      </>
    )
    return settings.silent ? (
      <div className={s.panel}>{content}</div>
    ) : (
      <Button appearance="transparent" className={mergeClasses(s.panel, s.tap)} onClick={() => hear(char)}>
        {content}
      </Button>
    )
  }

  return (
    <>
      <Hero />

      <Profile onStart={onStart} />

      <section className={s.section}>
        {heading('Learn and practice')}
        <Activities
          items={practiced ? [SPEED, WORDS, FALLING, KEYING, LEARN] : [LEARN, FALLING, WORDS, SPEED, KEYING]}
        />
      </section>

      <section className={s.section}>
        {heading('Tools')}
        <Activities items={[KEYER, DECODER, REFERENCE]} />
      </section>

      <section className={s.section}>
        {heading('What is Morse code?')}
        <p className={s.text}>
          Morse code is a way of sending letters, numbers and punctuation as short and long signals. The short ones are
          called dits and the long ones are called dahs. It was developed for the telegraph in the 1840s, and amateur
          radio operators still use it today.
        </p>
        <div className={s.pair}>
          {symbol('Dit', 'Short', 'E', 1)}
          {symbol('Dah', 'Three times as long', 'T', 3)}
        </div>
      </section>

      <section className={s.section}>
        {heading('How it works')}
        <p className={s.text}>
          Everything is timed in dits. A dah is as long as 3 dits. You leave a gap of 1 dit between the signals in a
          letter, 3 between letters and 7 between words.
        </p>
        <div className={s.diagram}>
          <Timing word="TEA" lengths />
          {playButton('TEA')}
        </div>
        <p className={s.text}>
          Speed is given in words per minute (WPM), using PARIS as the standard word. It takes 50 dits to send,
          including the gap after it. At 20 WPM, you would send it 20 times in a minute.
        </p>
        <div className={s.diagram}>
          <Timing word="PARIS" trailing />
          {playButton('PARIS')}
        </div>
      </section>

      <section className={s.section}>
        {heading('How to learn it')}
        <p className={s.text}>
          Try to learn the sound of each character instead of counting dits and dahs. The app uses the Farnsworth method
          to help with this. Each character is played at full speed, but the gaps between characters are longer, so you
          have time to think.
        </p>
        <div className={s.diagram}>
          <Text weight="semibold">Normal spacing</Text>
          <Timing word="TEA" columns={FARNSWORTH_COLUMNS} />
          {playButton('TEA TEA', { wpm: 20, effectiveWpm: 20 })}
        </div>
        <div className={s.diagram}>
          <Text weight="semibold">Farnsworth spacing</Text>
          <Timing word="TEA" between={FARNSWORTH_GAP} columns={FARNSWORTH_COLUMNS} />
          {playButton('TEA TEA', FARNSWORTH)}
        </div>
        <p className={s.text}>
          As you improve, shorten the gaps until the spacing is normal. Word copy offers to do this after a good round,
          and Speed does it as you play. You can also set the character speed and overall speed in{' '}
          <Link inline href="#options">
            Settings
          </Link>
          .
        </p>
        <p className={s.text}>
          There are two ways to work through the characters in Learn. Simple to complex starts with the shortest ones.
          Koch is a well-known teaching order that starts with K and M. You can switch between them at any time and keep
          your progress.
        </p>
        <div className={s.pair}>
          <Order mode="simple" />
          <Order mode="koch" />
        </div>
        <p className={s.text}>
          If you can't use sound, turn on silent mode with the speaker button. The signals are shown on screen instead,
          but your answers won't count towards mastery.
        </p>
        <div className={s.pair}>
          <div className={s.panel}>
            <Speaker224Regular className={s.example} />
            <Text className={s.muted}>Sound</Text>
          </div>
          <div className={s.panel}>
            <Code char="R" className={s.example} />
            <Text className={s.muted}>
              <SpeakerMute24Regular style={{ width: 16, height: 16, verticalAlign: '-3px' }} /> Silent
            </Text>
          </div>
        </div>
      </section>
    </>
  )
}

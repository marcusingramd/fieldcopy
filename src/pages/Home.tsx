import { useEffect } from 'react'
import { Button, Link, Text, makeStyles, tokens } from '@fluentui/react-components'
import { Play20Regular } from '@fluentui/react-icons'
import { Activities, FALLING, type Activity } from '../components/Activities'
import { play, stop } from '../lib/audio'
import { MORSE } from '../lib/morse'
import { useData } from '../lib/store'

const ACTIVITIES: Activity[] = [
  {
    href: '#learn',
    name: 'Learn',
    text: 'Levels that introduce two to four characters, then test you with 20 prompts. Score 90% to unlock the next.',
  },
  FALLING,
  {
    href: '#reference',
    name: 'Reference',
    text: 'Every character with its signal, and a translator between text and Morse.',
  },
]

const EXAMPLE = 'TEA'

const useStyles = makeStyles({
  section: { marginBottom: '40px', display: 'grid', gap: '12px', justifyItems: 'start' },
  heading: { margin: 0 },
  text: { margin: 0, maxWidth: '600px', fontSize: tokens.fontSizeBase400, lineHeight: tokens.lineHeightBase500 },
  example: { display: 'flex', width: '100%', maxWidth: '440px', margin: '8px 0', padding: 0 },
  letter: { display: 'grid', gap: '8px', textAlign: 'center' },
  marks: { display: 'flex', height: '16px' },
  mark: { backgroundColor: tokens.colorBrandBackground, borderRadius: '8px' },
  terms: {
    display: 'grid',
    gridTemplateColumns: 'auto 1fr',
    gap: '8px 24px',
    margin: 0,
    fontSize: tokens.fontSizeBase400,
    '& dt': { fontWeight: tokens.fontWeightSemibold },
    '& dd': { margin: 0 },
  },
  full: { width: '100%' },
})

/** A word drawn to scale: every width is a number of dits. */
function Timing({ word }: { word: string }) {
  const s = useStyles()
  return (
    <div className={s.example} role="img" aria-label={`${word} in Morse code, drawn to scale`}>
      {[...word].map((char, i) => {
        const units = [...MORSE[char]].map((c) => (c === '-' ? 3 : 1))
        const total = units.reduce((a, b) => a + b, units.length - 1)
        return (
          <div key={i} style={{ display: 'contents' }}>
            {i > 0 && <span style={{ flex: '3 0 0' }} />}
            <div className={s.letter} style={{ flex: `${total} 0 0` }}>
              <div className={s.marks}>
                {units.map((u, j) => (
                  <span key={j} style={{ display: 'contents' }}>
                    {j > 0 && <span style={{ flex: '1 0 0' }} />}
                    <span className={s.mark} style={{ flex: `${u} 0 0` }} />
                  </span>
                ))}
              </div>
              <Text weight="semibold" align="center">
                {char}
              </Text>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function Home() {
  const s = useStyles()
  const { settings } = useData()
  useEffect(() => stop, [])

  const heading = (text: string) => (
    <Text as="h2" size={500} weight="semibold" className={s.heading}>
      {text}
    </Text>
  )

  return (
    <>
      <section className={s.section}>
        {heading('What is Morse code?')}
        <p className={s.text}>
          Morse code writes letters, numbers and punctuation as short and long signals. A short signal is a dit. A long
          one is a dah. It was made for the telegraph in the 1840s and is still used on amateur radio, where a simple
          tone can get through when speech cannot.
        </p>
      </section>

      <section className={s.section}>
        {heading('How it works')}
        <p className={s.text}>Rhythm carries the meaning. Every length is measured in dits.</p>
        <Timing word={EXAMPLE} />
        {!settings.silent && (
          <Button icon={<Play20Regular />} onClick={() => play(EXAMPLE, { ...settings, effectiveWpm: settings.wpm })}>
            Play
          </Button>
        )}
        <dl className={s.terms}>
          <dt>Dah</dt>
          <dd>3 dits long</dd>
          <dt>Within a letter</dt>
          <dd>1 dit of silence</dd>
          <dt>Between letters</dt>
          <dd>3 dits of silence</dd>
          <dt>Between words</dt>
          <dd>7 dits of silence</dd>
        </dl>
        <p className={s.text}>
          Speed is measured in words per minute (WPM), counting the word PARIS as one standard word.
        </p>
      </section>

      <section className={s.section}>
        {heading('How to learn it')}
        <p className={s.text}>
          Learn each character as a sound rather than counting dits and dahs. Characters play at 20 WPM from the start,
          so you hear each one as a single rhythm. You can change the speed in{' '}
          <Link inline href="#options">
            Settings
          </Link>
          .
        </p>
        <p className={s.text}>
          Learn offers two orders. Simple to complex starts with the shortest signals. Koch starts with K and M, then
          mixes long and short signals throughout. Progress on a character counts in both.
        </p>
        <p className={s.text}>
          Silent mode shows the signals on screen instead of playing them. Turn it on with the speaker button.
        </p>
      </section>

      <section className={s.section}>
        {heading('Activities')}
        <div className={s.full}>
          <Activities items={ACTIVITIES} />
        </div>
      </section>
    </>
  )
}

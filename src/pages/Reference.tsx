import { useEffect, useState } from 'react'
import { Button, Text, TextArea, color, makeStyles, shape } from '../ui'
import { Box, Boxes } from '../components/Box'
import { Code } from '../components/Code'
import { HowItWorks } from '../components/Guide'
import { CodeText, Signal } from '../components/CodeText'
import { CODE_GROUPS } from '../lib/codes'
import { play, stop } from '../lib/audio'
import { DIGITS, LETTERS, PUNCTUATION, decode, encode } from '../lib/morse'
import { useData } from '../lib/store'

const useStyles = makeStyles({
  section: { marginBottom: '40px' },
  heading: { display: 'block', margin: '0 0 16px' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: '8px' },
  tile: {
    minWidth: 0,
    paddingInline: '8px',
    height: '72px',
    borderRadius: shape.medium,
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  // The longest signals are 9.5em wide.
  code: { fontSize: '9px', color: color.onSurfaceVariant },
  codes: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))', gap: '8px' },
  item: {
    minWidth: 0,
    height: 'auto',
    minHeight: '64px',
    borderRadius: shape.medium,
    whiteSpace: 'normal',
    padding: '8px 16px',
    justifyContent: 'flex-start',
    gap: '16px',
    textAlign: 'left',
  },
  id: { width: '52px', flexShrink: 0 },
  detail: { minWidth: 0, display: 'grid', gap: '8px' },
  translator: { display: 'grid', gap: '12px' },
})

const GROUPS = [
  { name: 'Letters', chars: LETTERS },
  { name: 'Numbers', chars: DIGITS },
  { name: 'Punctuation', chars: PUNCTUATION },
]

export function Reference() {
  const s = useStyles()
  const { settings } = useData()
  const [text, setText] = useState('')
  const [morse, setMorse] = useState('')
  const [playing, setPlaying] = useState(false)

  useEffect(() => stop, [])
  if (settings.silent && playing) setPlaying(false)

  const toggle = () => {
    if (playing) stop()
    else play(text, settings, () => setPlaying(false))
    setPlaying(!playing)
  }

  return (
    <>
      <section className={s.section}>
        <Text as="h2" className={s.heading} type="title-large">
          Translator
        </Text>
        <div className={s.translator}>
          <TextArea
            label="Text"
            value={text}
            onChange={(value) => {
              setText(value)
              setMorse(encode(value))
            }}
          />
          <TextArea
            label="Morse"
            value={morse}
            spellCheck={false}
            onChange={(value) => {
              setMorse(value)
              setText(decode(value))
            }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {!settings.silent && (
              <Button
                icon={playing ? 'stop_fill' : 'play_arrow_fill'}
                disabled={!playing && !encode(text)}
                onClick={toggle}
              >
                {playing ? 'Stop' : 'Play'}
              </Button>
            )}
            <Button href="#decoder" icon="mic">
              Decode from sound
            </Button>
          </div>
        </div>
      </section>
      <div className={s.section}>
        <Boxes>
          <Box title="How Morse code works">
            <HowItWorks />
          </Box>
        </Boxes>
      </div>
      {GROUPS.map((g) => (
        <section key={g.name} className={s.section}>
          <Text as="h2" className={s.heading} type="title-large">
            {g.name}
          </Text>
          <div className={s.grid}>
            {g.chars.map((c) => (
              <Button
                key={c}
                variant="surface"
                className={s.tile}
                onClick={() => {
                  setPlaying(false)
                  play(c, settings)
                }}
              >
                <Text type="title-large">{c}</Text>
                <Code char={c} className={s.code} />
              </Button>
            ))}
          </div>
        </section>
      ))}
      {Object.values(CODE_GROUPS).map((g) => (
        <section key={g.name} className={s.section}>
          <Text as="h2" className={s.heading} type="title-large">
            {g.name}
          </Text>
          <div className={s.codes}>
            {g.items.map((c) => (
              <Button
                key={c.id}
                variant="surface"
                className={s.item}
                onClick={() => {
                  setPlaying(false)
                  play(c.id, settings)
                }}
              >
                <Text className={s.id} type="title-large">
                  <CodeText id={c.id} />
                </Text>
                <span className={s.detail}>
                  <Text>{c.meaning}</Text>
                  <Signal text={c.id} className={s.code} />
                </span>
              </Button>
            ))}
          </div>
        </section>
      ))}
    </>
  )
}

import { useRef, useState, type ReactNode } from 'react'
import { Button, Link, Text, makeStyles, tokens } from '@fluentui/react-components'
import { ChevronRight20Regular } from '@fluentui/react-icons'
import { LearnThumb, SpeedThumb } from '../components/Thumbs'
import { markBackedUp } from '../lib/device'
import { importData, updateProgress, type Experience } from '../lib/store'

const useStyles = makeStyles({
  root: {
    maxWidth: '640px',
    margin: '0 auto',
    padding: '32px 0',
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '12px',
  },
  heading: { margin: '0 0 12px', textAlign: 'center' },
  choice: { width: '100%', maxWidth: 'none', padding: '16px', gap: '16px', textAlign: 'left' },
  body: { flex: 1, minWidth: 0, display: 'grid', gap: '4px' },
  text: { color: tokens.colorNeutralForeground2 },
  note: { marginTop: '12px', textAlign: 'center', color: tokens.colorNeutralForeground3 },
  error: { textAlign: 'center', color: tokens.colorPaletteRedForeground1 },
})

/** Asked once, the first time Practice is opened. */
export function Welcome({ onDone }: { onDone: (experience: Experience) => void }) {
  const s = useStyles()
  const file = useRef<HTMLInputElement>(null)
  const [failed, setFailed] = useState(false)

  const choose = (experience: Experience) => {
    updateProgress((p) => ({ ...p, experience }))
    onDone(experience)
    window.scrollTo(0, 0)
  }

  const onFile = async (f: File | undefined) => {
    if (!f) return
    try {
      importData(await f.text())
      markBackedUp()
      // An empty backup has no answer in it.
      updateProgress((p) => ({ ...p, experience: p.experience ?? 'skipped' }))
    } catch {
      setFailed(true)
    }
  }

  const choice = (experience: Experience, thumb: ReactNode, name: string, text: string) => (
    <Button className={s.choice} onClick={() => choose(experience)}>
      {thumb}
      <span className={s.body}>
        <Text size={400} weight="semibold">
          {name}
        </Text>
        <Text className={s.text}>{text}</Text>
      </span>
      <ChevronRight20Regular style={{ flexShrink: 0 }} />
    </Button>
  )

  return (
    <div className={s.root}>
      <Text as="h1" size={600} weight="bold" className={s.heading}>
        How much Morse code do you know?
      </Text>
      {choice('new', <LearnThumb />, "I'm new to it", 'Start with two letters and learn a few more in each level.')}
      {choice(
        'alphabet',
        <SpeedThumb />,
        'I know the alphabet',
        'Practice with every letter and number, get faster and learn prosigns. All levels are open.',
      )}
      <Text className={s.note}>
        <Link inline as="button" onClick={() => choose('skipped')}>
          Skip
        </Link>
        . You can change this later in Settings. Used the app before?{' '}
        <Link inline as="button" onClick={() => file.current?.click()}>
          Import a backup
        </Link>
      </Text>
      {failed && (
        <Text className={s.error} role="alert">
          Not a valid backup file
        </Text>
      )}
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}

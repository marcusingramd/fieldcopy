import { useRef, useState, type ReactNode } from 'react'
import { Button, Icon, Link, Text, color, makeStyles, shape } from '../ui'
import { LearnThumb, SpeedThumb } from '../components/Thumbs'
import { updateProgress, type Experience } from '../lib/store'
import { openBackup, restore } from '../log/backup'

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
  choice: {
    width: '100%',
    height: 'auto',
    borderRadius: shape.large,
    whiteSpace: 'normal',
    fontWeight: 400,
    padding: '16px',
    gap: '16px',
    textAlign: 'left',
  },
  body: { flex: 1, minWidth: 0, display: 'grid', gap: '4px' },
  text: { color: color.onSurfaceVariant },
  note: { marginTop: '12px', textAlign: 'center', color: color.onSurfaceVariant },
  error: { textAlign: 'center', color: color.error },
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
      const opened = await openBackup(f)
      await restore(opened, opened.parts)
      // An empty backup has no answer in it.
      updateProgress((p) => ({ ...p, experience: p.experience ?? 'skipped' }))
    } catch {
      setFailed(true)
    }
  }

  const choice = (experience: Experience, thumb: ReactNode, name: string, text: string) => (
    <Button variant="surface" className={s.choice} onClick={() => choose(experience)}>
      {thumb}
      <span className={s.body}>
        <Text type="title-medium">{name}</Text>
        <Text className={s.text}>{text}</Text>
      </span>
      <Icon name="chevron_right" />
    </Button>
  )

  return (
    <div className={s.root}>
      <Text as="h1" className={s.heading} type="headline-small">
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
        <Link onClick={() => choose('skipped')}>Skip</Link>. You can change this later in Settings. Used the app before?{' '}
        <Link onClick={() => file.current?.click()}>Import a backup</Link>
      </Text>
      {failed && (
        <Text className={s.error} role="alert">
          Not a valid backup file
        </Text>
      )}
      <input
        ref={file}
        type="file"
        accept="application/json,application/zip,.json,.zip"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}

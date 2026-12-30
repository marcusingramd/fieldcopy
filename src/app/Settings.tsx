import { useRef, useState, type ReactNode } from 'react'
import { DeleteEverything } from '../components/DeleteEverything'
import { ThemeSettings } from '../components/ThemeSettings'
import { deleteSessions } from '../decoder/history'
import { backup, restore } from '../log/backup'
import { Button, COMPACT, Confirm, Link, Message, Switch, Text, color, makeStyles, shape } from '../ui'
import { fillScreen, setApp, useApp } from './device'
import { checkForUpdate } from './update'

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px', maxWidth: '600px', margin: '0 auto' },
  section: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '16px',
    padding: '24px',
    borderRadius: shape.extraLarge,
    backgroundColor: color.surfaceContainer,
    [COMPACT]: { padding: '20px 16px' },
  },
  buttons: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
})

const isAndroid = /Android/.test(navigator.userAgent)

type Result = { tone: 'success' | 'error'; text: string } | null

export function Settings() {
  const s = useStyles()
  const { history, fullScreen } = useApp()
  const file = useRef<HTMLInputElement>(null)
  const [asking, setAsking] = useState(false)
  const [restored, setRestored] = useState<Result>(null)
  const [checked, setChecked] = useState<Result>(null)
  const section = (title: string, children: ReactNode) => (
    <section className={s.section}>
      <Text as="h2" type="title-large">
        {title}
      </Text>
      {children}
    </section>
  )
  const onFile = async (f: File | undefined) => {
    if (!f) return
    try {
      await restore(await f.text())
      setRestored({ tone: 'success', text: 'Backup imported' })
    } catch {
      setRestored({ tone: 'error', text: 'Not a valid backup file' })
    }
  }
  const check = async () => {
    setChecked(null)
    try {
      if (await checkForUpdate()) setApp({ passed: '' })
      else setChecked({ tone: 'success', text: 'This is the newest version.' })
    } catch {
      setChecked({ tone: 'error', text: "Couldn't check. Try again when you're connected." })
    }
  }
  return (
    <div className={s.root}>
      {section(
        'History',
        <>
          <Switch label="Keep decoded text" checked={!!history} onChange={(history) => setApp({ history })} />
          <div>
            <Button onClick={() => setAsking(true)}>Delete history</Button>
          </div>
          <Confirm
            open={asking}
            title="Delete history?"
            action="Delete"
            onClose={() => setAsking(false)}
            onConfirm={() => void deleteSessions().catch(() => {})}
          >
            This deletes the text of everything you decoded. Your log and recordings are kept. You can't undo this.
          </Confirm>
        </>,
      )}
      <section className={s.section}>
        <ThemeSettings />
      </section>
      {!isAndroid &&
        section(
          'Window',
          <Switch
            label="Full screen"
            hint="Also when it opens. F11 switches it for now."
            checked={fullScreen}
            onChange={(fullScreen) => {
              setApp({ fullScreen })
              fillScreen(fullScreen)
            }}
          />,
        )}
      {section(
        'Backup',
        <>
          <Text>Holds your log and settings. You can also import one from fieldcopy.net.</Text>
          <div className={s.buttons}>
            <Button onClick={() => void backup()}>Export backup</Button>
            <Button onClick={() => file.current?.click()}>Import backup</Button>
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
          {restored && <Message tone={restored.tone}>{restored.text}</Message>}
        </>,
      )}
      {section(
        'Updates',
        <>
          <Text>Fieldcopy asks GitHub once a day whether there is a new version, and leaves installing it to you.</Text>
          <div>
            <Button onClick={() => void check()}>Check now</Button>
          </div>
          {checked && <Message tone={checked.tone}>{checked.text}</Message>}
        </>,
      )}
      {section(
        'Privacy',
        <>
          <Text>
            Sound is decoded on this device and never uploaded. Your log, recordings and settings stay here unless you
            save or share a file. There is no account and no tracking. When it checks for a new version, GitHub can see
            your IP address.
          </Text>
          <DeleteEverything />
        </>,
      )}
      {section(
        'Credits',
        <Text>
          The decoder is based on{' '}
          <Link href="https://github.com/e04/web-deep-cw-decoder" external>
            DeepCW
          </Link>
          . The code is on{' '}
          <Link href="https://github.com/marcusingramd/fieldcopy" external>
            GitHub
          </Link>
          , and there is a list of <Link href="#licenses">licenses</Link>.
        </Text>,
      )}
    </div>
  )
}

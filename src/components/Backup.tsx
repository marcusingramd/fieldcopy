import { useRef, useState } from 'react'
import { backup, countAll, openBackup, PARTS, restore, type Counts, type Opened, type Part } from '../log/backup'
import { Button, Checkbox, Confirm, Message, Text, makeStyles } from '../ui'

const useStyles = makeStyles({
  buttons: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
})

const NAMES: Record<Part, string> = {
  progress: 'Progress and scores',
  log: 'Logbook',
  settings: 'Settings and station',
  recordings: 'Recordings',
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

const about = (part: Part, { contacts, recordings, size }: Counts) =>
  part === 'log'
    ? count(contacts, 'contact')
    : part === 'recordings'
      ? `${count(recordings, 'recording')}, ${Math.ceil(size / 1e6)} MB`
      : undefined

/** Buttons that save the chosen parts of what is kept here in a file, and take them over from one. */
export function Backup() {
  const s = useStyles()
  const input = useRef<HTMLInputElement>(null)
  /** What the dialog is about. It stays while the dialog closes. */
  const [asked, setAsked] = useState<{ counts: Counts; parts: readonly Part[]; opened?: Opened }>()
  const [asking, setAsking] = useState(false)
  const [chosen, setChosen] = useState<readonly Part[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)

  const ask = (next: typeof asked & {}, chosen: readonly Part[]) => {
    setAsked(next)
    setChosen(chosen)
    setMessage(null)
    setAsking(true)
  }
  const exporting = async () => {
    const counts = await countAll()
    const parts = PARTS.filter(
      (p) => (p !== 'recordings' || counts.recordings > 0) && (p !== 'log' || counts.contacts > 0),
    )
    ask(
      { counts, parts },
      parts.filter((p) => p !== 'recordings'),
    )
  }
  const importing = async (file: File | undefined) => {
    if (!file) return
    try {
      const opened = await openBackup(file)
      ask({ counts: opened.counts, parts: opened.parts, opened }, opened.parts)
    } catch {
      setMessage({ tone: 'error', text: 'Not a valid backup file' })
    }
  }
  const confirmed = async () => {
    const opened = asked?.opened
    setBusy(true)
    try {
      if (opened) await restore(opened, chosen)
      if (opened || (await backup(chosen)))
        setMessage({ tone: 'success', text: opened ? 'Backup imported' : 'Backup exported' })
    } catch {
      setMessage({
        tone: 'error',
        text: opened
          ? 'Not everything could be imported. There may be too little space.'
          : "The backup couldn't be made",
      })
    }
    setBusy(false)
  }
  const replaced = chosen.filter((p) => p === 'progress' || p === 'settings')

  return (
    <>
      <div className={s.buttons}>
        <Button idle={busy} onClick={() => void exporting()}>
          Export backup
        </Button>
        <Button idle={busy} onClick={() => input.current?.click()}>
          Import backup
        </Button>
        <input
          ref={input}
          type="file"
          accept="application/json,application/zip,.json,.zip"
          hidden
          onChange={(e) => {
            void importing(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      {message && <Message tone={message.tone}>{message.text}</Message>}
      <Confirm
        open={asking}
        title={asked?.opened ? 'Import backup' : 'Export backup'}
        action={asked?.opened ? 'Import' : 'Export'}
        variant="filled"
        idle={!chosen.length}
        onClose={() => setAsking(false)}
        onConfirm={() => void confirmed()}
      >
        {asked?.parts.map((part) => (
          <Checkbox
            key={part}
            label={NAMES[part]}
            hint={about(part, asked.counts)}
            checked={chosen.includes(part)}
            onChange={(on) => setChosen(PARTS.filter((p) => (p === part ? on : chosen.includes(p))))}
          />
        ))}
        {asked?.opened && replaced.length > 0 && (
          <Text as="p" type="body-medium">
            {replaced.length === 2
              ? 'Your progress and settings here are replaced.'
              : `Your ${replaced[0]} here ${replaced[0] === 'progress' ? 'is' : 'are'} replaced.`}
          </Text>
        )}
      </Confirm>
    </>
  )
}

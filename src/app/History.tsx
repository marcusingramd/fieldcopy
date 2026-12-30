import { useEffect, useState } from 'react'
import { deleteSession, loadSessions, type Session } from '../decoder/history'
import { Button, IconButton, Text, TextField, color, makeStyles, mono, shape } from '../ui'

const SHOWN = 50

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px', maxWidth: '840px', margin: '0 auto' },
  heading: { margin: 0 },
  muted: { color: color.onSurfaceVariant },
  item: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '8px',
    padding: '12px 16px 16px',
    borderRadius: shape.large,
    backgroundColor: color.surfaceContainer,
  },
  row: { display: 'flex', alignItems: 'center', gap: '8px' },
  time: { marginRight: 'auto' },
  text: { fontFamily: mono, fontSize: '16px', lineHeight: '24px', overflowWrap: 'anywhere', userSelect: 'text' },
})

const FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
const clock = (time: number) => new Date(time).toISOString().slice(11, 16)

/** What was decoded before, with a search. */
export function History() {
  const s = useStyles()
  const [sessions, setSessions] = useState<Session[] | null>(null)
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(SHOWN)
  useEffect(() => void loadSessions().then(setSessions, () => setSessions([])), [])
  if (!sessions) return null
  const words = search.toUpperCase().split(/\s+/).filter(Boolean)
  const found = sessions.filter((x) => words.every((w) => x.text.includes(w)))
  return (
    <div className={s.root}>
      <Text as="h1" type="title-large" className={s.heading}>
        History
      </Text>
      {sessions.length > 0 && <TextField label="Search" value={search} onChange={setSearch} />}
      {!found.length && <Text className={s.muted}>{words.length ? 'Nothing found.' : 'Nothing decoded yet.'}</Text>}
      {found.slice(0, shown).map(({ id, to, text }) => (
        <section key={id} className={s.item}>
          <div className={s.row}>
            <Text type="title-small" className={s.time}>
              {FORMAT.format(id)}, {clock(id)}–{clock(to)} UTC
            </Text>
            <Button variant="text" onClick={() => void navigator.clipboard.writeText(text)}>
              Copy
            </Button>
            <IconButton
              icon="delete"
              label="Delete"
              onClick={() => {
                setSessions(sessions.filter((x) => x.id !== id))
                void deleteSession(id).catch(() => {})
              }}
            />
          </div>
          <div className={s.text}>{text}</div>
        </section>
      ))}
      {found.length > shown && (
        <div>
          <Button onClick={() => setShown(shown + SHOWN)}>Show more</Button>
        </div>
      )}
    </div>
  )
}

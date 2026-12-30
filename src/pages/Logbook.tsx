import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Button,
  ButtonGroup,
  COMPACT,
  Confirm,
  EXPANDED,
  Message,
  Progress,
  Text,
  TextField,
  color,
  makeStyles,
  mergeClasses,
  mono,
  shape,
} from '../ui'
import { ContactDialog, ContactForm } from '../components/ContactForm'
import { today } from '../lib/device'
import { platform } from '#platform'
import { getData, updateSettings, useData } from '../lib/store'
import { activationToAdif, fileName, toAdif } from '../log/adif'
import {
  PROGRAMMES,
  counted,
  dayOf,
  isCallsign,
  readReferences,
  showFrequency,
  type Activation,
  type Contact,
  type Programme,
} from '../log/contact'
import { deleteActivation, deleteContact, importAdif, newId, saveActivation, saveContact, useLog } from '../log/log'

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' },
  top: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' },
  heading: { margin: 0 },
  push: { marginLeft: 'auto', display: 'flex', flexWrap: 'wrap', gap: '8px' },
  columns: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '16px',
    alignItems: 'start',
    [EXPANDED]: { gridTemplateColumns: 'minmax(0, 5fr) minmax(0, 7fr)', gap: '16px 24px' },
  },
  column: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' },
  card: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '16px',
    padding: '16px',
    borderRadius: shape.large,
    backgroundColor: color.surfaceContainer,
  },
  active: { backgroundColor: color.secondaryContainer, color: color.onSecondaryContainer },
  head: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '4px 16px' },
  count: { display: 'flex', alignItems: 'baseline', gap: '8px', fontVariantNumeric: 'tabular-nums' },
  buttons: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
  muted: { color: color.onSurfaceVariant },
  capitals: { '& input': { textTransform: 'uppercase' } },
  mono: { fontFamily: mono, fontWeight: 600 },
  list: { margin: '0 -16px -16px', padding: 0, listStyleType: 'none', borderTop: `1px solid ${color.outlineVariant}` },
  row: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 2fr) minmax(0, 1.2fr) minmax(0, 1.2fr) minmax(0, 2.4fr)',
    gap: '0 12px',
    alignItems: 'center',
    width: '100%',
    minHeight: '48px',
    padding: '6px 16px',
    border: 0,
    backgroundColor: 'transparent',
    color: 'inherit',
    textAlign: 'left',
    cursor: 'pointer',
    '&:focus-visible': { outlineOffset: '-3px' },
    '& > span': { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    [COMPACT]: {
      gridTemplateColumns: 'minmax(0, 1fr) auto',
      '& > :nth-child(even)': { textAlign: 'right' },
      '& > :last-child:nth-child(odd)': { gridColumn: '1 / -1' },
    },
  },
  first: { [COMPACT]: { order: -1 } },
  day: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '12px 16px 4px',
    color: color.onSurfaceVariant,
  },
  more: { display: 'flex', justifyContent: 'center', padding: '8px 0 16px' },
})

const SHOWN = 100
const ADIF = 'text/plain'

const showDate = (time: number) =>
  new Date(time).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
const clock = (time: number) => new Date(time).toISOString().slice(11, 16)
const contactsIn = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'contact' : 'contacts'}`

/** The current day in UTC, which is when the count starts again. */
function useDay() {
  const [day, setDay] = useState(() => dayOf(Date.now()))
  useEffect(() => {
    const timer = setInterval(() => setDay(dayOf(Date.now())), 5000)
    return () => clearInterval(timer)
  }, [])
  return day
}

function OwnCall({ onDone }: { onDone?: () => void }) {
  const s = useStyles()
  const { log, shack } = useData().settings
  const [call, setCall] = useState(log.call || (isCallsign(shack.station.toUpperCase()) ? shack.station : ''))
  const [error, setError] = useState(false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const clean = call.trim().toUpperCase()
    if (!isCallsign(clean)) return setError(true)
    updateSettings({ log: { ...log, call: clean } })
    onDone?.()
  }
  return (
    <form className={s.card} onSubmit={submit}>
      <Text as="h2" type="title-medium" className={s.heading}>
        Your callsign
      </Text>
      <div className={s.capitals}>
        <TextField
          label="Callsign"
          value={call}
          error={error}
          hint={error ? 'Enter a callsign' : undefined}
          onChange={setCall}
        />
      </div>
      <div className={s.buttons}>
        <Button submit variant="filled">
          Save
        </Button>
        {onDone && (
          <Button variant="text" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}

/** Starts an activation, or corrects one. */
function ActivationForm({ activation, onDone }: { activation?: Activation; onDone: () => void }) {
  const s = useStyles()
  const { call } = getData().settings.log
  const [programme, setProgramme] = useState<Programme>(activation?.programme ?? 'pota')
  const [text, setText] = useState(activation?.references.join(', ') ?? '')
  const [station, setStation] = useState(activation?.station ?? call)
  const [checked, setChecked] = useState(false)
  const { place, example } = PROGRAMMES[programme]
  const references = readReferences(programme, text)
  const own = station.trim().toUpperCase()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setChecked(true)
    if (!references || !isCallsign(own)) return
    const next: Activation = {
      ...(activation ?? { id: newId(), from: Date.now(), to: null }),
      programme,
      references,
      station: own,
    }
    const { log } = getData().settings
    if (!log.call) updateSettings({ log: { ...log, call: own } })
    void saveActivation(next)
    onDone()
  }
  return (
    <form className={s.card} onSubmit={submit}>
      <Text as="h2" type="title-medium" className={s.heading}>
        {activation ? 'Edit activation' : 'Start an activation'}
      </Text>
      <ButtonGroup
        fill
        label="Programme"
        value={programme}
        onChange={setProgramme}
        options={[
          { value: 'pota', label: 'Park (POTA)' },
          { value: 'sota', label: 'Summit (SOTA)' },
        ]}
      />
      <div className={s.capitals}>
        <TextField
          label={`${place} reference`}
          value={text}
          error={checked && !references}
          hint={
            checked && !references
              ? `Enter a reference such as ${example}`
              : programme === 'pota'
                ? 'If parks overlap, put a comma between them.'
                : undefined
          }
          onChange={setText}
        />
      </div>
      <div className={s.capitals}>
        <TextField
          label="Callsign used"
          value={station}
          error={checked && !isCallsign(own)}
          hint={checked && !isCallsign(own) ? 'Enter a callsign' : undefined}
          onChange={setStation}
        />
      </div>
      <div className={s.buttons}>
        <Button submit variant="filled">
          {activation ? 'Save' : 'Start'}
        </Button>
        <Button variant="text" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

const saveLog = (activation: Activation, contacts: Contact[]) => (reference: string) =>
  void platform.saveFile(activationToAdif(activation, reference, contacts), fileName(activation, reference), ADIF)

/** A file for each park, as they are uploaded one by one. */
function ExportButtons({ activation, contacts }: { activation: Activation; contacts: Contact[] }) {
  const save = saveLog(activation, contacts)
  return activation.references.map((r) => (
    <Button key={r} icon="download" onClick={() => save(r)}>
      {activation.references.length > 1 ? `Export ${r}` : 'Export'}
    </Button>
  ))
}

function Active({
  activation,
  contacts,
  onFinish,
}: {
  activation: Activation
  contacts: Contact[]
  onFinish: () => void
}) {
  const s = useStyles()
  const day = useDay()
  const [editing, setEditing] = useState(false)
  if (editing) return <ActivationForm activation={activation} onDone={() => setEditing(false)} />
  const { name, needed } = PROGRAMMES[activation.programme]
  const count = counted(activation, contacts, day)
  const left = needed - count
  const total = contacts.filter((c) => c.activation === activation.id).length
  return (
    <section className={mergeClasses(s.card, s.active)}>
      <div className={s.head}>
        <Text as="h2" type="title-large" className={s.heading}>
          {name} {activation.references.join(', ')}
        </Text>
        <Text>
          {activation.station}, since {clock(activation.from)} UTC
        </Text>
      </div>
      <div className={s.count} role="status">
        <Text type="display-medium">{count}</Text>
        <Text type="title-medium">
          of {needed} needed.{' '}
          {left > 0 ? `${left} to go` : activation.programme === 'pota' ? 'Park activated' : 'Summit activated'}
        </Text>
      </div>
      <Progress label="Contacts that count" value={Math.min(1, count / needed)} />
      {total !== count && (
        <Text>
          {contactsIn(total)} in all. Only different stations count
          {activation.programme === 'pota' ? ', once for each band and mode' : ''}, and the count starts again at 00:00
          UTC.
        </Text>
      )}
      <div className={s.buttons}>
        <Button
          variant="filled"
          onClick={() => {
            void saveActivation({ ...activation, to: Date.now() })
            onFinish()
          }}
        >
          Finish
        </Button>
        <Button variant="surface" onClick={() => setEditing(true)}>
          Edit
        </Button>
      </div>
    </section>
  )
}

function Past({
  activations,
  contacts,
  open,
  setOpen,
}: {
  activations: Activation[]
  contacts: Contact[]
  open: string | null
  setOpen: (id: string | null) => void
}) {
  const s = useStyles()
  const [asking, setAsking] = useState<Activation | null>(null)
  const running = activations.some((a) => a.to === null)
  const past = activations.filter((a) => a.to !== null)
  if (!past.length) return null
  return (
    <section className={s.card}>
      <Text as="h2" type="title-medium" className={s.heading}>
        Past activations
      </Text>
      <ul className={s.list}>
        {past.map((a) => {
          const own = contacts.filter((c) => c.activation === a.id)
          return (
            <li key={a.id}>
              <button
                type="button"
                className={mergeClasses('state', s.row)}
                style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}
                aria-expanded={open === a.id}
                onClick={() => setOpen(open === a.id ? null : a.id)}
              >
                <Text type="body-large" className={s.mono}>
                  {a.references.join(', ')}
                </Text>
                <Text>{contactsIn(own.length)}</Text>
                <Text type="body-small" className={s.muted}>
                  {showDate(a.from)}
                </Text>
              </button>
              {open === a.id && (
                <div className={s.buttons} style={{ padding: '4px 16px 12px' }}>
                  <ExportButtons activation={a} contacts={contacts} />
                  {!running && <Button onClick={() => void saveActivation({ ...a, to: null })}>Continue</Button>}
                  <Button icon="delete" onClick={() => setAsking(a)}>
                    Delete
                  </Button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <Confirm
        open={!!asking}
        title="Delete activation?"
        action="Delete"
        onClose={() => setAsking(null)}
        onConfirm={() => asking && void deleteActivation(asking.id)}
      >
        Its contacts stay in the log, but are no longer linked to {asking?.references.join(', ')}.
      </Confirm>
    </section>
  )
}

function Contacts({
  contacts,
  activations,
  onChoose,
}: {
  contacts: Contact[]
  activations: Activation[]
  onChoose: (c: Contact) => void
}) {
  const s = useStyles()
  const [search, setSearch] = useState('')
  const [shown, setShown] = useState(SHOWN)
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const places = new Map(activations.map((a) => [a.id, a.references.join(' ')]))
  const found = words.length
    ? contacts.filter((c) => {
        const all = [
          c.call,
          c.name,
          c.place,
          c.reference,
          c.notes,
          c.mode,
          c.band,
          c.band.replace(' ', ''),
          dayOf(c.time),
          places.get(c.activation ?? ''),
        ]
          .join(' ')
          .toLowerCase()
        return words.every((w) => all.includes(w))
      })
    : contacts
  const visible = found.slice(0, shown)
  const days = [...new Set(visible.map((c) => dayOf(c.time)))]
  const inDay = new Map<string, number>()
  for (const c of found) inDay.set(dayOf(c.time), (inDay.get(dayOf(c.time)) ?? 0) + 1)
  return (
    <section className={s.card}>
      <div className={s.head}>
        <Text as="h2" type="title-medium" className={s.heading}>
          Contacts
        </Text>
        <Text type="body-small" className={s.muted} role="status">
          {words.length
            ? `${found.length.toLocaleString()} of ${contactsIn(contacts.length)}`
            : contactsIn(contacts.length)}
        </Text>
      </div>
      {contacts.length > 0 && <TextField label="Search" value={search} onChange={setSearch} />}
      {!contacts.length && <Text className={s.muted}>No contacts yet.</Text>}
      {visible.length > 0 && (
        <div className={s.list}>
          {days.map((day) => (
            <section key={day} aria-label={day}>
              <Text type="title-small" className={s.day}>
                <span>{showDate(Date.parse(day))}</span>
                <span>{inDay.get(day)}</span>
              </Text>
              {visible
                .filter((c) => dayOf(c.time) === day)
                .map((c) => (
                  <button key={c.id} type="button" className={mergeClasses('state', s.row)} onClick={() => onChoose(c)}>
                    <Text type="body-large" className={s.mono}>
                      {c.call}
                    </Text>
                    <Text>
                      {clock(c.time)}, {c.khz ? showFrequency(c.khz) : c.band || '–'}
                    </Text>
                    <Text>{c.mode}</Text>
                    <Text>{[c.sent || '–', c.received || '–'].join(' / ')}</Text>
                    <Text className={s.muted}>
                      {[c.name, c.place, c.reference, c.notes].filter(Boolean).join(', ')}
                    </Text>
                  </button>
                ))}
            </section>
          ))}
          {found.length > shown && (
            <div className={s.more}>
              <Button onClick={() => setShown(shown + SHOWN)}>Show more</Button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

export function Logbook() {
  const s = useStyles()
  const { ready, failed, contacts, activations } = useLog()
  const { log } = useData().settings
  const [changing, setChanging] = useState(false)
  const [starting, setStarting] = useState(false)
  /** The past activation whose actions are shown. */
  const [open, setOpen] = useState<string | null>(null)
  const [chosen, setChosen] = useState<Contact | null>(null)
  const [deleted, setDeleted] = useState<Contact | null>(null)
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  if (!ready) return null
  const activation = activations.find((a) => a.to === null)

  const onFile = async (f: File | undefined) => {
    if (!f) return
    setDeleted(null)
    try {
      const { added, known, skipped } = await importAdif(await f.text())
      setMessage({
        tone: 'success',
        text: [
          `${contactsIn(added)} added.`,
          known && `${known} already in the log.`,
          skipped && `${skipped} left out, with no callsign or time.`,
        ]
          .filter(Boolean)
          .join(' '),
      })
    } catch {
      setMessage({ tone: 'error', text: 'No contacts found. Choose an ADIF file (.adi).' })
    }
  }

  return (
    <div className={s.root}>
      <div className={s.top}>
        <Text as="h1" className={s.heading} type="title-large">
          Logbook
        </Text>
        <div className={s.push}>
          {log.call && !changing && (
            <Button
              variant="text"
              aria-label={`Your callsign: ${log.call}. Change`}
              icon="edit"
              onClick={() => setChanging(true)}
            >
              {log.call}
            </Button>
          )}
          <Button onClick={() => file.current?.click()}>Import</Button>
          <Button
            icon="download"
            disabled={!contacts.length}
            onClick={() => void platform.saveFile(toAdif(contacts, activations), `fieldcopy-${today()}.adi`, ADIF)}
          >
            Export
          </Button>
          {/* No file types, as phones don't know this one and would not let it be chosen. */}
          <input
            ref={file}
            type="file"
            hidden
            onChange={(e) => {
              void onFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </div>
      </div>
      {failed && (
        <Message tone="error">
          The log couldn't be saved in {platform.place}. Export it now so that nothing is lost.
        </Message>
      )}
      {message && <Message tone={message.tone}>{message.text}</Message>}
      {deleted && (
        <Message
          actions={
            <Button
              variant="text"
              onClick={() => {
                void saveContact(deleted)
                setDeleted(null)
              }}
            >
              Undo
            </Button>
          }
        >
          {deleted.call} was deleted.
        </Message>
      )}
      <div className={s.columns}>
        <div className={s.column}>
          {((!log.call && !starting) || changing) && (
            <OwnCall onDone={log.call ? () => setChanging(false) : undefined} />
          )}
          {activation ? (
            <Active
              key={activation.id}
              activation={activation}
              contacts={contacts}
              onFinish={() => setOpen(activation.id)}
            />
          ) : (
            starting && <ActivationForm onDone={() => setStarting(false)} />
          )}
          <section className={s.card}>
            <div className={s.head}>
              <Text as="h2" type="title-medium" className={s.heading}>
                New contact
              </Text>
            </div>
            <ContactForm key={activation?.id ?? ''} activation={activation} />
          </section>
          {!activation && !starting && (
            <section className={s.card}>
              <Text as="h2" type="title-medium" className={s.heading}>
                Parks and summits
              </Text>
              <Text>
                Log from a park (POTA) or summit (SOTA), with a count of the contacts you need and a file ready to
                upload.
              </Text>
              <div>
                <Button onClick={() => setStarting(true)}>Start an activation</Button>
              </div>
            </section>
          )}
          <Past activations={activations} contacts={contacts} open={open} setOpen={setOpen} />
        </div>
        <Contacts contacts={contacts} activations={activations} onChoose={setChosen} />
      </div>
      {chosen && (
        <ContactDialog
          key={chosen.id}
          draft={chosen}
          activation={activations.find((a) => a.id === chosen.activation)}
          onDelete={(id) => {
            void deleteContact(id)
            setDeleted(chosen)
          }}
          onClose={() => setChosen(null)}
        />
      )}
      <Text type="body-small" className={s.muted}>
        The log is only kept in {platform.place}, and is part of the backup in Settings. Times are in UTC.
      </Text>
    </div>
  )
}

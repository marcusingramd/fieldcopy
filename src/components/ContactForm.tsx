import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button, COMPACT, Icon, Select, Switch, Text, TextField, color, makeStyles, mergeClasses } from '../ui'
import {
  LOG_BANDS,
  MODES,
  PROGRAMMES,
  bandFor,
  baseCall,
  duplicateOf,
  isCallsign,
  readFrequency,
  showFrequency,
  type Activation,
  type Contact,
} from '../log/contact'
import { newId, saveContact, useLog } from '../log/log'
import { getData, updateSettings } from '../lib/store'
import { countryOf } from '../shack/places'

const useStyles = makeStyles({
  form: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' },
  fields: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gap: '12px',
    alignItems: 'start',
    [COMPACT]: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
  },
  half: { gridColumn: 'span 2' },
  whole: { gridColumn: '1 / -1' },
  call: { '& input': { textTransform: 'uppercase', fontWeight: 600 } },
  about: { display: 'flex', alignItems: 'center', gap: '8px', minHeight: '20px', color: color.onSurfaceVariant },
  warning: { color: color.error, '& > svg': { flexShrink: 0 } },
  actions: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' },
  push: { marginLeft: 'auto' },
  dialog: { width: 'min(640px, calc(100vw - 32px))', [COMPACT]: { padding: '20px 16px' } },
})

export type Draft = Partial<Contact>

/** The usual report for a mode. */
const usual = (mode: string) => (/^(CW|RTTY|PSK31)$/.test(mode) ? '599' : /^(SSB|FM|AM)$/.test(mode) ? '59' : '')

const showDay = (time: number) =>
  new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

interface Props {
  draft?: Draft
  activation?: Activation
  /** Shows every field from the start. */
  whole?: boolean
  onDone?: () => void
  onDelete?: (id: string) => void
}

export function ContactForm({ draft = {}, activation, whole, onDone, onDelete }: Props) {
  const s = useStyles()
  const { contacts } = useLog()
  const first = () => {
    const { log } = getData().settings
    // One that is known only by its band, as in a file from elsewhere, keeps it.
    const frequency = draft.khz ? showFrequency(draft.khz) : draft.id ? '' : log.frequency
    const mode = draft.mode ?? log.mode
    const time = draft.time ? new Date(draft.time).toISOString() : ''
    return {
      call: draft.call ?? '',
      sent: draft.sent ?? usual(mode),
      received: draft.received ?? usual(mode),
      frequency,
      band: draft.band ?? '',
      mode,
      name: draft.name ?? '',
      place: draft.place ?? '',
      reference: draft.reference ?? '',
      notes: draft.notes ?? '',
      date: time.slice(0, 10),
      time: time.slice(11, 16),
    }
  }
  const [v, setV] = useState(first)
  const [now, setNow] = useState(!draft.time)
  const [more, setMore] = useState(!!whole)
  const [checked, setChecked] = useState(false)
  const callInput = useRef<HTMLInputElement>(null)
  const change = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }))

  const call = v.call.trim().toUpperCase().replace(/\s/g, '')
  const khz = readFrequency(v.frequency)
  const badFrequency = !!v.frequency.trim() && khz === null
  const band = (khz && bandFor(khz)) || (khz ? '' : v.band)
  const time = now ? Date.now() : Date.parse(`${v.date}T${v.time}Z`)
  const badCall = !isCallsign(call)
  const badTime = !Number.isFinite(time)
  const reference = v.reference.trim().toUpperCase()
  const activationId = draft.id ? draft.activation : activation?.id

  const valid = !badCall && !badTime
  const twice = valid
    ? duplicateOf({ id: draft.id, call, band, mode: v.mode, time, reference, activation: activationId }, contacts)
    : undefined
  const earlier = valid ? contacts.filter((c) => c.id !== draft.id && baseCall(c.call) === baseCall(call)) : []
  const country = valid ? countryOf(call)?.country : null
  const name = earlier.find((c) => c.name)?.name

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setChecked(true)
    if (badCall) return callInput.current?.focus()
    if (badTime || badFrequency) return
    const { log } = getData().settings
    // An edited contact keeps its seconds unless the time changed.
    const kept = draft.time && new Date(draft.time).toISOString().slice(0, 16) === `${v.date}T${v.time}`
    void saveContact({
      id: draft.id ?? newId(),
      time: !now && kept ? draft.time! : time,
      call,
      khz,
      band,
      mode: v.mode,
      sent: v.sent.trim().toUpperCase(),
      received: v.received.trim().toUpperCase(),
      name: v.name.trim(),
      place: v.place.trim(),
      reference,
      notes: v.notes.trim(),
      station: draft.station ?? activation?.station ?? log.call,
      ...(activationId && { activation: activationId }),
    })
    if (!draft.id && !draft.call) updateSettings({ log: { ...log, frequency: v.frequency, mode: v.mode } })
    if (onDone) return onDone()
    // Ready for the next one, on the same frequency.
    const report = usual(v.mode)
    change({ call: '', sent: report, received: report, name: '', place: '', reference: '', notes: '' })
    setChecked(false)
    callInput.current?.focus()
  }

  const modes = MODES.includes(v.mode) || !v.mode ? MODES : [v.mode, ...MODES]
  const bands = [
    { value: '', label: 'Not set' },
    ...[...new Set([...LOG_BANDS, v.band])].filter(Boolean).map((b) => ({ value: b, label: b })),
  ]
  const theirs = (
    <div className={s.half}>
      <TextField
        label={`Their ${activation ? PROGRAMMES[activation.programme].place.toLowerCase() : 'park or summit'}`}
        value={v.reference}
        onChange={(reference) => change({ reference })}
      />
    </div>
  )
  return (
    <form className={s.form} onSubmit={submit} autoComplete="off">
      <div className={s.fields}>
        <div className={mergeClasses(s.half, s.call)}>
          <TextField
            ref={callInput}
            label="Callsign"
            value={v.call}
            error={checked && badCall}
            hint={checked && badCall ? 'Enter a callsign' : undefined}
            onChange={(call) => change({ call })}
          />
        </div>
        <TextField label="Sent" kind="number" value={v.sent} onChange={(sent) => change({ sent })} />
        <TextField label="Received" kind="number" value={v.received} onChange={(received) => change({ received })} />
        <TextField
          label={band ? `MHz, ${band}` : 'MHz'}
          kind="number"
          value={v.frequency}
          error={badFrequency}
          hint={badFrequency ? 'Such as 14.060' : undefined}
          onChange={(frequency) => change({ frequency })}
        />
        <Select
          label="Mode"
          value={v.mode}
          onChange={(mode) => {
            const [before, after] = [usual(v.mode), usual(mode)]
            change({
              mode,
              ...(v.sent === before && { sent: after }),
              ...(v.received === before && { received: after }),
            })
          }}
          options={modes.map((m) => ({ value: m, label: m }))}
        />
        {(activation || more) && theirs}
        {more && (
          <>
            {!khz && (
              <div className={s.half}>
                <Select label="Band" value={v.band} onChange={(band) => change({ band })} options={bands} />
              </div>
            )}
            <div className={s.half}>
              <TextField kind="words" label="Name" value={v.name} onChange={(name) => change({ name })} />
            </div>
            <div className={s.half}>
              <TextField kind="words" label="Place" value={v.place} onChange={(place) => change({ place })} />
            </div>
            <div className={s.whole}>
              <TextField kind="words" label="Notes" value={v.notes} onChange={(notes) => change({ notes })} />
            </div>
            {!draft.time && (
              <Switch
                className={s.whole}
                label="Use the current time"
                checked={now}
                onChange={(on) => {
                  const [date, clock] = new Date().toISOString().split('T')
                  setNow(on)
                  change({ date, time: clock.slice(0, 5) })
                }}
              />
            )}
            {!now && (
              <>
                <div className={s.half}>
                  <TextField
                    kind="date"
                    label="Date, UTC"
                    value={v.date}
                    error={badTime}
                    onChange={(date) => change({ date })}
                  />
                </div>
                <div className={s.half}>
                  <TextField
                    kind="time"
                    label="Time, UTC"
                    value={v.time}
                    error={badTime}
                    onChange={(time) => change({ time })}
                  />
                </div>
              </>
            )}
          </>
        )}
      </div>
      <Text type="body-medium" className={mergeClasses(s.about, !!twice && s.warning)} role="status">
        {twice ? (
          <>
            <Icon name="warning" size={20} />
            Already logged at {new Date(twice.time).toISOString().slice(11, 16)} UTC on this band and mode
          </>
        ) : (
          [
            country,
            earlier.length &&
              `${name ? `${name}, worked` : 'Worked'} ${earlier.length === 1 ? 'once' : `${earlier.length} times`}, last on ${showDay(earlier[0].time)}${earlier[0].band && `, ${earlier[0].band}`}`,
          ]
            .filter(Boolean)
            .join('. ')
        )}
      </Text>
      <div className={s.actions}>
        {draft.id && onDelete && (
          <Button
            icon="delete"
            onClick={() => {
              onDelete(draft.id!)
              onDone?.()
            }}
          >
            Delete
          </Button>
        )}
        {!whole && (
          <Button variant="text" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? 'Fewer details' : 'More details'}
          </Button>
        )}
        <span className={s.push} />
        {onDone && (
          <Button variant="text" onClick={onDone}>
            Cancel
          </Button>
        )}
        <Button submit variant="filled">
          {draft.id ? 'Save' : 'Log contact'}
        </Button>
      </div>
    </form>
  )
}

/** The form over the page, for a contact from elsewhere in the app or one that is in the log. */
export function ContactDialog({
  onClose,
  ...props
}: Pick<Props, 'activation' | 'onDelete'> & { draft: Draft; onClose: () => void }) {
  const s = useStyles()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog ref={ref} className={mergeClasses('dialog', s.dialog)} aria-labelledby={id} onClose={onClose}>
      <Text as="h2" type="headline-small" id={id}>
        {props.draft.id ? 'Edit contact' : 'Log contact'}
      </Text>
      <ContactForm whole {...props} onDone={() => ref.current?.close()} />
    </dialog>
  )
}

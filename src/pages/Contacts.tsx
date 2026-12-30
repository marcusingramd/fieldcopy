import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Button,
  ButtonGroup,
  COMPACT,
  Icon,
  IconButton,
  Switch,
  Text,
  TextField,
  color,
  makeStyles,
  mergeClasses,
  mono,
  shape,
} from '../ui'
import { Box, Boxes } from '../components/Box'
import { Code } from '../components/Code'
import { KeyPads } from '../components/KeyPads'
import { KeyedText, keyedToText, readKeyed, type KeyedItem } from '../components/KeyedText'
import { KeyingSettings } from '../components/KeyingSettings'
import { SilentToggle } from '../components/SilentToggle'
import { SpeedSettings } from '../components/SpeedSettings'
import { StartScreen } from '../components/StartScreen'
import {
  COUNT,
  FIELDS,
  begin,
  handsOver,
  isRight,
  respond,
  type Field,
  type Kind,
  type Over,
  type State,
} from '../contact/contact'
import { play, playTogether, stop, wake, type AudioSettings } from '../lib/audio'
import { keepStorage } from '../lib/device'
import { signals } from '../lib/morse'
import { worth } from '../lib/points'
import { getData, recordPoints, updateSettings, useData } from '../lib/store'
import { ditLength } from '../lib/timing'
import { useKey } from '../lib/useKey'
import { useKeydown } from '../lib/useKeydown'
import { isCallsign } from '../log/contact'

const NAMES: Record<Kind, string> = { contact: 'One contact', contest: 'Contest', pileup: 'Pile-up' }
const TEXT: Record<Kind, string> = {
  contact: 'A station calls CQ. Answer, exchange a report and your name, and say goodbye.',
  contest: 'Call CQ and work five stations. Each sends its callsign, then a report and a number.',
  pileup: 'Call CQ and four stations answer at once. Pick them out one at a time and note their state.',
}
const LABELS: Record<Field, string> = {
  call: 'Callsign',
  report: 'Report',
  name: 'Name',
  place: 'Place',
  number: 'Number',
  state: 'State',
}
/** Letters and digits. */
const CHARACTERS = 36
/** Seconds without keying after which it is the other station's turn. */
const TURN: Record<Kind, number> = { contact: 3, contest: 1.8, pileup: 1.8 }

const useStyles = makeStyles({
  root: {
    minHeight: '100dvh',
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    maxWidth: '1040px',
    margin: '0 auto',
    padding: '12px 16px calc(16px + env(safe-area-inset-bottom))',
  },
  bar: { display: 'flex', alignItems: 'center', gap: '12px', height: '40px', flexShrink: 0 },
  spacer: { flex: 1 },
  muted: { color: color.onSurfaceVariant },
  capitals: { '& input': { textTransform: 'uppercase' } },
  play: {
    flex: 1,
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)',
    gridTemplateRows: 'minmax(200px, 1fr) auto',
    gap: '16px',
    paddingTop: '16px',
    '@media (max-width: 839px)': {
      gridTemplateColumns: 'minmax(0, 1fr)',
      gridTemplateRows: 'minmax(180px, 1fr) auto auto',
      gap: '12px',
      paddingTop: '12px',
    },
    '@media (min-width: 840px)': { maxHeight: '720px' },
  },
  talk: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    minHeight: 0,
    minWidth: 0,
    // As tall as its row, however much is in it.
    contain: 'size',
    overflowY: 'auto',
    padding: '16px',
    borderRadius: shape.large,
    backgroundColor: color.surfaceContainerLow,
  },
  bubble: {
    maxWidth: '85%',
    padding: '8px 12px',
    borderRadius: '4px 20px 20px 20px',
    backgroundColor: color.surfaceContainerHighest,
    alignSelf: 'flex-start',
    fontFamily: mono,
    fontSize: '15px',
    lineHeight: '22px',
    overflowWrap: 'anywhere',
  },
  mine: {
    alignSelf: 'flex-end',
    borderRadius: '20px 4px 20px 20px',
    backgroundColor: color.primaryContainer,
    color: color.onPrimaryContainer,
  },
  hidden: { display: 'flex', alignItems: 'center', gap: '8px' },
  log: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '12px',
    alignContent: 'start',
    padding: '16px',
    borderRadius: shape.large,
    backgroundColor: color.surfaceContainer,
    [COMPACT]: { padding: '12px' },
  },
  heading: { margin: 0 },
  // Below the key on phones, so that the key stays where it is.
  below: { '@media (max-width: 839px)': { order: 1 } },
  row: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' },
  controls: { gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' },
  guide: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', minHeight: '40px' },
  pattern: { fontFamily: mono, fontWeight: 600 },
  push: { marginLeft: 'auto' },
  type: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px', alignItems: 'center' },
  signal: { height: '24px', fontSize: '20px', display: 'flex', justifyContent: 'center', alignItems: 'center' },
  over: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '16px',
    paddingTop: '24px',
    width: '100%',
    maxWidth: '640px',
    margin: '0 auto',
  },
  score: { display: 'grid', justifyItems: 'center', gap: '4px', textAlign: 'center' },
  big: { fontSize: '80px', lineHeight: '96px', fontWeight: 600 },
  results: { display: 'grid', gap: '12px' },
  result: { display: 'flex', flexWrap: 'wrap', gap: '8px 24px' },
  answer: { display: 'grid', '& > span:last-child': { display: 'flex', alignItems: 'center', gap: '6px' } },
  right: { color: color.success },
  wrong: { color: color.error },
  actions: { display: 'flex', justifyContent: 'center', gap: '8px' },
})

/** Something sent by the user (null) or by another station. */
interface Line extends Omit<Over, 'from'> {
  from: number | null
}

const inMorse = (text: string) =>
  text
    .split(/\s+/)
    .map((w) => signals(w).join(' '))
    .join(' / ')
    .replaceAll('.', '·')
    .replaceAll('-', '−')

/** What to send next, without giving away what the other station sent. */
function pattern({ kind, step, me, worked }: State): string {
  if (kind === 'contact')
    return {
      cq: '',
      call: `(their call) DE ${me} K`,
      report: 'R UR RST 599 NAME (your name) K',
      end: 'TU 73 <SK>',
      done: '',
    }[step]
  return {
    cq: kind === 'contest' ? `CQ TEST DE ${me} K` : `CQ CQ DE ${me} K`,
    call: kind === 'contest' ? `(their call) 5NN ${String(worked.length + 1).padStart(3, '0')}` : '(one call) 5NN',
    report: 'TU',
    end: '',
    done: '',
  }[step]
}

const TIPS: Record<Kind, string> = {
  contact: 'Send AGN? to hear it again, or QRS for slower.',
  contest: 'Send ? to hear it again.',
  pileup: 'If you only copied part of a call, send that part and ?',
}

function Playing({
  kind,
  me,
  typing,
  open,
  guide,
  onEnd,
}: {
  kind: Kind
  me: string
  typing: boolean
  open: boolean
  guide: boolean
  onEnd: (state: State, entries: Entry[]) => void
}) {
  const s = useStyles()
  const { settings } = useData()
  const { silent, keying } = settings
  const [initial] = useState(() => begin(kind, me))
  const [state, setState] = useState(initial.state)
  const [lines, setLines] = useState<Line[]>([])
  const [items, setItems] = useState<KeyedItem[]>([])
  const [draft, setDraft] = useState('')
  /** Whether other stations, or the user by typing, are sending. */
  const [sending, setSending] = useState<'them' | 'me' | null>(null)
  const [entries, setEntries] = useState<Entry[]>(() => Array.from({ length: COUNT[kind] }, () => ({})))
  const talk = useRef<HTMLDivElement>(null)
  const timer = useRef(0)

  const hear = (overs: Over[], state: State) => {
    if (!overs.length) return
    setLines((all) => [...all, ...overs])
    const now = getData().settings
    const slow = 0.85 ** state.slower
    const sound = ({ from }: Over): AudioSettings => {
      const o = state.others[from]
      return {
        ...now,
        wpm: now.wpm * o.pace * Math.max(slow, 0.75),
        effectiveWpm: now.effectiveWpm * o.pace * slow,
        pitch: Math.max(300, now.pitch + o.hz),
        // Loudness goes with the square of the volume.
        volume: now.volume * Math.sqrt(o.level),
      }
    }
    setSending('them')
    const parts = overs.map((o) => ({ text: o.text, settings: sound(o), after: 0.4 + state.others[o.from].late }))
    window.clearTimeout(timer.current)
    if (now.silent) {
      // Shown, so there is only a moment to wait.
      timer.current = window.setTimeout(() => setSending(null), 600)
    } else playTogether(parts, () => setSending(null))
  }

  useEffect(() => {
    // Once the page is up, as effects run twice while developing.
    const start = window.setTimeout(() => hear(initial.overs, initial.state), 300)
    return () => {
      window.clearTimeout(start)
      window.clearTimeout(timer.current)
      stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial])

  const finish = (text: string, written = false) => {
    setItems([])
    if (!text) return
    if (!written) setLines((all) => [...all, { from: null, text }])
    const next = respond(state, text)
    setState(next.state)
    hear(next.overs, next.state)
  }

  const done = state.step === 'done'
  const { signal, down, press, release } = useKey(!typing && !done, {
    onChar: (code) => setItems((all) => [...all, readKeyed(code)]),
    onWord: () => {
      const text = keyedToText(items)
      if (handsOver(text)) finish(text)
      else if (items.length) setItems([...items, { char: ' ' }])
    },
    onTiming: () => {},
  })
  const latest = useRef(finish)
  useEffect(() => {
    latest.current = finish
  })
  // Keying breaks in on a station that is sending.
  useEffect(() => {
    if (!signal.on) return
    stop()
    window.clearTimeout(timer.current)
    setSending(null)
  }, [signal.on])
  useEffect(() => {
    if (!items.length || signal.on || signal.code) return
    const wait = Math.max(TURN[kind], 14 * ditLength(keying))
    const turn = window.setTimeout(() => latest.current(keyedToText(items)), wait * 1000)
    return () => window.clearTimeout(turn)
  }, [items, signal.on, signal.code, kind, keying])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = draft.trim().toUpperCase().replace(/\s+/g, ' ')
    if (!text) return
    setDraft('')
    const speed = { ...settings, wpm: keying.wpm, effectiveWpm: keying.wpm }
    if (silent) return finish(text)
    setLines((all) => [...all, { from: null, text }])
    setSending('me')
    window.clearTimeout(timer.current)
    play(text.replace(/[^A-Z0-9.,?/=<> ]/g, ''), speed, () => {
      setSending(null)
      latest.current(text, true)
    })
  }

  useEffect(() => {
    talk.current?.scrollTo(0, talk.current.scrollHeight)
  }, [lines, items, sending])

  /** Shown from the start, or once the station has been worked. */
  const shown = (from: number) => open || done || state.worked.includes(from)
  /** Those worked and the next, latest first. */
  const rows = entries
    .slice(0, state.worked.length + 1)
    .map((entry, row) => ({ entry, row }))
    .reverse()
  const keyed = keyedToText(items)
  const hint = pattern(state)

  return (
    <div className={s.play}>
      <div ref={talk} className={s.talk} role="log" aria-label="Contact" tabIndex={0}>
        {lines.map((l, i) =>
          l.from === null ? (
            <div key={i} className={mergeClasses(s.bubble, s.mine)}>
              {l.text}
            </div>
          ) : (
            <div key={i} className={s.bubble}>
              {shown(l.from) ? (
                l.text
              ) : silent ? (
                inMorse(l.text)
              ) : (
                <span className={mergeClasses(s.hidden, s.muted)}>
                  <Icon name="volume_up" size={20} label="Heard" />
                  {sending === 'them' && i === lines.length - 1 ? 'Sending' : '• • •'}
                </span>
              )}
            </div>
          ),
        )}
        {(keyed || signal.code) && (
          <div className={mergeClasses(s.bubble, s.mine)}>{keyed ? <KeyedText items={items} /> : '\u00a0'}</div>
        )}
      </div>
      <section
        className={mergeClasses(s.log, s.below)}
        // Back to the key.
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLElement).blur()}
      >
        <Text as="h2" type="title-medium" className={s.heading}>
          Your log
        </Text>
        {rows.map(({ entry, row }) => (
          <div key={row} className={mergeClasses(s.row, s.capitals)}>
            {FIELDS[kind].map((f) => (
              <TextField
                key={f}
                label={entries.length > 1 ? `${row + 1}. ${LABELS[f]}` : LABELS[f]}
                kind={f === 'report' || f === 'number' ? 'number' : 'code'}
                value={entry[f] ?? ''}
                onChange={(value) => setEntries(entries.with(row, { ...entry, [f]: value }))}
              />
            ))}
          </div>
        ))}
      </section>
      <div className={s.controls}>
        <div className={s.guide} role="status">
          {done ? (
            <Text type="title-medium">{kind === 'contact' ? 'Contact finished' : 'All stations worked'}</Text>
          ) : (
            guide && (
              <Text>
                Send <span className={s.pattern}>{hint}</span>
                <br />
                <span className={s.muted}>{TIPS[kind]}</span>
              </Text>
            )
          )}
          <span className={s.push} />
          {!done && (
            <Button icon="replay" idle={!state.last.length || sending !== null} onClick={() => hear(state.last, state)}>
              Hear again
            </Button>
          )}
          <Button variant={done ? 'filled' : 'tonal'} onClick={() => onEnd(state, entries)}>
            Check log
          </Button>
        </div>
        {!done &&
          (typing ? (
            <form className={mergeClasses(s.type, s.capitals)} onSubmit={submit}>
              <TextField label="Type what to send" value={draft} onChange={setDraft} />
              <Button submit variant="filled" medium idle={sending === 'me'}>
                Send
              </Button>
            </form>
          ) : (
            <>
              <div className={s.signal}>{signal.code && <Code code={signal.code} />}</div>
              <KeyPads down={down} onPress={press} onRelease={release} />
            </>
          ))}
      </div>
    </div>
  )
}

type Entry = Partial<Record<Field, string>>

export function Contacts({ onExit }: { onExit: () => void }) {
  const s = useStyles()
  const { settings, progress } = useData()
  const [phase, setPhase] = useState<'ready' | 'playing' | 'over'>('ready')
  const [kind, setKind] = useState<Kind>('contact')
  const [typing, setTyping] = useState(false)
  const [open, setOpen] = useState(false)
  const [guide, setGuide] = useState(true)
  const [call, setCall] = useState(settings.log.call)
  const [error, setError] = useState(false)
  const [round, setRound] = useState(0)
  const [result, setResult] = useState<{ state: State; entries: Entry[]; points: number } | null>(null)
  const own = call.trim().toUpperCase()

  useKeydown((e) => {
    if (e.key === 'Escape') onExit()
  })
  const start = () => {
    if (!isCallsign(own)) return setError(true)
    if (own !== settings.log.call) updateSettings({ log: { ...settings.log, call: own } })
    wake()
    setError(false)
    setRound(round + 1)
    setPhase('playing')
  }
  const end = (state: State, entries: Entry[]) => {
    stop()
    const { silent, effectiveWpm, wpm, keying } = getData().settings
    const copied = state.worked.reduce(
      (sum, i, row) =>
        sum +
        FIELDS[kind].reduce(
          (n, f) => n + (isRight(state.others[i], f, entries[row][f] ?? '') ? state.others[i][f].length : 0),
          0,
        ),
      0,
    )
    const points =
      silent || open
        ? 0
        : Math.round(
            copied * worth(CHARACTERS, Math.min(wpm, effectiveWpm)) +
              (typing ? 0 : state.sent * worth(CHARACTERS, keying.wpm)),
          )
    keepStorage()
    if (points) recordPoints(kind, points)
    setResult({ state, entries, points })
    setPhase('over')
  }

  const options = useMemo(() => (Object.keys(NAMES) as Kind[]).map((value) => ({ value, label: NAMES[value] })), [])
  const bar = (
    <div className={s.bar}>
      <IconButton data-toolbar icon="close" label="Exit" onClick={onExit} />
      <span className={s.spacer} />
      <SilentToggle />
    </div>
  )

  if (phase === 'playing')
    return (
      <div className={s.root}>
        {bar}
        <Playing key={round} kind={kind} me={own} typing={typing} open={open} guide={guide} onEnd={end} />
      </div>
    )

  if (phase === 'over' && result) {
    const { state, entries, points } = result
    return (
      <div className={s.root}>
        {bar}
        <div className={s.over}>
          <div className={s.score}>
            <Text className={s.big}>{points}</Text>
            <Text type="title-large">Points</Text>
            <Text className={s.muted}>
              {points || (!open && !settings.silent)
                ? `Best ${progress.points[kind]}`
                : open
                  ? 'No points when the text is shown'
                  : 'No points in silent mode'}
            </Text>
          </div>
          <div className={s.results}>
            {state.worked.map((i, row) => (
              <section key={i} className={s.log}>
                <div className={s.result}>
                  {FIELDS[kind].map((f) => {
                    const typed = (entries[row][f] ?? '').trim().toUpperCase()
                    const ok = isRight(state.others[i], f, typed)
                    return (
                      <div key={f} className={s.answer}>
                        <Text type="body-small" className={s.muted}>
                          {LABELS[f]}
                        </Text>
                        <Text type="title-medium">
                          <Icon
                            name={ok ? 'check' : 'close'}
                            size={20}
                            className={ok ? s.right : s.wrong}
                            label={ok ? 'Right' : 'Wrong'}
                          />
                          {state.others[i][f]}
                          {!ok && typed && (
                            <Text className={s.wrong}>
                              <s>{typed}</s>
                            </Text>
                          )}
                        </Text>
                      </div>
                    )
                  })}
                </div>
              </section>
            ))}
            {!state.worked.length && <Text className={mergeClasses(s.score, s.muted)}>No contacts finished</Text>}
          </div>
          <div className={s.actions}>
            <Button medium onClick={() => setPhase('ready')}>
              Change
            </Button>
            <Button variant="filled" medium onClick={start}>
              Go again
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const best = progress.points
  return (
    <div className={s.root}>
      {bar}
      <StartScreen
        title="Contacts"
        options={<ButtonGroup label="Kind" value={kind} onChange={setKind} options={options} />}
        text={TEXT[kind]}
        stats={(Object.keys(NAMES) as Kind[]).map((k) => ({
          label: `Best ${NAMES[k].toLowerCase()}`,
          value: best[k] || '–',
        }))}
        settings={
          <>
            <div className={s.capitals}>
              <TextField
                label="Your callsign"
                value={call}
                error={error}
                hint={error ? 'Enter a callsign. If you have none, make one up, such as W1ABC.' : undefined}
                onChange={setCall}
              />
            </div>
            <ButtonGroup
              fill
              label="Send with"
              value={typing ? 'keyboard' : 'key'}
              onChange={(value) => setTyping(value === 'keyboard')}
              options={[
                { value: 'key', label: 'Key' },
                { value: 'keyboard', label: 'Keyboard' },
              ]}
            />
            <Switch label="Show what to send" checked={guide} onChange={setGuide} />
            <Switch label="Show what they send" hint="Without points." checked={open} onChange={setOpen} />
            <Boxes>
              <Box title="Speed">
                <SpeedSettings />
              </Box>
              <Box title="Your key">
                <KeyingSettings />
              </Box>
            </Boxes>
          </>
        }
        onStart={start}
      />
    </div>
  )
}

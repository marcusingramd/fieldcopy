import { memo, useEffect, useRef } from 'react'
import { Avatar, IconButton, Switch, Text, color, makeStyles, mergeClasses, mono, shape } from '../ui'
import { useData } from '../lib/store'
import { Marked } from './Marked'
import { plain } from '../decoder/plain'
import type { Conversation as Talk, Message, Station } from '../decoder/conversation'

/** The conversation has a column of its own. */
const WIDE = '@media (min-width: 1024px)'
const NARROW = '@media (max-width: 599px)'

const useStyles = makeStyles({
  stations: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
    gap: '8px',
    // A contest can have dozens.
    maxHeight: '236px',
    overflowY: 'auto',
    flexShrink: 0,
    [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' },
  },
  station: {
    display: 'flex',
    gap: '10px',
    minWidth: 0,
    padding: '10px 12px',
    borderRadius: shape.large,
    backgroundColor: color.surfaceContainer,
    '& > div': { display: 'grid', minWidth: 0, alignContent: 'start' },
  },
  add: { margin: '-4px -6px -4px auto', flexShrink: 0 },
  muted: { color: color.onSurfaceVariant, overflowWrap: 'anywhere' },
  window: {
    height: 'clamp(320px, 55vh, 640px)',
    [WIDE]: { flex: 1, height: 'auto', minHeight: 0 },
    display: 'flex',
    flexDirection: 'column',
    borderRadius: shape.large,
    backgroundColor: color.surfaceContainerLow,
    overflow: 'hidden',
  },
  bar: {
    display: 'flex',
    justifyContent: 'flex-end',
    flexShrink: 0,
    padding: '8px 16px',
    backgroundColor: color.surfaceContainer,
  },
  log: {
    flex: 1,
    minHeight: 0,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
    padding: '16px',
    [NARROW]: { padding: '12px' },
  },
  row: { display: 'flex', gap: '10px' },
  body: { display: 'grid', gap: '4px', minWidth: 0, justifyItems: 'start' },
  head: { display: 'flex', flexWrap: 'wrap', gap: '0 8px', alignItems: 'baseline', fontVariantNumeric: 'tabular-nums' },
  bubble: {
    padding: '8px 12px',
    borderRadius: '4px 20px 20px 20px',
    backgroundColor: color.surfaceContainerHighest,
    overflowWrap: 'anywhere',
    fontSize: '14px',
    lineHeight: '20px',
  },
  call: { fontFamily: mono, fontWeight: 500 },
})

const time = (utc: number) => new Date(utc).toISOString().slice(11, 19)
export const stationName = ({ call, id }: Station) => call ?? `Station ${id + 1}`

/** The conversation as text, for copying. */
export function conversationText({ stations, messages }: Talk): string {
  return messages
    .map((m) => {
      const details = [m.wpm && `${m.wpm} WPM`, m.hz && `${Math.round(m.hz)} Hz`].filter(Boolean).join(', ')
      const sent = m.words.map((w) => w.text).join(' ')
      const stamp = `${new Date(m.from).toISOString().slice(0, 19).replace('T', ' ')} UTC`
      return `${stamp}  ${stationName(stations[m.station])}${details && ` (${details})`}: ${sent}`
    })
    .join('\n')
}

interface BubbleProps {
  message: Message
  station: Station
  full: boolean
}

/** The decoder sends every message anew, but few of them change. */
const same = (a: BubbleProps, b: BubbleProps) => a.full === b.full && JSON.stringify(a) === JSON.stringify(b)

const Bubble = memo(function Bubble({ message, station, full }: BubbleProps) {
  const s = useStyles()
  const pieces = full ? plain(message.words) : message.words
  return (
    <div className={s.row}>
      <Avatar size={32} text={initials(station)} person={station.id} />
      <div className={s.body}>
        <div className={s.head}>
          <Text className={mergeClasses(station.call !== null && s.call)} type="title-small">
            {stationName(station)}
          </Text>
          {station.name && <Text type="body-small">{title(station.name)}</Text>}
          <Text className={s.muted} type="body-small">
            <time dateTime={new Date(message.from).toISOString()}>{time(message.from)} UTC</time>
            {message.wpm && `, ${message.wpm}\u00a0WPM`}
            {message.hz && `, ${Math.round(message.hz)}\u00a0Hz`}
          </Text>
        </div>
        <div className={mergeClasses(s.bubble, !full && s.call)}>
          {pieces.map((w, i) => (
            <span key={i}>
              {i > 0 && !/^[.,?]$/.test(w.text) && ' '}
              {w.label === 'other' ? (
                <Marked copy={w} />
              ) : (
                <strong className={mergeClasses((w.label === 'from' || w.label === 'to') && s.call)}>
                  <Marked copy={w} />
                </strong>
              )}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}, same)

export const title = (text: string) => text.replace(/[A-Z]+/g, (w) => w[0] + w.slice(1).toLowerCase())
const initials = ({ call, id }: Station) => call?.split('/')[0].slice(-2) ?? String(id + 1)

interface Props {
  conversation: Talk
  /** Whether to write abbreviations out. */
  full: boolean
  onFull: (full: boolean) => void
  onLog: (station: Station) => void
}

/** Who said what, as a chat. */
export const Conversation = memo(function Conversation({
  conversation: { stations, messages },
  full,
  onFull,
  onLog,
}: Props) {
  const s = useStyles()
  const own = useData().settings.log.call
  const log = useRef<HTMLDivElement>(null)
  /** Follows new messages, unless the user has scrolled back to read. */
  const following = useRef(true)
  useEffect(() => {
    if (following.current) log.current?.scrollTo(0, log.current.scrollHeight)
  }, [messages, full])
  const heard = stations.filter((x) => messages.some((m) => m.station === x.id))
  return (
    <>
      {heard.length > 0 && (
        <div className={s.stations}>
          {heard.map((x) => (
            <div key={x.id} className={s.station}>
              <Avatar size={40} text={initials(x)} person={x.id} />
              <div>
                <Text className={mergeClasses(x.call !== null && s.call)} type="title-small">
                  {stationName(x)}
                </Text>
                {(x.name || x.place) && (
                  <Text type="body-small">
                    {[x.name, x.place]
                      .filter((v) => v !== null)
                      .map(title)
                      .join(', ')}
                  </Text>
                )}
                <Text className={s.muted} type="body-small">
                  {[
                    x.report && `Report\u00a0${x.report}`,
                    x.wpm && `${x.wpm}\u00a0WPM`,
                    x.hz && `${Math.round(x.hz)}\u00a0Hz`,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </Text>
              </div>
              {x.call !== null && x.call !== own && (
                <IconButton className={s.add} icon="add" label={`Log ${x.call}`} onClick={() => onLog(x)} />
              )}
            </div>
          ))}
        </div>
      )}
      <div className={s.window}>
        <div className={s.bar}>
          <Switch label="Write out abbreviations" checked={full} onChange={onFull} />
        </div>
        <div
          ref={log}
          className={s.log}
          role="log"
          aria-label="Conversation"
          tabIndex={0}
          onScroll={({ currentTarget: e }) => {
            following.current = e.scrollHeight - e.scrollTop - e.clientHeight < 40
          }}
        >
          {messages.map((m) => (
            <Bubble key={m.id} message={m} station={stations[m.station]} full={full} />
          ))}
        </div>
      </div>
    </>
  )
})

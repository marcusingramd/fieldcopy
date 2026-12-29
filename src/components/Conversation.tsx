import { memo, useEffect, useRef } from 'react'
import { Avatar, Switch, Text, makeStyles, mergeClasses, tokens, type AvatarProps } from '@fluentui/react-components'
import { plain } from '../decoder/plain'
import type { Conversation as Talk, Message, Station } from '../decoder/conversation'

const COLORS: AvatarProps['color'][] = ['forest', 'pumpkin', 'steel', 'grape', 'cranberry', 'teal', 'brown', 'plum']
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
    borderRadius: tokens.borderRadiusLarge,
    backgroundColor: tokens.colorNeutralBackground2,
    '& > div': { display: 'grid', minWidth: 0, alignContent: 'start' },
  },
  muted: { color: tokens.colorNeutralForeground3, overflowWrap: 'anywhere' },
  window: {
    height: 'clamp(320px, 55vh, 640px)',
    [WIDE]: { flex: 1, height: 'auto', minHeight: 0 },
    display: 'flex',
    flexDirection: 'column',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    overflow: 'hidden',
  },
  bar: {
    display: 'flex',
    justifyContent: 'flex-end',
    flexShrink: 0,
    paddingRight: '4px',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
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
    borderRadius: tokens.borderRadiusXLarge,
    backgroundColor: tokens.colorNeutralBackground3,
    overflowWrap: 'anywhere',
    fontSize: tokens.fontSizeBase300,
    lineHeight: tokens.lineHeightBase300,
  },
  call: { fontFamily: tokens.fontFamilyMonospace, fontWeight: tokens.fontWeightMedium },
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
      <Avatar
        size={28}
        name={stationName(station)}
        initials={initials(station)}
        color={COLORS[station.id % COLORS.length]}
      />
      <div className={s.body}>
        <div className={s.head}>
          <Text weight="semibold" className={mergeClasses(station.call !== null && s.call)}>
            {stationName(station)}
          </Text>
          {station.name && <Text size={200}>{title(station.name)}</Text>}
          <Text size={200} className={s.muted}>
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
                w.text
              ) : (
                <strong className={mergeClasses((w.label === 'from' || w.label === 'to') && s.call)}>{w.text}</strong>
              )}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}, same)

const title = (text: string) => text.replace(/[A-Z]+/g, (w) => w[0] + w.slice(1).toLowerCase())
const initials = ({ call, id }: Station) => call?.split('/')[0].slice(-2) ?? String(id + 1)

interface Props {
  conversation: Talk
  /** Whether to write abbreviations out. */
  full: boolean
  onFull: (full: boolean) => void
}

/** Who said what, as a chat. */
export const Conversation = memo(function Conversation({ conversation: { stations, messages }, full, onFull }: Props) {
  const s = useStyles()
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
              <Avatar size={32} name={stationName(x)} initials={initials(x)} color={COLORS[x.id % COLORS.length]} />
              <div>
                <Text weight="semibold" className={mergeClasses(x.call !== null && s.call)}>
                  {stationName(x)}
                </Text>
                {(x.name || x.place) && (
                  <Text size={200}>
                    {[x.name, x.place]
                      .filter((v) => v !== null)
                      .map(title)
                      .join(', ')}
                  </Text>
                )}
                <Text size={200} className={s.muted}>
                  {[
                    x.report && `Report\u00a0${x.report}`,
                    x.wpm && `${x.wpm}\u00a0WPM`,
                    x.hz && `${Math.round(x.hz)}\u00a0Hz`,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </Text>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className={s.window}>
        <div className={s.bar}>
          <Switch
            label="Write out abbreviations"
            labelPosition="before"
            checked={full}
            onChange={(_, d) => onFull(d.checked)}
          />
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

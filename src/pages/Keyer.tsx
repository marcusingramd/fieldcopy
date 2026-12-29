import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Tab, TabList, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { ArrowRepeatAll20Regular, Pause20Regular, Play20Regular } from '@fluentui/react-icons'
import { Box, Boxes } from '../components/Box'
import { Code } from '../components/Code'
import { CodeText } from '../components/CodeText'
import { KeyPads } from '../components/KeyPads'
import { KeyedNote, KeyedText, keyedToText, readKeyed, type KeyedItem } from '../components/KeyedText'
import { KeyingSettings, KeyingSpeed } from '../components/KeyingSettings'
import { TimingPanel } from '../components/TimingPanel'
import { wake } from '../lib/audio'
import { CODE_GROUPS } from '../lib/codes'
import { Sender, prosignsFrom, tokenAt, type Range } from '../lib/sender'
import { useData } from '../lib/store'
import { KINDS, addTiming, ditLength, emptyTiming } from '../lib/timing'
import { useKey } from '../lib/useKey'

const MAX_KEYED = 1000
const MAX_TYPED = 5000
const PROSIGNS = CODE_GROUPS.prosigns.items.filter((c) => c.id.startsWith('<'))

const writing = {
  padding: '16px',
  fontFamily: tokens.fontFamilyMonospace,
  fontSize: tokens.fontSizeBase600,
  lineHeight: tokens.lineHeightBase600,
  fontWeight: tokens.fontWeightMedium,
  letterSpacing: 'normal',
  overflowWrap: 'anywhere',
  whiteSpace: 'pre-wrap',
} as const

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: '16px' },
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' },
  push: { marginLeft: 'auto', display: 'flex', gap: '8px' },
  output: {
    height: '160px',
    flexShrink: 0,
    overflowY: 'auto',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  keyed: writing,
  // The typed text sits invisibly on top of a colored copy, which also sets the height.
  typed: { display: 'grid', minHeight: '100%', '& > *': { gridArea: '1 / 1', minWidth: 0 } },
  focus: { ':focus-within': { outline: `2px solid ${tokens.colorBrandStroke1}`, outlineOffset: '-1px' } },
  copy: { ...writing, textTransform: 'uppercase' },
  input: {
    ...writing,
    textTransform: 'uppercase',
    display: 'block',
    width: '100%',
    height: '100%',
    margin: 0,
    boxSizing: 'border-box',
    border: 'none',
    outline: 'none',
    resize: 'none',
    overflow: 'hidden',
    backgroundColor: 'transparent',
    color: 'transparent',
    caretColor: tokens.colorNeutralForeground1,
    '::placeholder': {
      color: tokens.colorNeutralForeground4,
      textTransform: 'none',
      fontFamily: tokens.fontFamilyBase,
      opacity: 1,
    },
  },
  now: { color: tokens.colorBrandForeground1 },
  waiting: {
    color: tokens.colorNeutralForegroundDisabled,
    '& > span': { color: tokens.colorNeutralForeground3 },
  },
  marked: {
    borderRadius: tokens.borderRadiusSmall,
    backgroundColor: tokens.colorBrandBackground2,
    boxShadow: `0 0 0 2px ${tokens.colorBrandBackground2}`,
    // Keeps it clear of the lines above and below.
    clipPath: 'inset(3px -2px round 6px)',
  },
  signal: { height: '24px', fontSize: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  note: { minHeight: '32px' },
  settings: { maxWidth: '440px', margin: '8px 0' },
  prosigns: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
  prosign: { minWidth: '48px' },
})

/** Sends with a key and shows it as text. */
function Key() {
  const s = useStyles()
  const { keying } = useData().settings
  const [items, setItems] = useState<KeyedItem[]>([])
  const [timing, setTiming] = useState(emptyTiming)
  const output = useRef<HTMLDivElement>(null)

  const add = (item: KeyedItem) => setItems((all) => [...all, item].slice(-MAX_KEYED))
  const { signal, down, press, release } = useKey(true, {
    onChar: (code, marks) => {
      setTiming((t) => ({ ...t, last: { code, marks } }))
      add(readKeyed(code))
    },
    onWord: () => add({ char: ' ' }),
    onTiming: (kind, seconds) => setTiming((t) => addTiming(t, kind, seconds, ditLength(keying))),
  })

  useEffect(() => {
    output.current?.scrollTo(0, output.current.scrollHeight)
  }, [items])

  return (
    <div className={s.root} data-busy={items.length > 0 || undefined}>
      <Text>Send with the keys below or on your keyboard. What you send is shown as text.</Text>
      <div ref={output} className={s.output} role="log" aria-label="Keyed text" tabIndex={0}>
        <div className={s.keyed}>
          <KeyedText items={items} />
        </div>
      </div>
      <div className={s.signal}>{signal.code && <Code code={signal.code} />}</div>
      <KeyPads down={down} onPress={press} onRelease={release} />
      <div className={mergeClasses(s.row, s.note)}>
        <span aria-live="polite">
          <KeyedNote items={items} />
        </span>
        <div className={s.push}>
          <Button disabled={!items.length} onClick={() => void navigator.clipboard.writeText(keyedToText(items))}>
            Copy
          </Button>
          <Button
            disabled={!items.length}
            onClick={() => {
              setItems([])
              setTiming(emptyTiming())
            }}
          >
            Clear
          </Button>
        </div>
      </div>
      <TimingPanel wide timing={timing} keying={keying} kinds={KINDS} />
      <Boxes open={['Settings']}>
        <Box title="Settings">
          <div className={s.settings}>
            <KeyingSettings />
          </div>
        </Box>
      </Boxes>
    </div>
  )
}

/** Part of the text, with its prosigns highlighted. They keep their width, because the text being typed sits on top. */
function Marked({ text, from, to, prosigns }: { text: string; from: number; to: number; prosigns: Range[] }) {
  const s = useStyles()
  const parts: ReactNode[] = []
  let at = from
  for (const [start, end] of prosigns) {
    if (start < from || end > to) continue
    parts.push(
      text.slice(at, start),
      <span key={start} className={s.marked}>
        {text.slice(start, end)}
      </span>,
    )
    at = end
  }
  return [...parts, text.slice(at, to)]
}

/** How long to wait for the rest of a word that may be a prosign, in milliseconds. */
const HOLD = 1000

/** Sends what is typed, while it is being typed. */
function Keyboard() {
  const s = useStyles()
  const { silent } = useData().settings
  const [text, setText] = useState('')
  /** The part of the text being sent. All before it has been sent, and all after it waits. */
  const [now, setNow] = useState({ start: 0, end: 0 })
  const [signal, setSignal] = useState<string | null>(null)
  const [paused, setPaused] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  // What the sender reads between renders.
  const latest = useRef({ text: '', sent: 0, settled: true, prosigns: [] as Range[] })
  const hold = useRef(0)

  const [sender] = useState(
    () =>
      new Sender({
        take: () => {
          const { text, sent, settled, prosigns } = latest.current
          const token = tokenAt(text, sent, settled)
          if (token) {
            latest.current.sent += token.length
            if (token.prosign) prosigns.push([sent, sent + token.length])
            setNow({ start: sent, end: sent + token.length })
          }
          return token
        },
        onSignal: (code) => {
          setSignal(code)
          if (code === null) setNow({ start: latest.current.sent, end: latest.current.sent })
        },
      }),
  )
  useEffect(
    () => () => {
      window.clearTimeout(hold.current)
      sender.reset()
    },
    [sender],
  )
  // Sound and silence run on different clocks.
  useEffect(() => {
    sender.reset()
    sender.poke()
  }, [sender, silent])

  useEffect(() => {
    // On phones this would open the keyboard.
    if (matchMedia('(pointer: fine)').matches) input.current?.focus({ preventScroll: true })
  }, [])

  const change = (value: string) => {
    const { text, sent } = latest.current
    // What has been sent cannot be changed.
    if (value.length > MAX_TYPED || value.slice(0, sent) !== text.slice(0, sent)) return
    latest.current.text = value
    latest.current.settled = false
    setText(value)
    sender.poke()
    window.clearTimeout(hold.current)
    hold.current = window.setTimeout(() => {
      latest.current.settled = true
      sender.poke()
    }, HOLD)
  }
  const restart = (value: string) => {
    sender.reset()
    window.clearTimeout(hold.current)
    latest.current = { text: value, sent: 0, settled: true, prosigns: [] }
    setText(value)
    setNow({ start: 0, end: 0 })
    setPaused(false)
    sender.pause(false)
    input.current?.focus()
  }
  const insert = (id: string) => {
    wake()
    const { text } = latest.current
    change(`${text}${text && !/\s$/.test(text) ? ' ' : ''}${id} `)
    input.current?.focus()
  }

  const prosigns = [...latest.current.prosigns, ...prosignsFrom(text, now.end)]

  return (
    <div className={s.root} data-busy={!!text || undefined}>
      <Text>Type and it is sent in Morse as you go. You can change anything that has not been sent yet.</Text>
      <div className={mergeClasses(s.output, s.focus)}>
        <div className={s.typed}>
          <div className={s.copy} aria-hidden="true">
            <Marked text={text} from={0} to={now.start} prosigns={prosigns} />
            <span className={s.now}>
              <Marked text={text} from={now.start} to={now.end} prosigns={prosigns} />
            </span>
            <span className={s.waiting}>
              <Marked text={text} from={now.end} to={text.length} prosigns={prosigns} />
            </span>
            {/* Gives a last empty line its height. */}
            {'\u200b'}
          </div>
          <textarea
            ref={input}
            className={s.input}
            aria-label="Text to send"
            placeholder="Type here"
            rows={1}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={text}
            onChange={(e) => change(e.target.value)}
          />
        </div>
      </div>
      <div className={s.signal}>{signal && <Code code={signal} />}</div>
      <div className={s.row}>
        <Button
          icon={paused ? <Play20Regular /> : <Pause20Regular />}
          onClick={() => {
            setPaused(!paused)
            sender.pause(!paused)
          }}
        >
          {paused ? 'Resume' : 'Pause'}
        </Button>
        <Button icon={<ArrowRepeatAll20Regular />} disabled={!text.trim()} onClick={() => restart(text)}>
          Send again
        </Button>
        <div className={s.push}>
          <Button disabled={!text} onClick={() => restart('')}>
            Clear
          </Button>
        </div>
      </div>
      <Boxes open={['Prosigns', 'Settings']}>
        <Box title="Prosigns">
          <div className={s.prosigns}>
            {PROSIGNS.map((c) => (
              <Button key={c.id} className={s.prosign} title={c.meaning} onClick={() => insert(c.id)}>
                <CodeText id={c.id} />
              </Button>
            ))}
          </div>
        </Box>
        <Box title="Settings">
          <div className={s.settings}>
            <KeyingSpeed />
          </div>
        </Box>
      </Boxes>
    </div>
  )
}

export function KeyerPage() {
  const s = useStyles()
  const [mode, setMode] = useState<'key' | 'keyboard'>('key')
  // Starting the sound takes a moment, which would make the first signal too long.
  useEffect(wake, [])
  return (
    <div className={s.root}>
      <TabList
        appearance="subtle-circular"
        selectedValue={mode}
        onTabSelect={(_, d) => setMode(d.value as typeof mode)}
      >
        <Tab value="key">Key</Tab>
        <Tab value="keyboard">Keyboard</Tab>
      </TabList>
      {mode === 'key' ? <Key /> : <Keyboard />}
    </div>
  )
}

import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Button,
  ButtonGroup,
  Icon,
  Link,
  Message,
  Progress,
  Select,
  Text,
  color,
  makeStyles,
  mergeClasses,
  mono,
  shape,
} from '../ui'
import { Activity } from '../components/Activity'
import { Box, Boxes } from '../components/Box'
import { Conversation, conversationText, title } from '../components/Conversation'
import { ContactDialog, type Draft } from '../components/ContactForm'
import type { Station } from '../decoder/conversation'
import { baseCall } from '../log/contact'
import { useLog } from '../log/log'
import { DecoderDetails } from '../components/DecoderDetails'
import { DecoderModes, ModeMenu } from '../components/DecoderModes'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { Marked } from '../components/Marked'
import { Recordings, clock } from '../components/Recordings'
import { Waterfall } from '../components/Waterfall'
import { ValueSlider } from '../components/ValueSlider'
import { latest } from '../decoder/copy'
import { MODELS, toDownload } from '../decoder/models'
import { MAX_HZ, MIN_HZ } from '../decoder/signal'
import { MORSE } from '../lib/morse'
import { choseDecoder, useDevice } from '../lib/device'
import {
  DEFAULT_SETTINGS,
  getData,
  updateSettings,
  useData,
  type DecoderMode,
  type DecoderSettings,
} from '../lib/store'
import { canShare, useDecoder, type Problem } from '../decoder/listen'

const PROBLEMS: Record<Problem, string> = {
  denied: "The microphone is blocked. Allow it for this site in your browser's settings.",
  missing: 'No microphone found.',
  unsupported: "The microphone couldn't be used in this browser.",
  noSound:
    'No sound was shared. Choose a tab and turn on the option to share its audio. This needs Chrome or Edge on a computer.',
  load: "The decoder couldn't load. Check your connection and try again.",
  failed: 'The decoder stopped working. Open it again to go on.',
}

const WIDE = '@media (min-width: 1024px)'
const NARROW = '@media (max-width: 599px)'

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    width: '100%',
    maxWidth: '672px',
    margin: '0 auto',
  },
  wide: { [WIDE]: { maxWidth: 'none' } },
  /** The conversation is next to the rest on wide screens. */
  columns: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '16px',
    [WIDE]: {
      gap: '16px 24px',
      gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
      gridTemplateRows: 'auto auto 1fr',
      alignItems: 'start',
    },
  },
  left: { [WIDE]: { gridColumn: '1' } },
  column: { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 },
  conversation: {
    [WIDE]: {
      gridColumn: '2',
      gridRow: '1 / span 3',
      position: 'sticky',
      top: '24px',
      // Ends at the bottom of the screen before any scrolling.
      height: 'calc(100dvh - 104px - var(--bannerHeight, 0px))',
      minHeight: '420px',
    },
  },
  bar: { display: 'flex', alignItems: 'center', gap: '12px', height: '40px' },
  row: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '8px',
    // Pairs of the same width on phones.
    [NARROW]: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' },
  },
  start: { [NARROW]: { gridColumn: '1 / -1' } },
  push: { marginLeft: 'auto', display: 'flex', gap: '8px' },
  pair: { [NARROW]: { display: 'contents' } },
  nothing: { [NARROW]: { display: 'none' } },
  controls: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '20px', maxWidth: '480px' },
  advanced: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '24px' },
  setting: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px' },
  /** Leaves room for the closed settings below it. */
  tall: { [WIDE]: { height: 'calc(24px + round(down, clamp(128px, 100dvh - 592px, 448px), 32px))' } },
  morse: {
    height: '108px',
    backgroundColor: color.surfaceContainerHighest,
    fontSize: '16px',
    lineHeight: '28px',
    color: color.primary,
  },
  short: { height: '136px', fontSize: '20px', lineHeight: '28px' },
  loading: {
    display: 'grid',
    gap: '12px',
    width: '100%',
    maxWidth: '400px',
    margin: '0 auto',
    paddingTop: 'clamp(24px, 20vh, 200px)',
    textAlign: 'center',
    justifyItems: 'center',
  },
  muted: { color: color.onSurfaceVariant },
  output: {
    height: '184px',
    flexShrink: 0,
    overflowY: 'auto',
    padding: '0 16px',
    // The space above and below stays put and the height fits whole lines, so that scrolling never cuts one in half.
    borderTop: '12px solid transparent',
    borderBottom: '12px solid transparent',
    borderRadius: shape.large,
    backgroundColor: color.surfaceContainer,
    fontSize: '24px',
    lineHeight: '32px',
    fontFamily: mono,
    fontWeight: 500,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap',
  },
})

/** Keeps a letter's dits and dahs on one line. */
const JOIN = '\u2060'
/** Letters apart by a space and words by a slash. */
const inMorse = (text: string) =>
  [...text]
    .map((c) => {
      if (c === ' ') return '/ '
      const code = [...(MORSE[c] ?? '')].map((x) => (x === '.' ? '·' : '−'))
      return code.length ? `${code.join(JOIN)} ` : ''
    })
    .join('')
    .replaceAll(' /', '\u00a0/')

/** The page shows the latest of a long text. Copy has all of it. */
const SHOWN = 5000

const Morse = memo(({ text }: { text: string }) => inMorse(text))

/** The decoded text in dits and dahs, following the latest. */
function MorsePanel({ text, pending }: { text: string; pending: string }) {
  const s = useStyles()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollTo(0, ref.current.scrollHeight)
  }, [text, pending])
  return (
    <section className={s.setting}>
      <Text as="h3" type="title-small">
        Morse
      </Text>
      <div ref={ref} className={mergeClasses(s.output, s.morse)} role="region" aria-label="Morse" tabIndex={0}>
        <Morse text={text} />
        <span className={s.muted}>
          <Morse text={pending} />
        </span>
      </div>
    </section>
  )
}

const useReturnStyles = makeStyles({
  root: {
    position: 'fixed',
    right: 'max(16px, env(safe-area-inset-right))',
    bottom: 'calc(16px + env(safe-area-inset-bottom))',
    zIndex: 3,
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    height: '56px',
    padding: '0 20px 0 16px',
    borderRadius: '16px',
    color: color.onPrimaryContainer,
    backgroundColor: color.primaryContainer,
    boxShadow: '0 1px 3px rgb(0 0 0 / 30%), 0 4px 8px 3px rgb(0 0 0 / 15%)',
    textDecorationLine: 'none',
  },
  aboveNav: { '@media (max-width: 599px)': { bottom: 'calc(80px + env(safe-area-inset-bottom))' } },
  // Activities have their keys at the bottom.
  alone: {
    '@media (max-width: 599px)': {
      bottom: 'auto',
      top: 'calc(60px + env(safe-area-inset-top))',
      height: '40px',
      borderRadius: '12px',
    },
  },
  lamp: {
    width: '10px',
    height: '10px',
    borderRadius: '50%',
    backgroundColor: 'currentColor',
    animationName: { '50%': { opacity: 0.25 } },
    animationDuration: '2s',
    animationIterationCount: 'infinite',
    '@media (prefers-reduced-motion: reduce)': { animationName: 'none' },
  },
})

interface DecoderProps {
  /** Where the page goes, or null while another page is open. */
  place: HTMLElement | null
  open: boolean
  /** Whether the other page has the navigation at the bottom. */
  nav: boolean
  onRunning: (running: boolean) => void
}

/** Goes on listening while other pages are open, with a button to come back. */
export function Decoder({ place, open, nav, onRunning }: DecoderProps) {
  const s = useReturnStyles()
  const parts = useDecoder(useData().settings.decoder)
  const running = parts.status === 'listening'
  useEffect(() => {
    onRunning(running)
    return () => onRunning(false)
  }, [running, onRunning])
  if (open)
    return (
      place &&
      createPortal(
        <ErrorBoundary>
          <DecoderPage parts={parts} />
        </ErrorBoundary>,
        place,
      )
    )
  if (!running) return null
  return (
    <a
      href="#decoder"
      className={mergeClasses('state', s.root, nav ? s.aboveNav : s.alone)}
      aria-label="Back to the decoder, which is listening"
      data-busy
    >
      <Icon name="headphones" />
      <Text type="label-large">{parts.recorded === null ? 'Decoder' : `Recording ${clock(parts.recorded)}`}</Text>
      <span className={s.lamp} aria-hidden />
    </a>
  )
}

const writeOut = (plain: boolean) => updateSettings({ decoder: { ...getData().settings.decoder, plain } })

function DecoderPage({ parts }: { parts: ReturnType<typeof useDecoder> }) {
  const s = useStyles()
  const { decoder } = useData().settings
  const {
    load,
    unload,
    progress,
    slow,
    engine,
    stats,
    inputRate,
    inputs,
    status,
    problem,
    copy,
    pending,
    conversation,
    hz,
    wpm,
    analyser,
    start,
    stop,
    clear,
    record,
    stopRecording,
    recorded,
    recordings,
    deleteRecording,
    unsaved,
  } = parts
  const shared = decoder.source === 'shared' && canShare
  const talking = decoder.mode === 'conversation'
  const change = (patch: Partial<DecoderSettings>) => updateSettings({ decoder: { ...decoder, ...patch } })
  const output = useRef<HTMLDivElement>(null)
  const visible = useMemo(() => latest(copy, SHOWN), [copy])

  useEffect(() => {
    output.current?.scrollTo(0, output.current.scrollHeight)
  }, [copy, pending])

  const [draft, setDraft] = useState<Draft | null>(null)
  const { activations } = useLog()
  const log = (station: Station) => {
    const own = getData().settings.log.call
    const me = conversation.stations.find((x) => x.call !== null && own && baseCall(x.call) === baseCall(own))
    /** As numbers, where 9 and 0 were cut to N and T. */
    const digits = (report: string) => report.replaceAll('N', '9').replaceAll('T', '0')
    setDraft({
      call: station.call ?? '',
      name: station.name ? title(station.name) : '',
      place: station.place ? title(station.place) : '',
      time: conversation.messages.find((m) => m.station === station.id)?.from,
      mode: 'CW',
      ...(station.report && { sent: digits(station.report) }),
      ...(me?.report && { received: digits(me.report) }),
    })
  }

  const { decoderChosen } = useDevice()
  /** Whether anything has to be downloaded, or null until that is known. */
  const [downloads, setDownloads] = useState<boolean | null>(status === 'none' ? null : false)
  const shown = useRef(false)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  const open = async (mode: DecoderMode) => {
    setDownloads(null)
    const megabytes = await toDownload(mode)
    if (!shown.current) return
    setDownloads(megabytes > 0)
    load(mode)
  }
  const first = useRef({ mode: decoder.mode, chosen: decoderChosen })
  // Opens the last mode. Someone who has already downloaded it chose it before.
  useEffect(() => {
    let active = true
    const { mode, chosen } = first.current
    void toDownload(mode).then((megabytes) => {
      if (!active) return
      setDownloads(megabytes > 0)
      if (!chosen && megabytes > 0) return
      if (!chosen) choseDecoder()
      load(mode)
    })
    return () => {
      active = false
    }
  }, [load])

  if (downloads === null) return null
  if (status === 'none' || (status === 'loading' && downloads)) {
    const { model } = MODELS[decoder.mode]
    return (
      <div className={s.root} data-busy={status === 'loading' || undefined}>
        {status === 'none' ? (
          <DecoderModes
            mode={decoder.mode}
            problem={problem && PROBLEMS[problem]}
            onChange={(mode) => change({ mode })}
            onStart={() => {
              choseDecoder()
              void open(decoder.mode)
            }}
          />
        ) : (
          <div className={s.loading}>
            <Text type="title-medium">
              {progress < 1 ? `Downloading the ${model} model` : `Starting the ${model} model`}
            </Text>
            <Progress value={progress < 1 ? progress : undefined} label="Download" />
            <Text className={s.muted}>{progress < 1 ? `${Math.floor(progress * 100)}%` : 'Almost ready'}</Text>
            <Button onClick={unload}>Cancel</Button>
          </div>
        )}
      </div>
    )
  }

  const { text } = copy
  const raw = (text + pending.text).trim()
  const copied =
    talking && conversation.messages.length ? `${conversationText(conversation)}\n\nDecoded text: ${raw}` : raw

  return (
    <div className={mergeClasses(s.root, s.wide)} data-busy={status === 'listening' || !!raw || unsaved || undefined}>
      <div className={s.bar}>
        <Text as="h1" style={{ margin: 0 }} type="title-large">
          Decoder
        </Text>
        <div className={s.push}>
          <ModeMenu
            mode={decoder.mode}
            onChange={(mode) => {
              unload()
              change({ mode })
              void open(mode)
            }}
          />
        </div>
      </div>
      <div className={talking ? s.columns : s.column}>
        <div className={mergeClasses(s.column, s.left)}>
          {canShare && (
            <ButtonGroup
              label="Listen to"
              value={shared ? 'shared' : 'microphone'}
              onChange={(source) => {
                stop()
                change({ source })
              }}
              options={[
                { value: 'microphone', label: 'Microphone' },
                { value: 'shared', label: 'Browser tab' },
              ]}
            />
          )}
          {shared && (
            <Text>
              Decode sound from another tab, such as an online radio. Choose the tab when asked and make sure its audio
              is shared.
            </Text>
          )}
          <div className={s.row}>
            {status !== 'listening' ? (
              <Button
                variant="filled"
                medium
                className={s.start}
                icon={shared ? 'tab' : 'mic'}
                disabled={status === 'loading'}
                onClick={() => void start()}
              >
                {shared ? 'Choose a tab' : 'Start listening'}
              </Button>
            ) : (
              <Button medium icon="stop_fill" onClick={stop}>
                Stop
              </Button>
            )}
            {status === 'listening' && (
              <Button
                medium

                icon={recorded === null ? 'fiber_manual_record' : 'fiber_manual_record_fill'}
                aria-pressed={recorded !== null}
                onClick={recorded === null ? record : stopRecording}
              >
                {recorded === null ? 'Record' : `Recording ${clock(recorded)}`}
              </Button>
            )}
            <div className={mergeClasses(s.push, s.pair, !text && !pending.text && s.nothing)}>
              <Button medium disabled={!text} onClick={() => void navigator.clipboard.writeText(copied)}>
                Copy
              </Button>
              <Button medium disabled={!text && !pending.text} onClick={clear}>
                Clear
              </Button>
            </div>
          </div>
          {slow && (
            <Message tone="warning">
              {decoder.mode === 'accurate'
                ? 'Accurate mode is slow on this device. Use Fast if the text falls behind.'
                : 'Decoding is slow on this device, so the text may fall behind.'}
            </Message>
          )}
          {problem && <Message tone="error">{PROBLEMS[problem]}</Message>}
          <Activity analyser={analyser} hz={hz} wpm={wpm} shared={shared} />
        </div>
        {talking && (
          <div className={mergeClasses(s.column, s.conversation)}>
            <Conversation conversation={conversation} full={decoder.plain} onFull={writeOut} onLog={log} />
          </div>
        )}
        <div className={mergeClasses(s.column, s.left)}>
          <Waterfall
            analyser={analyser}
            hz={decoder.hz ?? hz}
            within={talking && decoder.hz !== null ? decoder.within : undefined}
            onPick={(hz) => change({ hz })}
          />
          <div
            ref={output}
            className={mergeClasses(s.output, talking ? s.short : s.tall)}
            role="region"
            aria-label="Decoded text"
            tabIndex={0}
          >
            <span role="log" aria-label="Decoded text">
              <Marked copy={visible} />
            </span>
            {/* Changes too often to be read out. */}
            <span className={s.muted} aria-hidden>
              <Marked copy={pending} />
            </span>
          </div>
        </div>
        <div className={mergeClasses(s.column, s.left)}>
          <Recordings recordings={recordings} unsaved={unsaved} onDelete={deleteRecording} />
          <Boxes>
            <Box title="Settings">
              <div className={s.controls}>
                {!shared && inputs.length > 1 && (
                  <Select
                    label="Input"
                    value={inputs.some((d) => d.deviceId === decoder.input) ? decoder.input : ''}
                    onChange={(input) => {
                      stop()
                      change({ input })
                    }}
                    options={[
                      { value: '', label: 'Default' },
                      ...inputs.map((d) => ({ value: d.deviceId, label: d.label })),
                    ]}
                  />
                )}
                <ValueSlider
                  label="Sensitivity"
                  unit=""
                  min={1}
                  max={10}
                  step={1}
                  value={decoder.sensitivity}
                  onChange={(sensitivity) => change({ sensitivity })}
                  hint="Turn it up for faint signals, or down if random letters appear."
                />
                <div className={s.setting}>
                  <Text type="body-large">Noise reduction</Text>
                  <ButtonGroup
                    label="Noise reduction"
                    fill
                    value={decoder.noise}
                    onChange={(noise) => change({ noise })}
                    options={[
                      { value: 'off', label: 'Off' },
                      { value: 'light', label: 'Light' },
                      { value: 'strong', label: 'Strong' },
                    ]}
                  />
                  <div className="hint">
                    Cuts voices and other sounds close to the signal. Strong can also lose some letters.
                  </div>
                </div>
                <div className={s.setting}>
                  <Text type="body-large">Pitch</Text>
                  <ButtonGroup
                    label="Pitch"
                    fill
                    value={decoder.hz === null ? 'auto' : 'fixed'}
                    onChange={(value) => change({ hz: value === 'auto' ? null : Math.round((hz ?? 600) / 10) * 10 })}
                    options={[
                      { value: 'auto', label: 'Automatic' },
                      { value: 'fixed', label: 'Fixed' },
                    ]}
                  />
                  <div className="hint">
                    {decoder.hz === null
                      ? 'Follows the strongest signal. Tap a signal in the picture to stay on it.'
                      : talking
                        ? 'Only listens around this pitch, so other contacts are ignored.'
                        : 'Only listens to this pitch and ignores other sounds.'}
                  </div>
                </div>
                {decoder.hz !== null && (
                  <ValueSlider
                    label="Fixed pitch"
                    unit="Hz"
                    min={MIN_HZ}
                    max={MAX_HZ}
                    step={10}
                    value={decoder.hz}
                    onChange={(hz) => change({ hz })}
                  />
                )}
                {talking && decoder.hz !== null && (
                  <ValueSlider
                    label="Listen within"
                    unit="Hz"
                    min={50}
                    max={1500}
                    step={50}
                    value={decoder.within}
                    onChange={(within) => change({ within })}
                    hint="Turn it up if the two stations are far apart in pitch."
                  />
                )}
                <div>
                  <Button
                    onClick={() =>
                      change({
                        ...DEFAULT_SETTINGS.decoder,
                        mode: decoder.mode,
                        source: decoder.source,
                        input: decoder.input,
                      })
                    }
                  >
                    Reset settings
                  </Button>
                </div>
              </div>
            </Box>
            <Box title="Advanced">
              <div className={s.advanced}>
                <MorsePanel text={visible.text} pending={pending.text} />
                <DecoderDetails
                  mode={decoder.mode}
                  engine={engine}
                  stats={stats}
                  inputRate={inputRate}
                  count={(text + pending.text).replaceAll(' ', '').length}
                />
              </div>
            </Box>
          </Boxes>
        </div>
      </div>
      {draft && (
        <ContactDialog
          draft={draft}
          activation={activations.find((a) => a.to === null)}
          onClose={() => setDraft(null)}
        />
      )}
      <Text className={s.muted} type="body-small">
        The sound is decoded on your device and is never uploaded. Uses{' '}
        <Link href="https://github.com/e04/web-deep-cw-decoder" external>
          DeepCW
        </Link>{' '}
        (
        <Link href="./licenses.txt" external>
          licenses
        </Link>
        ).
      </Text>
    </div>
  )
}

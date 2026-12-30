import { memo, useEffect, useRef, useState } from 'react'
import {
  Button,
  Field,
  Link,
  MessageBar,
  MessageBarBody,
  ProgressBar,
  Radio,
  RadioGroup,
  Select,
  Tab,
  TabList,
  Text,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components'
import {
  Mic20Regular,
  Record20Filled,
  Record20Regular,
  Stop20Regular,
  TabDesktop20Regular,
} from '@fluentui/react-icons'
import { Activity } from '../components/Activity'
import { Box, Boxes } from '../components/Box'
import { Conversation, conversationText } from '../components/Conversation'
import { DecoderDetails } from '../components/DecoderDetails'
import { DecoderModes, ModeMenu } from '../components/DecoderModes'
import { Recordings, clock } from '../components/Recordings'
import { Waterfall } from '../components/Waterfall'
import { ValueSlider } from '../components/ValueSlider'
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
  /** Next to each other on wide screens, below each other on others. */
  columns: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '16px',
    [WIDE]: {
      gap: '16px 24px',
      gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)',
      gridTemplateRows: 'auto 1fr',
      alignItems: 'start',
    },
  },
  talking: {
    [WIDE]: { gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gridTemplateRows: 'auto auto 1fr' },
  },
  left: { [WIDE]: { gridColumn: '1' } },
  right: { [WIDE]: { gridColumn: '2', gridRow: '1 / span 2' } },
  column: { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 },
  conversation: {
    [WIDE]: {
      gridColumn: '2',
      gridRow: '1 / span 3',
      position: 'sticky',
      top: '16px',
      // Ends at the bottom of the screen before any scrolling.
      height: 'calc(100dvh - 164px - var(--bannerHeight, 0px))',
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
  controls: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '20px', maxWidth: '440px', margin: '8px 0' },
  recording: { color: tokens.colorPaletteRedForeground1 },
  tall: { [WIDE]: { height: 'calc(24px + round(down, clamp(128px, 100dvh - 644px, 448px), 32px))' } },
  morse: {
    height: '108px',
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase500,
    color: tokens.colorBrandForeground1,
  },
  short: { height: '136px', fontSize: tokens.fontSizeBase500, lineHeight: tokens.lineHeightBase500 },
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
  muted: { color: tokens.colorNeutralForeground3 },
  output: {
    height: '184px',
    flexShrink: 0,
    overflowY: 'auto',
    padding: '0 16px',
    // The space above and below stays put and the height fits whole lines, so that scrolling never cuts one in half.
    borderTop: '12px solid transparent',
    borderBottom: '12px solid transparent',
    outline: `1px solid ${tokens.colorNeutralStroke1}`,
    outlineOffset: '-1px',
    ':focus-visible': { outline: `2px solid ${tokens.colorBrandStroke1}` },
    borderRadius: tokens.borderRadiusMedium,
    fontSize: tokens.fontSizeBase600,
    lineHeight: tokens.lineHeightBase600,
    fontFamily: tokens.fontFamilyMonospace,
    fontWeight: tokens.fontWeightMedium,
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
function latest(text: string): string {
  if (text.length <= SHOWN) return text
  const from = text.length - SHOWN
  return text.slice(text.indexOf(' ', from) + 1)
}

const Morse = memo(({ text }: { text: string }) => inMorse(text))

const writeOut = (plain: boolean) => updateSettings({ decoder: { ...getData().settings.decoder, plain } })

export function Decoder() {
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
    text,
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
  } = useDecoder(decoder)
  const shared = decoder.source === 'shared' && canShare
  const talking = decoder.mode === 'conversation'
  const change = (patch: Partial<DecoderSettings>) => updateSettings({ decoder: { ...decoder, ...patch } })
  const output = useRef<HTMLDivElement>(null)
  const morse = useRef<HTMLDivElement>(null)

  useEffect(() => {
    for (const { current } of [output, morse]) current?.scrollTo(0, current.scrollHeight)
  }, [text, pending])

  const { decoderChosen } = useDevice()
  /** Whether anything has to be downloaded, or null until that is known. */
  const [downloads, setDownloads] = useState<boolean | null>(null)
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
            <Text size={400} weight="semibold">
              {progress < 1 ? `Downloading the ${model} model` : `Starting the ${model} model`}
            </Text>
            <ProgressBar value={progress < 1 ? progress : undefined} thickness="large" aria-label="Download" />
            <Text className={s.muted}>{progress < 1 ? `${Math.floor(progress * 100)}%` : 'Almost ready'}</Text>
            <Button onClick={unload}>Cancel</Button>
          </div>
        )}
      </div>
    )
  }

  const visible = latest(text)
  const raw = (text + pending).trim()
  const copy =
    talking && conversation.messages.length ? `${conversationText(conversation)}\n\nDecoded text: ${raw}` : raw

  return (
    <div className={mergeClasses(s.root, s.wide)} data-busy={status === 'listening' || !!raw || unsaved || undefined}>
      <div className={s.bar}>
        <Text as="h1" size={500} weight="bold" style={{ margin: 0 }}>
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
      <div className={mergeClasses(s.columns, talking && s.talking)}>
        <div className={mergeClasses(s.column, s.left)}>
          {canShare && (
            <TabList
              appearance="subtle-circular"
              selectedValue={shared ? 'shared' : 'microphone'}
              onTabSelect={(_, d) => {
                stop()
                change({ source: d.value as DecoderSettings['source'] })
              }}
            >
              <Tab value="microphone">Microphone</Tab>
              <Tab value="shared">Browser tab</Tab>
            </TabList>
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
                size="large"
                appearance="primary"
                className={s.start}
                icon={shared ? <TabDesktop20Regular /> : <Mic20Regular />}
                disabled={status === 'loading'}
                onClick={() => void start()}
              >
                {shared ? 'Choose a tab' : 'Start listening'}
              </Button>
            ) : (
              <Button size="large" icon={<Stop20Regular />} onClick={stop}>
                Stop
              </Button>
            )}
            {status === 'listening' && (
              <Button
                size="large"
                icon={recorded === null ? <Record20Regular /> : <Record20Filled className={s.recording} />}
                aria-pressed={recorded !== null}
                onClick={recorded === null ? record : stopRecording}
              >
                {recorded === null ? 'Record' : `Recording ${clock(recorded)}`}
              </Button>
            )}
            <div className={mergeClasses(s.push, s.pair, !text && !pending && s.nothing)}>
              <Button size="large" disabled={!text} onClick={() => void navigator.clipboard.writeText(copy)}>
                Copy
              </Button>
              <Button size="large" disabled={!text && !pending} onClick={clear}>
                Clear
              </Button>
            </div>
          </div>
          {slow && (
            <MessageBar intent="warning">
              <MessageBarBody style={{ whiteSpace: 'normal' }}>
                {decoder.mode === 'accurate'
                  ? 'Accurate mode is slow on this device. Use Fast if the text falls behind.'
                  : 'Decoding is slow on this device, so the text may fall behind.'}
              </MessageBarBody>
            </MessageBar>
          )}
          {problem && (
            <MessageBar intent="error">
              <MessageBarBody style={{ whiteSpace: 'normal' }}>{PROBLEMS[problem]}</MessageBarBody>
            </MessageBar>
          )}
          <Activity analyser={analyser} hz={hz} wpm={wpm} shared={shared} />
        </div>
        {talking && (
          <div className={mergeClasses(s.column, s.conversation)}>
            <Conversation conversation={conversation} full={decoder.plain} onFull={writeOut} />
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
              {visible}
            </span>
            {/* Changes too often to be read out. */}
            <span className={s.muted} aria-hidden>
              {pending}
            </span>
          </div>
          <div ref={morse} className={mergeClasses(s.output, s.morse)} role="region" aria-label="Morse" tabIndex={0}>
            <Morse text={visible} />
            <span className={s.muted}>
              <Morse text={pending} />
            </span>
          </div>
        </div>
        <div className={mergeClasses(s.column, talking ? s.left : s.right)}>
          <Recordings recordings={recordings} unsaved={unsaved} onDelete={deleteRecording} />
          <Boxes open={['Settings']}>
            <Box title="Settings">
              <div className={s.controls}>
                {!shared && inputs.length > 1 && (
                  <Field label="Input">
                    <Select
                      value={inputs.some((d) => d.deviceId === decoder.input) ? decoder.input : ''}
                      onChange={(_, d) => {
                        stop()
                        change({ input: d.value })
                      }}
                    >
                      <option value="">Default</option>
                      {inputs.map((d) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field hint="Turn it up for faint signals, or down if random letters appear.">
                  <ValueSlider
                    label="Sensitivity"
                    unit=""
                    min={1}
                    max={10}
                    step={1}
                    value={decoder.sensitivity}
                    onChange={(sensitivity) => change({ sensitivity })}
                  />
                </Field>
                <Field
                  label="Noise reduction"
                  hint="Cuts voices and other sounds close to the signal. Strong can also lose some letters."
                >
                  <RadioGroup
                    layout="horizontal"
                    value={decoder.noise}
                    onChange={(_, d) => change({ noise: d.value as DecoderSettings['noise'] })}
                    style={{ marginLeft: -8 }}
                  >
                    <Radio value="off" label="Off" />
                    <Radio value="light" label="Light" />
                    <Radio value="strong" label="Strong" />
                  </RadioGroup>
                </Field>
                <Field
                  label="Pitch"
                  hint={
                    decoder.hz === null
                      ? 'Follows the strongest signal. Tap a signal in the picture to stay on it.'
                      : talking
                        ? 'Only listens around this pitch, so other contacts are ignored.'
                        : 'Only listens to this pitch and ignores other sounds.'
                  }
                >
                  <RadioGroup
                    layout="horizontal"
                    value={decoder.hz === null ? 'auto' : 'fixed'}
                    onChange={(_, d) => change({ hz: d.value === 'auto' ? null : Math.round((hz ?? 600) / 10) * 10 })}
                    style={{ marginLeft: -8 }}
                  >
                    <Radio value="auto" label="Automatic" />
                    <Radio value="fixed" label="Fixed" />
                  </RadioGroup>
                </Field>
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
                  <Field hint="Turn it up if the two stations are far apart in pitch.">
                    <ValueSlider
                      label="Listen within"
                      unit="Hz"
                      min={50}
                      max={1500}
                      step={50}
                      value={decoder.within}
                      onChange={(within) => change({ within })}
                    />
                  </Field>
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
              <DecoderDetails
                mode={decoder.mode}
                engine={engine}
                stats={stats}
                inputRate={inputRate}
                count={(text + pending).replaceAll(' ', '').length}
              />
            </Box>
          </Boxes>
        </div>
      </div>
      <Text size={200} className={s.muted}>
        The sound is decoded on your device and is never uploaded. Uses{' '}
        <Link inline href="https://github.com/e04/web-deep-cw-decoder" target="_blank" rel="noreferrer">
          DeepCW
        </Link>{' '}
        (
        <Link inline href="./licenses.txt" target="_blank">
          licenses
        </Link>
        ).
      </Text>
    </div>
  )
}

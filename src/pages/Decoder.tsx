import { useEffect, useRef } from 'react'
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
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
  tokens,
} from '@fluentui/react-components'
import { Mic20Regular, Stop20Regular, TabDesktop20Regular } from '@fluentui/react-icons'
import { DecoderDetails } from '../components/DecoderDetails'
import { DecoderModes } from '../components/DecoderModes'
import { Waterfall } from '../components/Waterfall'
import { ValueSlider } from '../components/ValueSlider'
import { MODELS } from '../decoder/models'
import { MAX_HZ, MIN_HZ } from '../decoder/signal'
import { DEFAULT_SETTINGS, updateSettings, useData, type DecoderSettings } from '../lib/store'
import { canShare, useDecoder, type Problem } from '../decoder/listen'

const PROBLEMS: Record<Problem, string> = {
  denied: "The microphone is blocked. Allow it for this site in your browser's settings.",
  missing: 'No microphone found.',
  unsupported: "The microphone couldn't be used in this browser.",
  noSound:
    'No sound was shared. Choose a tab and turn on the option to share its audio. This needs Chrome or Edge on a computer.',
  load: "The decoder couldn't load. Check your connection and try again.",
}

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  bar: { display: 'flex', alignItems: 'center', gap: '12px', height: '40px' },
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px' },
  push: { marginLeft: 'auto', display: 'flex', gap: '8px' },
  controls: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '20px', maxWidth: '440px', margin: '8px 0' },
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
  boxes: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' },
  box: { border: `1px solid ${tokens.colorNeutralStroke1}`, borderRadius: tokens.borderRadiusMedium },
  panel: { margin: '0 12px 12px' },
  muted: { color: tokens.colorNeutralForeground3 },
  output: {
    height: '200px',
    flexShrink: 0,
    overflowY: 'auto',
    padding: '16px',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    fontSize: tokens.fontSizeBase600,
    lineHeight: tokens.lineHeightBase600,
    fontWeight: tokens.fontWeightSemibold,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap',
  },
})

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
    hz,
    wpm,
    analyser,
    start,
    stop,
    clear,
  } = useDecoder(decoder)
  const shared = decoder.source === 'shared' && canShare
  const change = (patch: Partial<DecoderSettings>) => updateSettings({ decoder: { ...decoder, ...patch } })
  const output = useRef<HTMLDivElement>(null)

  useEffect(() => {
    output.current?.scrollTo(0, output.current.scrollHeight)
  }, [text, pending])

  const state = status !== 'listening' ? '' : hz ? `${Math.round(hz)} Hz${wpm ? `, ${wpm} WPM` : ''}` : 'Listening…'

  if (status === 'none' || status === 'loading') {
    const { model } = MODELS[decoder.mode]
    return (
      <div className={s.root} data-busy={status === 'loading' || undefined}>
        {status === 'none' ? (
          <DecoderModes
            mode={decoder.mode}
            problem={problem && PROBLEMS[problem]}
            onChange={(mode) => change({ mode })}
            onStart={() => load(decoder.mode)}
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

  return (
    <div className={s.root} data-busy>
      <div className={s.bar}>
        <Text as="h1" size={500} weight="semibold" style={{ margin: 0 }}>
          Decoder
        </Text>
        <div className={s.push}>
          <Button appearance="subtle" onClick={unload}>
            Mode: {MODELS[decoder.mode].name}
          </Button>
        </div>
      </div>
      {canShare && (
        <TabList
          selectedValue={shared ? 'shared' : 'microphone'}
          onTabSelect={(_, d) => {
            stop()
            change({ source: d.value as DecoderSettings['source'] })
          }}
          style={{ marginLeft: -10 }}
        >
          <Tab value="microphone">Microphone</Tab>
          <Tab value="shared">Browser tab</Tab>
        </TabList>
      )}
      <Text>
        {shared
          ? 'Decode sound from another tab, such as an online radio. Choose the tab when asked and make sure its audio is shared.'
          : 'Hold your device near the sound.'}{' '}
        {decoder.mode === 'fast'
          ? 'Letters appear as soon as they are sent.'
          : 'Letters appear after a second or two and are corrected for a few seconds more.'}
      </Text>
      <div className={s.row}>
        {status === 'idle' ? (
          <Button
            size="large"
            appearance="primary"
            icon={shared ? <TabDesktop20Regular /> : <Mic20Regular />}
            onClick={() => void start()}
          >
            {shared ? 'Choose a tab' : 'Start listening'}
          </Button>
        ) : (
          <Button size="large" icon={<Stop20Regular />} onClick={stop}>
            Stop
          </Button>
        )}
        <Text className={s.muted} role="status">
          {state}
        </Text>
        <div className={s.push}>
          <Button disabled={!text} onClick={() => void navigator.clipboard.writeText(text.trim())}>
            Copy
          </Button>
          <Button disabled={!text && !pending} onClick={clear}>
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
      <Waterfall analyser={analyser} hz={decoder.hz ?? hz} onPick={(hz) => change({ hz })} />
      <div ref={output} className={s.output} role="log" aria-label="Decoded text" tabIndex={0}>
        {text}
        <span className={s.muted}>{pending}</span>
      </div>
      <Accordion multiple collapsible defaultOpenItems={['settings']} className={s.boxes}>
        <AccordionItem value="settings" className={s.box}>
          <AccordionHeader as="h2" expandIconPosition="end">
            <Text weight="semibold">Settings</Text>
          </AccordionHeader>
          <AccordionPanel className={s.panel}>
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
                    ? 'Follows the strongest signal. Tap a signal in the picture above to stay on it.'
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
          </AccordionPanel>
        </AccordionItem>
        <AccordionItem value="advanced" className={s.box}>
          <AccordionHeader as="h2" expandIconPosition="end">
            <Text weight="semibold">Advanced</Text>
          </AccordionHeader>
          <AccordionPanel className={s.panel}>
            <DecoderDetails
              mode={decoder.mode}
              engine={engine}
              stats={stats}
              inputRate={inputRate}
              count={(text + pending).replaceAll(' ', '').length}
            />
          </AccordionPanel>
        </AccordionItem>
      </Accordion>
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

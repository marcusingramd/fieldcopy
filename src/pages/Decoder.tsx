import { useEffect, useRef } from 'react'
import { Button, Link, MessageBar, MessageBarBody, Text, makeStyles, tokens } from '@fluentui/react-components'
import { Dismiss24Regular, Mic20Regular, Stop20Regular } from '@fluentui/react-icons'
import { Waterfall } from '../components/Waterfall'
import { useDecoder, type Problem } from '../decoder/listen'
import { useKeydown } from '../lib/useKeydown'

const PROBLEMS: Record<Problem, string> = {
  denied: "The microphone is blocked. Allow it for this site in your browser's settings.",
  missing: 'No microphone found.',
  unsupported: "The microphone couldn't be used in this browser.",
  load: "The decoder couldn't load. Check your connection and try again.",
}

const useStyles = makeStyles({
  root: {
    minHeight: '100dvh',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    width: '100%',
    maxWidth: '720px',
    margin: '0 auto',
    padding: '12px 16px calc(16px + env(safe-area-inset-bottom))',
  },
  bar: { display: 'flex', alignItems: 'center', gap: '12px', height: '40px' },
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px' },
  push: { marginLeft: 'auto', display: 'flex', gap: '8px' },
  muted: { color: tokens.colorNeutralForeground3 },
  output: {
    height: '260px',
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

export function Decoder({ onExit }: { onExit: () => void }) {
  const s = useStyles()
  const { status, problem, text, pending, hz, analyser, start, stop, clear } = useDecoder()
  const output = useRef<HTMLDivElement>(null)

  useEffect(() => {
    output.current?.scrollTo(0, output.current.scrollHeight)
  }, [text, pending])

  useKeydown((e) => {
    if (e.key === 'Escape') onExit()
  })

  const state =
    status === 'loading' ? 'Loading…' : status === 'idle' ? '' : hz ? `Signal at ${Math.round(hz)} Hz` : 'Listening…'

  return (
    <div className={s.root}>
      <div className={s.bar}>
        <Button data-toolbar appearance="subtle" icon={<Dismiss24Regular />} aria-label="Exit" onClick={onExit} />
        <Text as="h1" size={500} weight="semibold" style={{ margin: 0 }}>
          Decoder
        </Text>
      </div>
      <Text>Hold your device near the sound. Text appears a few seconds after it is sent.</Text>
      <div className={s.row}>
        {status === 'idle' ? (
          <Button size="large" appearance="primary" icon={<Mic20Regular />} onClick={() => void start()}>
            Start listening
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
      {problem && (
        <MessageBar intent="error">
          <MessageBarBody style={{ whiteSpace: 'normal' }}>{PROBLEMS[problem]}</MessageBarBody>
        </MessageBar>
      )}
      <Waterfall analyser={analyser} />
      <div ref={output} className={s.output} role="log" aria-label="Decoded text" tabIndex={0}>
        {text}
        <span className={s.muted}>{pending}</span>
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

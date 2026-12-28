import { useEffect, useRef, type ReactNode } from 'react'
import { Button, Text, makeStyles, tokens } from '@fluentui/react-components'
import { Stats, type Stat } from './Stats'

const useStyles = makeStyles({
  root: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: '24px',
    width: '100%',
    maxWidth: '480px',
    margin: '0 auto',
    paddingTop: 'clamp(12px, 6vh, 64px)',
  },
  top: { display: 'grid', justifyItems: 'center', gap: '12px', textAlign: 'center' },
  heading: { margin: 0 },
  settings: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' },
  // Stays in reach on small screens.
  actions: {
    position: 'sticky',
    // Stays above the bottom navigation when there is one.
    bottom: 'var(--navHeight, 0px)',
    display: 'flex',
    justifyContent: 'center',
    gap: '8px',
    padding: '12px 0',
    backgroundColor: tokens.colorNeutralBackground1,
    zIndex: 1,
  },
})

interface Props {
  title: string
  text: ReactNode
  /** Choices such as words or callsigns. */
  options?: ReactNode
  stats?: Stat[]
  /** Speed settings, if any apply. */
  settings?: ReactNode
  /** Buttons beside Start. */
  extra?: ReactNode
  startLabel?: string
  onStart: () => void
}

/** Shown before an activity: scores so far, then the speed settings. */
export function StartScreen({ title, text, options, stats, settings, extra, startLabel = 'Start', onStart }: Props) {
  const s = useStyles()
  const button = useRef<HTMLButtonElement>(null)
  // Enter starts straight away.
  useEffect(() => button.current?.focus({ preventScroll: true }), [])
  return (
    <div className={s.root}>
      <div className={s.top}>
        <Text as="h1" size={700} weight="bold" className={s.heading}>
          {title}
        </Text>
        {options}
        <Text align="center">{text}</Text>
      </div>
      {stats && <Stats items={stats} compact />}
      {settings && <div className={s.settings}>{settings}</div>}
      <div className={s.actions}>
        {extra}
        <Button ref={button} size="large" appearance="primary" onClick={onStart}>
          {startLabel}
        </Button>
      </div>
    </div>
  )
}

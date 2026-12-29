import { useEffect, useRef, useState } from 'react'
import { MessageBar, MessageBarBody, makeStyles, tokens } from '@fluentui/react-components'
import { useData } from '../lib/store'

const SHOWN_FOR = 5000

const useStyles = makeStyles({
  root: {
    position: 'fixed',
    top: '64px',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: 1000,
    width: 'max-content',
    maxWidth: 'calc(100vw - 32px)',
    borderRadius: tokens.borderRadiusMedium,
    boxShadow: tokens.shadow16,
    backgroundColor: tokens.colorNeutralBackground1,
    pointerEvents: 'none',
  },
})

/** Appears for a few seconds when silent mode is turned on. */
export function SilentBanner() {
  const s = useStyles()
  const { silent } = useData().settings
  const [shown, setShown] = useState(false)
  const previous = useRef(silent)

  useEffect(() => {
    const turnedOn = silent && !previous.current
    previous.current = silent
    setShown(turnedOn)
    if (!turnedOn) return
    const timer = setTimeout(() => setShown(false), SHOWN_FOR)
    return () => clearTimeout(timer)
  }, [silent])

  return (
    <div className={s.root} role="status">
      {shown && (
        <MessageBar layout="singleline">
          <MessageBarBody style={{ whiteSpace: 'normal', paddingBlock: 6, paddingRight: 12 }}>
            Silent mode is on. Answers won't count towards mastery or best scores.
          </MessageBarBody>
        </MessageBar>
      )}
    </div>
  )
}

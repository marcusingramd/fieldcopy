import { useEffect, useRef, useState } from 'react'
import { color, makeStyles, shape } from '../ui'
import { useData } from '../lib/store'

const SHOWN_FOR = 5000

const useStyles = makeStyles({
  root: {
    position: 'fixed',
    bottom: 'calc(var(--navHeight, 0px) + 16px)',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: 1000,
    width: 'max-content',
    maxWidth: 'min(560px, calc(100vw - 32px))',
    padding: '14px 16px',
    borderRadius: shape.extraSmall,
    boxShadow: '0 1px 3px rgb(0 0 0 / 30%), 0 4px 8px 3px rgb(0 0 0 / 15%)',
    backgroundColor: color.inverseSurface,
    color: color.inverseOnSurface,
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
    <div role="status">
      {shown && <div className={s.root}>Silent mode is on. Answers won't count towards mastery or best scores.</div>}
    </div>
  )
}

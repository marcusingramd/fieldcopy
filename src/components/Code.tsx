import { makeStyles, mergeClasses } from '@fluentui/react-components'
import { MORSE } from '../lib/morse'

const useStyles = makeStyles({
  root: { display: 'inline-flex', alignItems: 'center', gap: '0.5em' },
  mark: { height: '0.5em', width: '0.5em', flexShrink: 0, borderRadius: '0.25em', backgroundColor: 'currentColor' },
  dah: { width: '1.5em' },
})

/** The dits and dahs of a character or a signal. Sized by font-size. */
export function Code({ className, ...props }: ({ char: string } | { code: string }) & { className?: string }) {
  const s = useStyles()
  const code = 'code' in props ? props.code : MORSE[props.char]
  return (
    <span
      className={mergeClasses(s.root, className)}
      role="img"
      aria-label={[...code].map((c) => (c === '-' ? 'dah' : 'dit')).join(' ')}
    >
      {[...code].map((c, i) => (
        <span key={i} className={mergeClasses(s.mark, c === '-' && s.dah)} />
      ))}
    </span>
  )
}

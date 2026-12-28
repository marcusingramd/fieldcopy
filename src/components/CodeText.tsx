import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { signals } from '../lib/morse'
import { Code } from './Code'

const useStyles = makeStyles({
  code: { fontFamily: tokens.fontFamilyMonospace, fontWeight: tokens.fontWeightMedium },
  joined: { textDecorationLine: 'overline', textDecorationThickness: '0.08em' },
  signal: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75em 1.75em' },
})

/** A code's letters. A line above means they are sent as one signal. */
export function CodeText({ id }: { id: string }) {
  const s = useStyles()
  const joined = id.startsWith('<')
  return <span className={mergeClasses(s.code, joined && s.joined)}>{joined ? id.slice(1, -1) : id}</span>
}

/** A whole word's signals. Sized by font-size. */
export function Signal({ text, className }: { text: string; className?: string }) {
  const s = useStyles()
  return (
    <span className={mergeClasses(s.signal, className)}>
      {signals(text).map((code, i) => (
        <Code key={i} code={code} />
      ))}
    </span>
  )
}

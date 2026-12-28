import { Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { ALL_CODES, findProsign } from '../lib/codes'
import { decodeAny } from '../lib/morse'
import { Code } from './Code'
import { CodeText } from './CodeText'

/** What was keyed freely: text, a prosign's id, or a signal that means nothing. */
export type KeyedItem = { char: string } | { prosign: string } | { unknown: string }

export function readKeyed(code: string): KeyedItem {
  // First, because BT is the same signal as an equals sign.
  const prosign = findProsign(code)
  const char = decodeAny(code)
  return prosign ? { prosign: prosign.id } : char ? { char } : { unknown: code }
}

/** For copying. Signals that mean nothing are left out. */
export const keyedToText = (items: KeyedItem[]) =>
  items
    .map((item) => ('char' in item ? item.char : 'prosign' in item ? item.prosign : ''))
    .join('')
    .trim()

const useStyles = makeStyles({
  item: { margin: '0 0.2em' },
  prosign: { color: tokens.colorBrandForeground1 },
  unknown: { fontSize: '16px', verticalAlign: 'middle' },
  wrong: { color: tokens.colorPaletteRedForeground1 },
})

export function KeyedText({ items }: { items: KeyedItem[] }) {
  const s = useStyles()
  return items.map((item, i) =>
    'char' in item ? (
      item.char
    ) : (
      <span key={i} className={s.item}>
        {'prosign' in item ? (
          <span className={s.prosign}>
            <CodeText id={item.prosign} />
          </span>
        ) : (
          <Code code={item.unknown} className={mergeClasses(s.unknown, s.wrong)} />
        )}
      </span>
    ),
  )
}

/** What the last signal was, if it was not a plain character. */
export function KeyedNote({ items }: { items: KeyedItem[] }) {
  const s = useStyles()
  // Whether or not a space followed.
  const latest = items.findLast((x) => !('char' in x && x.char === ' '))
  if (!latest || 'char' in latest) return null
  if ('unknown' in latest) return <Text className={s.wrong}>Not a character or prosign</Text>
  return (
    <Text>
      Prosign <CodeText id={latest.prosign} />: {ALL_CODES.find((c) => c.id === latest.prosign)?.meaning}
    </Text>
  )
}

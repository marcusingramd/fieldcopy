import { color, makeStyles, mergeClasses, shape } from '../ui'

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px', margin: 0, width: '100%' },
  stat: {
    display: 'flex',
    flexDirection: 'column-reverse',
    justifyContent: 'flex-end',
    padding: '12px 16px',
    borderRadius: shape.large,
    backgroundColor: color.secondaryContainer,
    color: color.onSecondaryContainer,
    '& dd': {
      margin: 0,
      fontSize: '28px',
      lineHeight: '36px',
      fontWeight: 600,
      fontVariantNumeric: 'tabular-nums',
    },
  },
  close: { '@media (max-width: 599px)': { gap: '8px' } },
  compact: {
    '@media (min-width: 360px) and (max-width: 599px)': { paddingLeft: '8px', paddingRight: '8px' },
    '@media (max-width: 359px)': { paddingLeft: '4px', paddingRight: '4px' },
    '@media (max-width: 599px)': {
      paddingTop: '10px',
      paddingBottom: '10px',
      '& dt': { fontSize: '12px', lineHeight: '16px' },
      '& dd': { fontSize: '24px', lineHeight: '32px' },
    },
  },
})

export interface Stat {
  label: string
  value: string | number
}

interface Props {
  items: Stat[]
  /** Tighter on phones, where three share a row. */
  compact?: boolean
  className?: string
}

export function Stats({ items, compact, className }: Props) {
  const s = useStyles()
  return (
    <dl className={mergeClasses(s.root, compact && s.close, className)}>
      {items.map((x) => (
        <div key={x.label} className={mergeClasses(s.stat, compact && s.compact)}>
          <dt>{x.label}</dt>
          <dd>{x.value}</dd>
        </div>
      ))}
    </dl>
  )
}

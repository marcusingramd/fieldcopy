import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components'

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px', margin: 0, width: '100%' },
  stat: {
    display: 'flex',
    flexDirection: 'column-reverse',
    justifyContent: 'flex-end',
    padding: '12px 16px',
    borderRadius: tokens.borderRadiusLarge,
    backgroundColor: tokens.colorNeutralBackground2,
    '& dt': { color: tokens.colorNeutralForeground3 },
    '& dd': {
      margin: 0,
      fontSize: tokens.fontSizeHero700,
      lineHeight: tokens.lineHeightHero700,
      fontWeight: tokens.fontWeightSemibold,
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
      '& dt': { fontSize: tokens.fontSizeBase200, lineHeight: tokens.lineHeightBase200 },
      '& dd': { fontSize: tokens.fontSizeBase600, lineHeight: tokens.lineHeightBase600 },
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

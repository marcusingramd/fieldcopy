import { Text, makeStyles, tokens } from '@fluentui/react-components'
import { ChevronRight20Regular } from '@fluentui/react-icons'

export interface Activity {
  href: string
  name: string
  text: string
  detail?: string
}

export const FALLING: Activity = {
  href: '#falling',
  name: 'Falling signals',
  text: 'Signals drop from the top of the screen. Enter each character before it lands. The pace rises as you score.',
}

const useStyles = makeStyles({
  list: { listStyleType: 'none', margin: 0, padding: 0, borderTop: `1px solid ${tokens.colorNeutralStroke2}` },
  link: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
    padding: '16px 0',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    color: 'inherit',
    textDecorationLine: 'none',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  body: { flex: 1, display: 'grid', gap: '4px' },
  muted: { color: tokens.colorNeutralForeground3 },
})

export function Activities({ items }: { items: Activity[] }) {
  const s = useStyles()
  return (
    <ul className={s.list}>
      {items.map((a) => (
        <li key={a.href}>
          <a href={a.href} className={s.link}>
            <span className={s.body}>
              <Text size={400} weight="semibold">
                {a.name}
              </Text>
              <Text className={s.muted}>{a.text}</Text>
            </span>
            {a.detail && <Text className={s.muted}>{a.detail}</Text>}
            <ChevronRight20Regular />
          </a>
        </li>
      ))}
    </ul>
  )
}

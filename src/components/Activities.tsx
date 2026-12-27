import type { ReactNode } from 'react'
import { Text, makeStyles, tokens } from '@fluentui/react-components'
import { ChevronRight20Regular } from '@fluentui/react-icons'
import { FallingThumb, KeyingThumb, WordsThumb } from './Thumbs'

export interface Activity {
  href: string
  name: string
  text: string
  detail?: string
  thumb: ReactNode
}

export const FALLING: Activity = {
  href: '#falling',
  name: 'Falling signals',
  text: 'Signals drop from the top of the screen. Enter each character before it lands. The pace rises as you score.',
  thumb: <FallingThumb />,
}

export const WORDS: Activity = {
  href: '#words',
  name: 'Word copy',
  text: 'Copy whole words, then callsigns, using only the characters you have met. Ten to a round.',
  thumb: <WordsThumb />,
}

export const KEYING: Activity = {
  href: '#keying',
  name: 'Keying',
  text: 'Send Morse with a straight key or paddles, using the keys you choose. Practice characters, words or freely.',
  thumb: <KeyingThumb />,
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
            {a.thumb}
            <span className={s.body}>
              <Text size={400} weight="semibold">
                {a.name}
              </Text>
              <Text className={s.muted}>{a.text}</Text>
              {a.detail && <Text weight="semibold">{a.detail}</Text>}
            </span>
            <ChevronRight20Regular />
          </a>
        </li>
      ))}
    </ul>
  )
}

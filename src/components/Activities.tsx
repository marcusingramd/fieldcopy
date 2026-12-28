import type { ReactNode } from 'react'
import { Text, makeStyles, tokens } from '@fluentui/react-components'
import { ChevronRight20Regular } from '@fluentui/react-icons'
import { DecoderThumb, FallingThumb, KeyingThumb, ProsignsThumb, SpeedThumb, WordsThumb } from './Thumbs'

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
  text: 'Type each character or word before its signal reaches the bottom. It gets faster as you go.',
  thumb: <FallingThumb />,
}

export const WORDS: Activity = {
  href: '#words',
  name: 'Word copy',
  text: 'Listen to a word or callsign and type what you hear. It only uses characters you have already learned.',
  thumb: <WordsThumb />,
}

export const SPEED: Activity = {
  href: '#speed',
  name: 'Speed',
  text: 'Copy words that speed up as you get them right, and find out how fast you can copy.',
  thumb: <SpeedThumb />,
}

export const DECODER: Activity = {
  href: '#decoder',
  name: 'Decoder',
  text: 'Listen to Morse code from your microphone or another browser tab and turn it into text.',
  thumb: <DecoderThumb />,
}

export const KEYING: Activity = {
  href: '#keying',
  name: 'Keying',
  text: 'Practice sending Morse with a straight key or paddles. You can choose which keys to use.',
  thumb: <KeyingThumb />,
}

export const PROSIGNS: Activity = {
  href: '#prosigns',
  name: 'Prosigns',
  text: 'Learn the prosigns, Q-codes and abbreviations used on amateur radio, and what they mean.',
  thumb: <ProsignsThumb />,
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

import type { ReactNode } from 'react'
import { Icon, Text, color, makeStyles, mergeClasses } from '../ui'
import {
  ContactsThumb,
  DecoderThumb,
  FallingThumb,
  KeyerThumb,
  KeyingThumb,
  LogbookThumb,
  ShackThumb,
  SpeedThumb,
  WordsThumb,
} from './Thumbs'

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
  text: 'Type each character before its signal reaches the bottom. It gets faster as you go.',
  thumb: <FallingThumb />,
}

export const WORDS: Activity = {
  href: '#words',
  name: 'Word copy',
  text: 'Listen to a word or callsign and type what you hear.',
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

export const KEYER: Activity = {
  href: '#keyer',
  name: 'Keyer',
  text: 'Send Morse with a key and see it as text, or type text and hear it sent in Morse.',
  thumb: <KeyerThumb />,
}

export const SHACK: Activity = {
  href: '#shack',
  name: 'Shack',
  text: 'See who is on the air, where it is day and night, and how the sun is affecting radio.',
  thumb: <ShackThumb />,
}

export const LOGBOOK: Activity = {
  href: '#logbook',
  name: 'Logbook',
  text: 'Log your contacts, at home or from a park or summit, and export them as ADIF.',
  thumb: <LogbookThumb />,
}

export const CONTACTS: Activity = {
  href: '#contacts',
  name: 'Contacts',
  text: 'Talk to made-up stations with your key: a first contact, a contest, or several calling at once.',
  thumb: <ContactsThumb />,
}

export const KEYING: Activity = {
  href: '#keying',
  name: 'Keying',
  text: 'Practice sending Morse with a straight key or paddles. You can choose which keys to use.',
  thumb: <KeyingThumb />,
}

const useStyles = makeStyles({
  link: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
    padding: '16px',
    textDecorationLine: 'none',
    ':focus-visible': { outlineOffset: '-3px' },
  },
  body: { flex: 1, display: 'grid', gap: '4px' },
  muted: { color: color.onSurfaceVariant },
})

export function Activities({ items }: { items: Activity[] }) {
  const s = useStyles()
  return (
    <ul className="list">
      {items.map((a) => (
        <li key={a.href}>
          <a href={a.href} className={mergeClasses('item state', s.link)}>
            {a.thumb}
            <span className={s.body}>
              <Text type="title-medium">{a.name}</Text>
              <Text className={s.muted}>{a.text}</Text>
              {a.detail && <Text type="title-small">{a.detail}</Text>}
            </span>
            <Icon name="chevron_right" className={s.muted} />
          </a>
        </li>
      ))}
    </ul>
  )
}

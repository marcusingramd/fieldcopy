import type { KeyboardEvent, PointerEvent } from 'react'
import { Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import type { Contact } from '../lib/keyer'
import { useData } from '../lib/store'

const useStyles = makeStyles({
  pads: { display: 'flex', gap: '12px' },
  pad: {
    flex: 1,
    height: '128px',
    '@media (max-height: 700px)': { height: '88px' },
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px',
    borderRadius: tokens.borderRadiusXLarge,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    backgroundColor: tokens.colorNeutralBackground2,
    cursor: 'pointer',
    touchAction: 'none',
    userSelect: 'none',
    WebkitUserSelect: 'none',
    WebkitTouchCallout: 'none',
  },
  pressed: { backgroundColor: tokens.colorBrandBackground, color: tokens.colorNeutralForegroundOnBrand },
})

interface Props {
  down: Contact[]
  onPress: (contact: Contact) => void
  onRelease: (contact: Contact) => void
}

/** The key or paddles on screen, showing which keys work them. */
export function KeyPads({ down, onPress, onRelease }: Props) {
  const s = useStyles()
  const { keying } = useData().settings
  const pad = (contact: Contact, name: string) => (
    <div
      key={contact}
      role="button"
      aria-label={name}
      className={mergeClasses(s.pad, down.includes(contact) && s.pressed)}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        onPress(contact)
      }}
      onPointerUp={() => onRelease(contact)}
      onPointerCancel={() => onRelease(contact)}
      tabIndex={0}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== ' ' && e.key !== 'Enter') return
        e.preventDefault()
        // The keys that work the pads from anywhere would press them too.
        e.nativeEvent.stopImmediatePropagation()
        if (!e.repeat) onPress(contact)
      }}
      onKeyUp={(e: KeyboardEvent) => (e.key === ' ' || e.key === 'Enter') && onRelease(contact)}
      onBlur={() => down.includes(contact) && onRelease(contact)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Text size={500} weight="semibold">
        {name}
      </Text>
      <Text size={200}>{keying[contact].label}</Text>
    </div>
  )
  return (
    <div className={s.pads}>
      {keying.type === 'straight' ? pad('straight', 'Key') : [pad('dit', 'Dit'), pad('dah', 'Dah')]}
    </div>
  )
}

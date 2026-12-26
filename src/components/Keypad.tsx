import { Button, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { ALL_CHARS } from '../lib/morse'

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: '8px',
    width: '100%',
    maxWidth: '560px',
    margin: '0 auto',
  },
  key: {
    minWidth: 0,
    width: '48px',
    height: '48px',
    padding: 0,
    fontSize: tokens.fontSizeBase500,
    touchAction: 'manipulation',
  },
  // Ten to a row on phones, so a full set fits under the play area.
  dense: { '@media (max-width: 599px)': { gap: '6px 4px' } },
  denseKey: { '@media (max-width: 599px)': { width: 'calc((100% - 36px) / 10)', height: '42px' } },
})

interface Props {
  chars: string[]
  disabled?: boolean
  hidden?: boolean
  onPress: (char: string) => void
}

export function Keypad({ chars, disabled, hidden, onPress }: Props) {
  const s = useStyles()
  const dense = chars.length > 14
  return (
    <div className={mergeClasses(s.root, dense && s.dense)} style={{ visibility: hidden ? 'hidden' : undefined }}>
      {ALL_CHARS.filter((c) => chars.includes(c)).map((c) => (
        <Button
          key={c}
          className={mergeClasses(s.key, dense && s.denseKey)}
          disabledFocusable={disabled}
          onClick={() => onPress(c)}
        >
          {c}
        </Button>
      ))}
    </div>
  )
}

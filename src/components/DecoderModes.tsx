import { useEffect, useState } from 'react'
import {
  Menu,
  MenuButton,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  Radio,
  RadioGroup,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components'
import { MODELS, toDownload } from '../decoder/models'
import { canShare } from '../decoder/listen'
import type { DecoderMode } from '../lib/store'
import { StartScreen } from './StartScreen'

const MODES: DecoderMode[] = ['fast', 'accurate', 'conversation']

const useStyles = makeStyles({
  group: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' },
  card: {
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    padding: '8px 12px 8px 4px',
  },
  selected: { border: `1px solid ${tokens.colorBrandStroke1}`, backgroundColor: tokens.colorBrandBackground2 },
  label: { display: 'grid', gap: '4px' },
  muted: { color: tokens.colorNeutralForeground3 },
})

interface Props {
  mode: DecoderMode
  problem: string | null
  onChange: (mode: DecoderMode) => void
  onStart: () => void
}

/** Megabytes each mode still has to download, once known. */
function useSizes() {
  const [sizes, setSizes] = useState<Record<DecoderMode, number> | null>(null)
  useEffect(() => {
    let active = true
    void Promise.all(MODES.map(toDownload)).then(
      ([fast, accurate, conversation]) => active && setSizes({ fast, accurate, conversation }),
    )
    return () => {
      active = false
    }
  }, [])
  return sizes
}

function ModeList({ mode, onChange }: Pick<Props, 'mode' | 'onChange'>) {
  const s = useStyles()
  const sizes = useSizes()
  return (
    <MenuList
      checkedValues={{ mode: [mode] }}
      onCheckedValueChange={(_, d) => {
        const chosen = d.checkedItems[0] as DecoderMode
        if (chosen !== mode) onChange(chosen)
      }}
    >
      {MODES.map((id) => (
        <MenuItemRadio key={id} name="mode" value={id}>
          <span className={s.label}>
            <Text weight="semibold">{MODELS[id].name}</Text>
            <Text size={200} className={s.muted}>
              {MODELS[id].text}
              {!!sizes?.[id] && ` ${sizes[id]} MB to download.`}
            </Text>
          </span>
        </MenuItemRadio>
      ))}
    </MenuList>
  )
}

/** Changes the mode from the corner of the decoder. */
export function ModeMenu({ mode, onChange }: Pick<Props, 'mode' | 'onChange'>) {
  return (
    <Menu positioning="below-end">
      <MenuTrigger disableButtonEnhancement>
        <MenuButton appearance="subtle" style={{ marginRight: -12 }}>
          Mode: {MODELS[mode].name}
        </MenuButton>
      </MenuTrigger>
      <MenuPopover style={{ maxWidth: 'min(360px, calc(100vw - 32px))' }}>
        <ModeList mode={mode} onChange={onChange} />
      </MenuPopover>
    </Menu>
  )
}

/** Shown the first time: which model to use and how much it has to download. */
export function DecoderModes({ mode, problem, onChange, onStart }: Props) {
  const s = useStyles()
  const sizes = useSizes()
  return (
    <StartScreen
      title="Decoder"
      text={`Turns Morse code from your microphone${canShare ? ' or another tab' : ''} into text.`}
      settings={
        <>
          {problem && (
            <MessageBar intent="error">
              <MessageBarBody style={{ whiteSpace: 'normal' }}>{problem}</MessageBarBody>
            </MessageBar>
          )}
          <RadioGroup
            aria-label="Decoder mode"
            className={s.group}
            value={mode}
            onChange={(_, d) => onChange(d.value as DecoderMode)}
          >
            {MODES.map((id) => (
              <div key={id} className={`${s.card} ${id === mode ? s.selected : ''}`}>
                <Radio
                  value={id}
                  label={
                    <span className={s.label}>
                      <Text weight="semibold">{MODELS[id].name}</Text>
                      <Text>{MODELS[id].text}</Text>
                      <Text size={200} className={s.muted}>
                        {MODELS[id].model} model
                        {sizes && (sizes[id] ? `, ${sizes[id]} MB to download` : ', downloaded')}
                      </Text>
                    </span>
                  }
                />
              </div>
            ))}
          </RadioGroup>
        </>
      }
      startLabel={sizes?.[mode] ? 'Download' : 'Open'}
      onStart={onStart}
    />
  )
}

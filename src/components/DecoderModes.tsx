import { useEffect, useState } from 'react'
import { ChoiceMenu, Message, Radio, Text, color, makeStyles, mergeClasses, shape } from '../ui'
import { platform } from '#platform'
import { MODELS } from '../decoder/models'
import type { DecoderMode } from '../lib/store'
import { StartScreen } from './StartScreen'

const MODES: DecoderMode[] = ['fast', 'accurate', 'conversation']

const useStyles = makeStyles({
  group: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' },
  card: { padding: '12px 16px', borderRadius: shape.large, backgroundColor: color.surfaceContainer },
  selected: { backgroundColor: color.secondaryContainer, color: color.onSecondaryContainer },
  label: { display: 'grid', gap: '4px' },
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
    void Promise.all(MODES.map(platform.toDownload)).then(
      ([fast, accurate, conversation]) => active && setSizes({ fast, accurate, conversation }),
    )
    return () => {
      active = false
    }
  }, [])
  return sizes
}

/** Changes the mode from the corner of the decoder. */
export function ModeMenu({ mode, onChange }: Pick<Props, 'mode' | 'onChange'>) {
  const s = useStyles()
  const sizes = useSizes()
  return (
    <ChoiceMenu
      label={`Mode: ${MODELS[mode].name}`}
      value={mode}
      onChange={(id) => onChange(id as DecoderMode)}
      options={MODES.map((id) => ({
        value: id,
        content: (
          <span className={s.label}>
            <Text type="title-small">{MODELS[id].name}</Text>
            <Text type="body-small">
              {MODELS[id].text}
              {platform.slowModes?.().includes(id) && ' Too slow on this device.'}
              {!!sizes?.[id] && ` ${sizes[id]}\u00a0MB to download.`}
            </Text>
          </span>
        ),
      }))}
    />
  )
}

/** Shown the first time: which model to use and how much it has to download. */
export function DecoderModes({ mode, problem, onChange, onStart }: Props) {
  const s = useStyles()
  const sizes = useSizes()
  return (
    <StartScreen
      title="Decoder"
      text={`Turns Morse code from your microphone${platform.shared ? ' or another tab' : ''} into text.`}
      settings={
        <>
          {problem && <Message tone="error">{problem}</Message>}
          <div role="radiogroup" aria-label="Decoder mode" className={s.group}>
            {MODES.map((id) => (
              <Radio
                key={id}
                name="mode"
                checked={id === mode}
                onChange={() => onChange(id)}
                className={mergeClasses('state', s.card, id === mode && s.selected)}
              >
                <span className={s.label}>
                  <Text type="title-medium">{MODELS[id].name}</Text>
                  <Text>{MODELS[id].text}</Text>
                  <Text type="body-small">
                    {MODELS[id].model} model
                    {sizes && (sizes[id] ? `, ${sizes[id]}\u00a0MB to download` : ', downloaded')}
                  </Text>
                </span>
              </Radio>
            ))}
          </div>
        </>
      }
      startLabel={sizes?.[mode] ? 'Download' : 'Open'}
      onStart={onStart}
    />
  )
}

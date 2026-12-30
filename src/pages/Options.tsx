import { useEffect, useRef, useState } from 'react'
import {
  Button,
  ButtonGroup,
  Confirm,
  Icon,
  Message,
  Radio,
  Select,
  Switch,
  Text,
  color,
  makeStyles,
  shape,
} from '../ui'
import { play, stop } from '../lib/audio'
import { COLORS, type Color } from '../ui/theme'
import { TONES, type ToneType } from '../lib/tone'
import { KeyingSettings } from '../components/KeyingSettings'
import { SpeedSettings } from '../components/SpeedSettings'
import { ValueSlider } from '../components/ValueSlider'
import { setSilent } from '../components/SilentToggle'
import { markBackedUp, promptInstall, useDevice } from '../lib/device'
import { backup, restore } from '../log/backup'
import { DEFAULT_SETTINGS, resetProgress, updateProgress, updateSettings, useData, type Settings } from '../lib/store'

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px', maxWidth: '600px', margin: '0 auto' },
  section: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '16px',
    padding: '24px',
    borderRadius: shape.extraLarge,
    backgroundColor: color.surfaceContainer,
    '@media (max-width: 599px)': { padding: '20px 16px' },
  },
  swatches: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
  swatch: {
    appearance: 'none',
    display: 'grid',
    width: '48px',
    height: '48px',
    padding: 0,
    border: 0,
    borderRadius: '24px',
    color: '#fff',
    placeItems: 'center',
    cursor: 'pointer',
    transition: 'border-radius 200ms',
    '&[aria-checked="true"]': { borderRadius: '16px' },
  },
  buttons: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
})

const SLIDERS = [
  { key: 'pitch', label: 'Pitch', unit: 'Hz', min: 300, max: 1000, step: 10 },
  { key: 'volume', label: 'Volume', unit: '%', min: 0, max: 100, step: 5 },
] as const

const { tone, silent, wpm, effectiveWpm, pitch, volume } = DEFAULT_SETTINGS
const DEFAULT_SOUND = { tone, silent, wpm, effectiveWpm, pitch, volume }

export function Options() {
  const s = useStyles()
  const { settings, progress } = useData()
  const isDefault = Object.entries(DEFAULT_SOUND).every(([key, value]) => settings[key as keyof Settings] === value)
  const { install } = useDevice()
  const file = useRef<HTMLInputElement>(null)
  const [asking, setAsking] = useState(false)
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => stop, [])

  const onFile = async (f: File | undefined) => {
    if (!f) return
    try {
      await restore(await f.text())
      markBackedUp()
      setMessage({ tone: 'success', text: 'Backup imported' })
    } catch {
      setMessage({ tone: 'error', text: 'Not a valid backup file' })
    }
  }

  return (
    <div className={s.root}>
      <section className={s.section}>
        <Text as="h2" type="title-large">
          Sound
        </Text>
        <Switch label="Silent mode" checked={settings.silent} onChange={setSilent} />
        <Select
          label="Tone"
          hint={TONES[settings.tone].text}
          value={settings.tone}
          onChange={(value) => {
            const tone = value as ToneType
            updateSettings({ tone })
            play('R', { ...settings, tone })
          }}
          options={Object.entries(TONES).map(([value, { name }]) => ({ value, label: name }))}
        />
        <SpeedSettings />
        {SLIDERS.map(({ key, ...range }) => (
          <ValueSlider
            key={key}
            {...range}
            value={settings[key]}
            onChange={(value) => updateSettings({ [key]: value })}
          />
        ))}
        <div className={s.buttons}>
          {!settings.silent && (
            <Button icon="play_arrow_fill" onClick={() => play('PARIS PARIS', settings)}>
              Test
            </Button>
          )}
          <Button
            idle={isDefault}
            onClick={() => {
              stop()
              updateSettings(DEFAULT_SOUND)
            }}
          >
            Reset to default
          </Button>
        </div>
      </section>

      <section className={s.section}>
        <Text as="h2" type="title-large">
          Experience
        </Text>
        <div role="radiogroup" aria-label="Experience">
          {(
            [
              ['new', 'New to Morse code'],
              ['alphabet', 'I know the alphabet'],
            ] as const
          ).map(([id, label]) => (
            <Radio
              key={id}
              name="experience"
              checked={progress.experience === id}
              onChange={() => updateProgress((p) => ({ ...p, experience: id }))}
            >
              <Text type="body-large">{label}</Text>
            </Radio>
          ))}
          <div className="hint">
            If you're new, Practice only uses characters you have met. If you know the alphabet, all levels are open.
          </div>
        </div>
      </section>

      <section className={s.section}>
        <Text as="h2" type="title-large">
          Keying
        </Text>
        <KeyingSettings />
      </section>

      <section className={s.section}>
        <Text as="h2" type="title-large">
          Theme
        </Text>
        <ButtonGroup
          label="Theme"
          fill
          value={settings.theme}
          onChange={(theme) => updateSettings({ theme })}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
        <Text type="body-large">Color: {COLORS[settings.color].name}</Text>
        <div className={s.swatches} role="radiogroup" aria-label="Color">
          {Object.entries(COLORS).map(([id, { name, swatch }]) => (
            <button
              key={id}
              type="button"
              role="radio"
              className={`state ${s.swatch}`}
              style={{ backgroundColor: swatch }}
              aria-checked={id === settings.color}
              aria-label={name}
              title={name}
              onClick={() => updateSettings({ color: id as Color })}
            >
              {id === settings.color && <Icon name="check" />}
            </button>
          ))}
        </div>
      </section>

      <section className={s.section}>
        <Text as="h2" type="title-large">
          Progress
        </Text>
        <Text>Stored only on this device.</Text>
        <div className={s.buttons}>
          <Button onClick={() => void backup()}>Export backup</Button>
          <Button onClick={() => file.current?.click()}>Import backup</Button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              void onFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <Button onClick={() => setAsking(true)}>Reset progress</Button>
          <Confirm
            open={asking}
            title="Reset progress?"
            action="Reset"
            onClose={() => setAsking(false)}
            onConfirm={() => {
              resetProgress()
              markBackedUp()
              setMessage({ tone: 'success', text: 'Progress reset' })
            }}
          >
            This deletes your levels, mastery and scores. Your settings are kept. You can't undo this.
          </Confirm>
        </div>
        {message && <Message tone={message.tone}>{message.text}</Message>}
      </section>

      {install && (
        <section className={s.section}>
          <Text as="h2" type="title-large">
            App
          </Text>
          {install === 'ios' ? (
            <Text>To install, tap Share, then Add to Home Screen.</Text>
          ) : (
            <div>
              <Button onClick={() => void promptInstall()}>Install</Button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

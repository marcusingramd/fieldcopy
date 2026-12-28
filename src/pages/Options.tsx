import { useEffect, useRef, useState } from 'react'
import {
  Button,
  ColorSwatch,
  Field,
  Select,
  SwatchPicker,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  DialogTrigger,
  MessageBar,
  MessageBarBody,
  Radio,
  RadioGroup,
  Switch,
  Text,
  makeStyles,
} from '@fluentui/react-components'
import { Play20Regular } from '@fluentui/react-icons'
import { play, stop } from '../lib/audio'
import { COLORS, type Color } from '../lib/themes'
import { TONES, type ToneType } from '../lib/tone'
import { IOS_INSTALL } from '../components/Notice'
import { KeyingSettings } from '../components/KeyingSettings'
import { SpeedSettings } from '../components/SpeedSettings'
import { ValueSlider } from '../components/ValueSlider'
import { setSilent } from '../components/SilentToggle'
import { backup, markBackedUp, promptInstall, useDevice } from '../lib/device'
import {
  DEFAULT_SETTINGS,
  importData,
  resetProgress,
  updateProgress,
  updateSettings,
  useData,
  type Experience,
  type Settings,
} from '../lib/store'

const useStyles = makeStyles({
  section: { marginBottom: '40px', display: 'grid', gap: '16px', maxWidth: '440px' },
  heading: { margin: 0 },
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
  const [message, setMessage] = useState<{ intent: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => stop, [])

  const onFile = async (f: File | undefined) => {
    if (!f) return
    try {
      importData(await f.text())
      markBackedUp()
      setMessage({ intent: 'success', text: 'Backup imported' })
    } catch {
      setMessage({ intent: 'error', text: 'Not a valid backup file' })
    }
  }

  return (
    <>
      <section className={s.section}>
        <Text as="h2" size={500} weight="semibold" className={s.heading}>
          Sound
        </Text>
        <Switch
          label="Silent mode"
          checked={settings.silent}
          onChange={(_, d) => setSilent(d.checked)}
          style={{ marginLeft: -8 }}
        />
        <Field label="Tone" hint={TONES[settings.tone].text}>
          <Select
            value={settings.tone}
            onChange={(_, d) => {
              const tone = d.value as ToneType
              updateSettings({ tone })
              play('R', { ...settings, tone })
            }}
          >
            {Object.entries(TONES).map(([id, { name }]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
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
            <Button icon={<Play20Regular />} onClick={() => play('PARIS PARIS', settings)}>
              Test
            </Button>
          )}
          <Button
            disabledFocusable={isDefault}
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
        <Text as="h2" size={500} weight="semibold" className={s.heading}>
          Experience
        </Text>
        <Field hint="Knowing the alphabet opens all levels and uses every letter in the activities.">
          <RadioGroup
            aria-label="Experience"
            value={progress.experience ?? ''}
            onChange={(_, d) => updateProgress((p) => ({ ...p, experience: d.value as Experience }))}
            style={{ marginLeft: -8 }}
          >
            <Radio value="new" label="New to Morse code" />
            <Radio value="alphabet" label="I know the alphabet" />
          </RadioGroup>
        </Field>
      </section>

      <section className={s.section}>
        <Text as="h2" size={500} weight="semibold" className={s.heading}>
          Keying
        </Text>
        <KeyingSettings />
      </section>

      <section className={s.section}>
        <Text as="h2" size={500} weight="semibold" className={s.heading}>
          Theme
        </Text>
        <RadioGroup
          layout="horizontal"
          aria-label="Theme"
          value={settings.theme}
          onChange={(_, d) => updateSettings({ theme: d.value as Settings['theme'] })}
          style={{ marginLeft: -8 }}
        >
          <Radio value="system" label="System" />
          <Radio value="light" label="Light" />
          <Radio value="dark" label="Dark" />
        </RadioGroup>
        <Field label={`Color: ${COLORS[settings.color].name}`}>
          <SwatchPicker
            aria-label="Color"
            shape="circular"
            spacing="medium"
            selectedValue={settings.color}
            onSelectionChange={(_, d) => updateSettings({ color: d.selectedValue as Color })}
          >
            {Object.entries(COLORS).map(([id, { name, swatch }]) => (
              <ColorSwatch key={id} color={swatch} value={id} aria-label={name} />
            ))}
          </SwatchPicker>
        </Field>
      </section>

      <section className={s.section}>
        <Text as="h2" size={500} weight="semibold" className={s.heading}>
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
          <Dialog>
            <DialogTrigger disableButtonEnhancement>
              <Button>Reset progress</Button>
            </DialogTrigger>
            <DialogSurface>
              <DialogBody>
                <DialogTitle>Reset progress?</DialogTitle>
                <DialogContent>
                  This deletes your levels, mastery and scores. Your name and settings are kept. You can't undo this.
                </DialogContent>
                <DialogActions>
                  <DialogTrigger disableButtonEnhancement>
                    <Button>Cancel</Button>
                  </DialogTrigger>
                  <DialogTrigger disableButtonEnhancement>
                    <Button
                      appearance="primary"
                      onClick={() => {
                        resetProgress()
                        markBackedUp()
                        setMessage({ intent: 'success', text: 'Progress reset' })
                      }}
                    >
                      Reset
                    </Button>
                  </DialogTrigger>
                </DialogActions>
              </DialogBody>
            </DialogSurface>
          </Dialog>
        </div>
        {message && (
          <MessageBar intent={message.intent}>
            <MessageBarBody>{message.text}</MessageBarBody>
          </MessageBar>
        )}
      </section>

      {install && (
        <section className={s.section}>
          <Text as="h2" size={500} weight="semibold" className={s.heading}>
            App
          </Text>
          {install === 'ios' ? (
            <Text>{IOS_INSTALL}</Text>
          ) : (
            <div>
              <Button onClick={() => void promptInstall()}>Install</Button>
            </div>
          )}
        </section>
      )}
    </>
  )
}

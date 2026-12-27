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
  { key: 'wpm', label: 'Character speed', unit: 'WPM', min: 10, max: 40, step: 1 },
  { key: 'effectiveWpm', label: 'Overall speed', unit: 'WPM', min: 5, max: 40, step: 1 },
  { key: 'pitch', label: 'Pitch', unit: 'Hz', min: 300, max: 1000, step: 10 },
  { key: 'volume', label: 'Volume', unit: '%', min: 0, max: 100, step: 5 },
] as const

export function Options() {
  const s = useStyles()
  const { settings, progress } = useData()
  const farnsworth = settings.effectiveWpm < settings.wpm
  const { install } = useDevice()
  const file = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<{ intent: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => stop, [])

  const change = (key: (typeof SLIDERS)[number]['key'], value: number) => {
    const patch: Partial<Settings> = { [key]: value }
    // With Farnsworth spacing the overall speed stays below the character speed. Without it they are the same.
    if (key === 'wpm') patch.effectiveWpm = farnsworth ? Math.min(settings.effectiveWpm, value - 1) : value
    updateSettings(patch)
  }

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
        <Field hint="Plays characters at full speed with longer gaps between them.">
          <Switch
            label="Farnsworth spacing"
            checked={farnsworth}
            onChange={(_, d) =>
              updateSettings({
                effectiveWpm: d.checked
                  ? Math.min(DEFAULT_SETTINGS.effectiveWpm, Math.round(settings.wpm / 2))
                  : settings.wpm,
              })
            }
            style={{ marginLeft: -8 }}
          />
        </Field>
        {SLIDERS.filter(({ key }) => farnsworth || key !== 'effectiveWpm').map(({ key, ...range }) => (
          <ValueSlider
            key={key}
            {...range}
            max={key === 'effectiveWpm' ? settings.wpm - 1 : range.max}
            label={key === 'wpm' && !farnsworth ? 'Speed' : range.label}
            value={settings[key]}
            onChange={(value) => change(key, value)}
          />
        ))}
        {!settings.silent && (
          <div>
            <Button icon={<Play20Regular />} onClick={() => play('PARIS PARIS', settings)}>
              Test
            </Button>
          </div>
        )}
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

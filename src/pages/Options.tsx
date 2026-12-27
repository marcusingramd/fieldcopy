import { useEffect, useRef, useState } from 'react'
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  DialogTrigger,
  Field,
  MessageBar,
  MessageBarBody,
  Radio,
  RadioGroup,
  Slider,
  Switch,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components'
import { Play20Regular } from '@fluentui/react-icons'
import { play, stop } from '../lib/audio'
import { IOS_INSTALL } from '../components/Notice'
import { setSilent } from '../components/SilentToggle'
import { backup, markBackedUp, promptInstall, useDevice } from '../lib/device'
import { importData, resetProgress, updateSettings, useData, type Settings } from '../lib/store'

const useStyles = makeStyles({
  section: { marginBottom: '40px', display: 'grid', gap: '16px', maxWidth: '440px' },
  heading: { margin: 0 },
  value: { marginLeft: '8px', color: tokens.colorNeutralForeground3, fontVariantNumeric: 'tabular-nums' },
  slider: { marginInline: '-10px' },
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
  const { settings } = useData()
  const { install } = useDevice()
  const file = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<{ intent: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => stop, [])

  const change = (key: (typeof SLIDERS)[number]['key'], value: number) => {
    const patch: Partial<Settings> = { [key]: value }
    // Overall speed can never exceed character speed.
    if (key === 'wpm') patch.effectiveWpm = Math.min(settings.effectiveWpm, value)
    if (key === 'effectiveWpm') patch.wpm = Math.max(settings.wpm, value)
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
        {SLIDERS.map(({ key, label, unit, min, max, step }) => (
          <Field
            key={key}
            label={{
              children: (
                <>
                  {label}
                  <span className={s.value}>
                    {settings[key]}
                    {unit === '%' ? unit : ` ${unit}`}
                  </span>
                </>
              ),
            }}
          >
            {/* Counts in steps, because Fluent draws a tick for each one when given `step`. */}
            <Slider
              className={s.slider}
              min={min / step}
              max={max / step}
              value={settings[key] / step}
              aria-valuetext={`${settings[key]} ${unit}`}
              onChange={(_, d) => change(key, d.value * step)}
            />
          </Field>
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
      </section>

      <section className={s.section}>
        <Text as="h2" size={500} weight="semibold" className={s.heading}>
          Progress
        </Text>
        <Text>Stored only on this device.</Text>
        <div className={s.buttons}>
          <Button onClick={() => void backup()}>Export</Button>
          <Button onClick={() => file.current?.click()}>Import</Button>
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
              <Button>Reset</Button>
            </DialogTrigger>
            <DialogSurface>
              <DialogBody>
                <DialogTitle>Reset progress?</DialogTitle>
                <DialogContent>This cannot be undone.</DialogContent>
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

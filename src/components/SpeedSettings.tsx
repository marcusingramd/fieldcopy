import { Field, Switch } from '@fluentui/react-components'
import { DEFAULT_SETTINGS, updateSettings, useData } from '../lib/store'
import { ValueSlider } from './ValueSlider'

/** Speed of the Morse that is played, with or without Farnsworth spacing. */
export function SpeedSettings() {
  const { wpm, effectiveWpm } = useData().settings
  // With Farnsworth spacing the overall speed stays below the character speed. Without it they are the same.
  const farnsworth = effectiveWpm < wpm
  return (
    <>
      <Field hint="Plays characters at full speed with longer gaps between them.">
        <Switch
          label="Farnsworth spacing"
          checked={farnsworth}
          onChange={(_, d) =>
            updateSettings({
              effectiveWpm: d.checked ? Math.min(DEFAULT_SETTINGS.effectiveWpm, Math.round(wpm / 2)) : wpm,
            })
          }
          style={{ marginLeft: -8 }}
        />
      </Field>
      <ValueSlider
        label={farnsworth ? 'Character speed' : 'Speed'}
        unit="WPM"
        min={10}
        max={40}
        value={wpm}
        onChange={(value) =>
          updateSettings({ wpm: value, effectiveWpm: farnsworth ? Math.min(effectiveWpm, value - 1) : value })
        }
      />
      {farnsworth && (
        <ValueSlider
          label="Overall speed"
          unit="WPM"
          min={5}
          max={wpm - 1}
          value={effectiveWpm}
          onChange={(value) => updateSettings({ effectiveWpm: value })}
        />
      )}
    </>
  )
}

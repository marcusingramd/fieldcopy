import { useEffect, useState } from 'react'
import { Button, Radio, RadioGroup, Text, makeStyles } from '@fluentui/react-components'
import { updateSettings, useData, type KeyBinding, type KeyingSettings as Keying } from '../lib/store'
import { ValueSlider } from './ValueSlider'

type Slot = 'straight' | 'dit' | 'dah'

const RESERVED = ['Escape', 'Enter', 'NumpadEnter', 'Tab']

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px', width: '100%', maxWidth: '440px' },
  row: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' },
  key: { minWidth: '140px' },
})

function binding(e: KeyboardEvent): KeyBinding {
  if (e.code === 'Space') return { code: e.code, label: 'Space' }
  if (e.key.length === 1) return { code: e.code, label: e.key.toUpperCase() }
  const side = e.code.match(/^(Control|Shift|Alt|Meta)(Left|Right)$/)
  if (side) return { code: e.code, label: `${side[2]} ${side[1] === 'Control' ? 'Ctrl' : side[1]}` }
  return { code: e.code, label: e.code.replace(/([a-z])([A-Z0-9])/g, '$1 $2') }
}

export function KeyingSpeed() {
  const { keying } = useData().settings
  return (
    <ValueSlider
      label="Keying speed"
      unit="WPM"
      min={5}
      max={30}
      value={keying.wpm}
      onChange={(wpm) => updateSettings({ keying: { ...keying, wpm } })}
    />
  )
}

/** Key type, key choice and speed. */
export function KeyingSettings() {
  const s = useStyles()
  const { keying } = useData().settings
  const [capturing, setCapturing] = useState<Slot | null>(null)

  const change = (patch: Partial<Keying>) => updateSettings({ keying: { ...keying, ...patch } })

  useEffect(() => {
    if (!capturing) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.key === 'Escape') return setCapturing(null)
      if (!e.code || RESERVED.includes(e.code)) return
      const next = binding(e)
      const patch: Partial<Keying> = { [capturing]: next }
      // Choosing the other paddle's key swaps the two.
      if (capturing === 'dit' && next.code === keying.dah.code) patch.dah = keying.dit
      if (capturing === 'dah' && next.code === keying.dit.code) patch.dit = keying.dah
      change(patch)
      setCapturing(null)
    }
    // Stops the release of a chosen key, such as Space, from pressing the focused button.
    const onKeyUp = (e: KeyboardEvent) => e.preventDefault()
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKeyUp, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      setTimeout(() => window.removeEventListener('keyup', onKeyUp, true), 500)
    }
  })

  const slots: { slot: Slot; label: string }[] =
    keying.type === 'straight'
      ? [{ slot: 'straight', label: 'Key' }]
      : [
          { slot: 'dit', label: 'Dit paddle' },
          { slot: 'dah', label: 'Dah paddle' },
        ]

  return (
    <div className={s.root}>
      <RadioGroup
        layout="horizontal"
        aria-label="Key type"
        value={keying.type}
        onChange={(_, d) => {
          setCapturing(null)
          change({ type: d.value as Keying['type'] })
        }}
        style={{ marginLeft: -8 }}
      >
        <Radio value="straight" label="Straight key" />
        <Radio value="paddles" label="Paddles" />
      </RadioGroup>
      {slots.map(({ slot, label }) => (
        <div key={slot} className={s.row}>
          <Text>{label}</Text>
          <Button
            className={s.key}
            appearance={capturing === slot ? 'primary' : 'secondary'}
            aria-label={`${label}: ${keying[slot].label}. Change`}
            onClick={() => setCapturing(capturing === slot ? null : slot)}
            onBlur={() => setCapturing(null)}
          >
            {capturing === slot ? 'Press a key' : keying[slot].label}
          </Button>
        </div>
      ))}
      <KeyingSpeed />
      <ValueSlider
        label="Dah length"
        unit="dits"
        min={2}
        max={4}
        step={0.1}
        value={keying.dahLength}
        onChange={(dahLength) => change({ dahLength })}
      />
    </div>
  )
}

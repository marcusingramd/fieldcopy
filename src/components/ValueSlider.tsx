import { Slider, Text, color, makeStyles } from '../ui'

const useStyles = makeStyles({
  label: { display: 'flex', justifyContent: 'space-between', gap: '16px' },
  value: { color: color.onSurfaceVariant, fontVariantNumeric: 'tabular-nums' },
})

interface Props {
  label: string
  unit: string
  min: number
  max: number
  step?: number
  value: number
  hint?: string
  onChange: (value: number) => void
}

export function ValueSlider({ label, unit, min, max, step = 1, value, hint, onChange }: Props) {
  const s = useStyles()
  const text = unit === '%' ? `${value}%` : `${value} ${unit}`
  return (
    <div>
      <div className={s.label}>
        <Text type="body-large">{label}</Text>
        <Text className={s.value} type="body-large">
          {text}
        </Text>
      </div>
      <Slider
        label={label}
        text={text}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(v) => onChange(Number(v.toFixed(2)))}
      />
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}

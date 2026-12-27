import { Field, Slider, makeStyles, tokens } from '@fluentui/react-components'

const useStyles = makeStyles({
  value: { marginLeft: '8px', color: tokens.colorNeutralForeground3, fontVariantNumeric: 'tabular-nums' },
  slider: { marginInline: '-10px' },
})

interface Props {
  label: string
  unit: string
  min: number
  max: number
  step?: number
  value: number
  onChange: (value: number) => void
}

export function ValueSlider({ label, unit, min, max, step = 1, value, onChange }: Props) {
  const s = useStyles()
  const text = unit === '%' ? `${value}%` : `${value} ${unit}`
  return (
    <Field
      label={{
        children: (
          <>
            {label}
            <span className={s.value}>{text}</span>
          </>
        ),
      }}
    >
      {/* Counts in steps, because Fluent draws a tick for each one when given `step`. */}
      <Slider
        className={s.slider}
        min={Math.round(min / step)}
        max={Math.round(max / step)}
        value={Math.round(value / step)}
        aria-valuetext={text}
        onChange={(_, d) => onChange(Number((d.value * step).toFixed(2)))}
      />
    </Field>
  )
}

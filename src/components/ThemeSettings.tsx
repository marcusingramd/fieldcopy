import { ButtonGroup, Icon, Text, makeStyles } from '../ui'
import { COLORS, type Color } from '../ui/theme'
import { updateSettings, useData } from '../lib/store'

const useStyles = makeStyles({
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
})

export function ThemeSettings() {
  const s = useStyles()
  const { settings } = useData()
  return (
    <>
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
    </>
  )
}

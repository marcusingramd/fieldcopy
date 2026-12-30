import { IconButton } from '../ui'
import { stop } from '../lib/audio'
import { updateSettings, useData } from '../lib/store'

export function setSilent(silent: boolean) {
  if (silent) stop()
  updateSettings({ silent })
}

export function SilentToggle() {
  const { silent } = useData().settings
  const label = silent ? 'Turn sound on' : 'Turn silent mode on'
  return (
    <IconButton
      data-toolbar
      icon={silent ? 'volume_off' : 'volume_up'}
      label={label}
      onClick={() => setSilent(!silent)}
    />
  )
}

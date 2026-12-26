import { Button } from '@fluentui/react-components'
import { Speaker224Regular, SpeakerMute24Regular } from '@fluentui/react-icons'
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
    <Button
      data-toolbar
      appearance="subtle"
      icon={silent ? <SpeakerMute24Regular /> : <Speaker224Regular />}
      aria-label={label}
      title={label}
      onClick={() => setSilent(!silent)}
    />
  )
}

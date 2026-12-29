import { Button, MessageBar, MessageBarActions, MessageBarBody } from '@fluentui/react-components'
import { Dismiss20Regular } from '@fluentui/react-icons'
import { backup, snoozeBackup, useDevice } from '../lib/device'

/** A reminder to back up, now and then. */
export function Notice() {
  if (!useDevice().showBackup) return null
  return (
    <MessageBar layout="singleline" style={{ marginBottom: 16 }}>
      <MessageBarBody style={{ whiteSpace: 'normal', paddingBlock: 6 }}>Back up your progress.</MessageBarBody>
      <MessageBarActions
        containerAction={
          <Button appearance="transparent" icon={<Dismiss20Regular />} aria-label="Dismiss" onClick={snoozeBackup} />
        }
      >
        <Button onClick={() => void backup()}>Export</Button>
      </MessageBarActions>
    </MessageBar>
  )
}

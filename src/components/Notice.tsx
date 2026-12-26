import { Button, MessageBar, MessageBarActions, MessageBarBody } from '@fluentui/react-components'
import { Dismiss20Regular } from '@fluentui/react-icons'
import { backup, dismissInstall, promptInstall, snoozeBackup, useDevice } from '../lib/device'

export const IOS_INSTALL = 'To install, tap Share, then Add to Home Screen.'

/** Shows at most one notice. Backup comes first, since it protects progress. */
export function Notice() {
  const { install, showInstall, showBackup } = useDevice()
  if (!showBackup && !showInstall) return null

  const dismiss = showBackup ? snoozeBackup : dismissInstall
  return (
    <MessageBar layout="singleline" style={{ marginBottom: 16 }}>
      <MessageBarBody style={{ whiteSpace: 'normal', paddingBlock: 6 }}>
        {showBackup ? 'Back up your progress.' : install === 'ios' ? IOS_INSTALL : 'Install for offline use.'}
      </MessageBarBody>
      <MessageBarActions
        containerAction={
          <Button appearance="transparent" icon={<Dismiss20Regular />} aria-label="Dismiss" onClick={dismiss} />
        }
      >
        {showBackup ? (
          <Button onClick={() => void backup()}>Export</Button>
        ) : install === 'prompt' ? (
          <Button onClick={() => void promptInstall()}>Install</Button>
        ) : null}
      </MessageBarActions>
    </MessageBar>
  )
}

import { Button, IconButton, Message, makeStyles } from '../ui'
import { snoozeBackup, useDevice } from '../lib/device'
import { backup } from '../log/backup'

const useStyles = makeStyles({ root: { marginBottom: '16px', paddingRight: '8px' } })

/** A reminder to back up, now and then. */
export function Notice() {
  const s = useStyles()
  if (!useDevice().showBackup) return null
  return (
    <Message
      className={s.root}
      actions={
        <>
          <Button variant="text" onClick={() => void backup()}>
            Export
          </Button>
          <IconButton icon="close" label="Dismiss" onClick={snoozeBackup} />
        </>
      }
    >
      Back up your progress.
    </Message>
  )
}

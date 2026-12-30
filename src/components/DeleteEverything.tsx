import { useEffect, useState } from 'react'
import { platform } from '#platform'
import { DELETED, deleteEverything } from '../lib/forget'
import { Button, Confirm, Message } from '../ui'

export function DeleteEverything() {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [done] = useState(() => history.state === DELETED)
  useEffect(() => {
    if (done) history.replaceState(null, '')
  }, [done])
  return (
    <>
      <div>
        <Button icon="delete" variant="error" idle={busy} onClick={() => setAsking(true)}>
          Delete everything
        </Button>
      </div>
      {done && !failed && <Message tone="success">Everything was deleted.</Message>}
      {failed && (
        <Message tone="error">
          Some data couldn't be deleted. Clear the data for this {platform.app ? 'app' : 'site'} in your{' '}
          {platform.app ? "device's" : "browser's"} settings instead.
        </Message>
      )}
      <Confirm
        open={asking}
        title="Delete everything?"
        action="Delete everything"
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setBusy(true)
          setFailed(false)
          deleteEverything().catch(() => {
            setBusy(false)
            setFailed(true)
          })
        }}
      >
        This deletes your log, {!platform.app && 'progress, scores, station, '}settings, decoded text and recordings
        from {platform.place}. You can't undo this. To keep a copy, first export a backup in Settings and save your
        recordings.
      </Confirm>
    </>
  )
}

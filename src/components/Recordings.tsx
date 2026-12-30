import { useEffect, useState } from 'react'
import { Button, IconButton, Text, color, makeStyles, shape } from '../ui'
import type { Recording } from '../decoder/recording'

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px' },
  item: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: '8px',
    padding: '12px 16px',
    borderRadius: shape.large,
    backgroundColor: color.surfaceContainer,
  },
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' },
  name: { marginRight: 'auto', fontVariantNumeric: 'tabular-nums' },
  muted: { color: color.onSurfaceVariant },
  player: { width: '100%', height: '40px' },
})

export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

/** Phones share files with other apps. Computers save them. */
const canShareFile = (file: File) =>
  matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [file] })

function Item({ recording, onDelete }: { recording: Recording; onDelete: () => void }) {
  const s = useStyles()
  const { file, from, seconds } = recording
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const made = URL.createObjectURL(file)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [file])
  return (
    <div className={s.item}>
      <div className={s.row}>
        <Text className={s.name}>
          <strong>{new Date(from).toISOString().slice(0, 16).replace('T', ' ')} UTC</strong>{' '}
          <span className={s.muted}>
            {clock(seconds)}, {(file.size / 1e6).toFixed(1)} MB
          </span>
        </Text>
        {canShareFile(file) && (
          <Button
            icon="share"
            // Closing the share window is not a problem.
            onClick={() => void navigator.share({ files: [file] }).catch(() => {})}
          >
            Share
          </Button>
        )}
        <Button href={url} download={file.name} icon="download">
          Save
        </Button>
        <IconButton icon="delete" label="Delete" onClick={onDelete} />
      </div>
      <audio className={s.player} controls src={url} />
    </div>
  )
}

interface Props {
  recordings: Recording[]
  /** Whether some could not be stored. */
  unsaved: boolean
  onDelete: (id: number) => void
}

export function Recordings({ recordings, unsaved, onDelete }: Props) {
  const s = useStyles()
  if (!recordings.length) return null
  return (
    <div className={s.root}>
      <Text type="title-small">Recordings</Text>
      {recordings.map((r) => (
        <Item key={r.id} recording={r} onDelete={() => onDelete(r.id)} />
      ))}
      <Text className={s.muted} type="body-small">
        {unsaved
          ? 'There is not enough space to keep these. Save them before you close the app.'
          : 'Kept on this device until you delete them.'}{' '}
        Each file also holds the decoded text and its times.
      </Text>
    </div>
  )
}

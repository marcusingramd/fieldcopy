import { useEffect, useRef, useState } from 'react'
import { platform } from '#platform'
import { Button, IconButton, Message, Text, color, makeStyles, shape } from '../ui'
import { correctedFile, keepPassages, loadPassages, readPassages, type Recording } from '../decoder/recording'
import type { Passage } from '../decoder/passages'
import { Corrections } from './Corrections'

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

function useUrl(file: File) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const made = URL.createObjectURL(file)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [file])
  return url
}

function Item({ recording, onDelete }: { recording: Recording; onDelete: () => void }) {
  const s = useStyles()
  const { id, file, from, seconds } = recording
  const url = useUrl(file)
  const player = useRef<HTMLAudioElement>(null)
  const [passages, setPassages] = useState<Passage[]>()
  const [correcting, setCorrecting] = useState(false)
  /** The recording with its corrections. */
  const [result, setResult] = useState(file)
  const saved = useUrl(result)
  const [problem, setProblem] = useState<string>()
  useEffect(() => {
    loadPassages(id).then(
      (stored) => stored && setPassages((p) => p ?? stored),
      () => {},
    )
  }, [id])
  useEffect(() => {
    if (!passages?.some((p) => p.checked)) return setResult(file)
    let active = true
    const timer = setTimeout(() => {
      correctedFile(recording, passages).then(
        (made) => active && setResult(made),
        () => {},
      )
    }, 300)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [recording, file, passages])
  const change = (next: Passage[]) => {
    setPassages(next)
    keepPassages(id, next).then(
      () => setProblem(undefined),
      () => setProblem('Corrections could not be kept. Save the recording before you close the app.'),
    )
  }
  const open = async () => {
    if (correcting) return setCorrecting(false)
    try {
      if (!passages) setPassages(await readPassages(recording))
      setCorrecting(true)
    } catch {
      setProblem('The text of this recording could not be read.')
    }
  }
  const checked = passages?.filter((p) => p.checked).length ?? 0
  return (
    <div className={s.item}>
      <div className={s.row}>
        <Text className={s.name}>
          <strong>{new Date(from).toISOString().slice(0, 16).replace('T', ' ')} UTC</strong>{' '}
          <span className={s.muted}>
            {clock(seconds)}, {(file.size / 1e6).toFixed(1)} MB
            {checked > 0 && `, ${checked} of ${passages!.length} lines checked`}
          </span>
        </Text>
        <Button aria-expanded={correcting} onClick={() => void open()}>
          {correcting ? 'Done' : 'Correct text'}
        </Button>
        {canShareFile(file) && (
          <Button
            icon="share"
            // Closing the share window is not a problem.
            onClick={() => void navigator.share({ files: [result] }).catch(() => {})}
          >
            Share
          </Button>
        )}
        {platform.links ? (
          <Button href={saved} download={file.name} icon="download">
            Save
          </Button>
        ) : (
          <Button icon="download" onClick={() => void platform.saveFile(result, file.name, file.type)}>
            Save
          </Button>
        )}
        <IconButton icon="delete" label="Delete" onClick={onDelete} />
      </div>
      <audio ref={player} className={s.player} controls src={url} />
      {problem && <Message tone="error">{problem}</Message>}
      {correcting && passages && <Corrections passages={passages} player={player} onChange={change} />}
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
        Each file also holds the decoded text, its times and your corrections.
      </Text>
    </div>
  )
}

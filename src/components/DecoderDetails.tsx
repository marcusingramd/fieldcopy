import type { ReactNode } from 'react'
import { Text, color, makeStyles } from '../ui'
import { MODELS } from '../decoder/models'
import { STEP } from '../decoder/signal'
import type { DecoderStats, Engine } from '../decoder/worker'
import type { DecoderMode } from '../lib/store'

const useStyles = makeStyles({
  root: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))',
    alignItems: 'start',
    gap: '24px 32px',
  },
  group: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '4px' },
  heading: { margin: 0 },
  list: { margin: 0 },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: '16px',
    padding: '6px 0',
    borderBottom: `1px solid ${color.outlineVariant}`,
    '& dt': { color: color.onSurfaceVariant },
    '& dd': { margin: 0, textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  },
  letters: { display: 'flex', gap: '4px', height: '88px', padding: '8px 0' },
  letter: { flex: '0 1 40px', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' },
  track: {
    flex: 1,
    width: '100%',
    display: 'flex',
    alignItems: 'flex-end',
    backgroundColor: color.surfaceContainerHighest,
  },
  bar: { width: '100%', backgroundColor: color.primary },
  muted: { color: color.onSurfaceVariant },
})

const percent = (x: number) => `${Math.round(x * 100)}%`

interface Props {
  mode: DecoderMode
  engine: Engine | null
  stats: DecoderStats | null
  /** Sample rate of the sound coming in. */
  inputRate: number | null
  /** Letters decoded so far. */
  count: number
}

/** The signal, the decoding and the model in numbers. */
export function DecoderDetails({ mode, engine, stats, inputRate, count }: Props) {
  const s = useStyles()
  const { model, parameters, files } = MODELS[mode]
  const letters = stats?.letters ?? []
  const sure = letters.reduce((sum, l) => sum + l.sure, 0) / letters.length
  const group = (title: string, rows: [string, string | 0 | false | null | undefined][], extra?: ReactNode) => (
    <section className={s.group}>
      <Text as="h3" className={s.heading} type="title-small">
        {title}
      </Text>
      {extra}
      <dl className={s.list}>
        {rows.map(([label, value]) => (
          <div key={label} className={s.row}>
            <dt>{label}</dt>
            <dd>{value || '–'}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
  return (
    <div className={s.root}>
      {group('Signal', [
        ['Pitch', stats?.hz && `${Math.round(stats.hz)} Hz`],
        ['Speed', stats?.wpm && `${stats.wpm} WPM`],
        ['Dit length', stats?.wpm && `${Math.round(1200 / stats.wpm)} ms`],
        ['Strength above noise', stats && `${Math.round(stats.above)} dB`],
        ['Strength needed', stats && `${Math.round(stats.needed)} dB`],
        ['Input level', stats && `${Math.round(stats.level)} dBFS`],
        ['Input sample rate', inputRate && `${inputRate / 1000} kHz`],
      ])}
      {group(
        'Decoding',
        [
          ['Average confidence', letters.length > 0 && percent(sure)],
          ['Letters decoded', stats && String(count)],
          ['Time per reading', stats && `${Math.round(stats.took)} ms`],
          ['Readings per second', !!stats?.rate && stats.rate.toFixed(1)],
          ['Time spent decoding', !!stats?.rate && percent((stats.rate * stats.took) / 1000)],
          ['Letters are final after', stats && `${stats.settle.toFixed(1)} s`],
        ],
        letters.length > 0 && (
          <div>
            <Text className={s.muted} type="body-small">
              Confidence in the latest letters
            </Text>
            <div className={s.letters}>
              {letters.map((l, i) => (
                <div key={i} className={s.letter} role="img" aria-label={`${l.char} ${percent(l.sure)}`}>
                  <span className={s.track}>
                    <span className={s.bar} style={{ height: percent(l.sure) }} />
                  </span>
                  <Text type="title-small">{l.char}</Text>
                </div>
              ))}
            </div>
          </div>
        ),
      )}
      {group('Model', [
        ['Name', model],
        ['Type', 'Neural network, convolution and attention'],
        ['Parameters', parameters],
        ['File size', `${(files.slice(0, -1).reduce((sum, f) => sum + f.bytes, 0) / 1e6).toFixed(1)} MB`],
        ['Sound read at a time', engine && `${engine.window} s`],
        ['Input', engine && `${engine.input[0]} time steps × ${engine.input[1]} pitches`],
        ['Output step', `${Math.round(STEP * 1000)} ms`],
        ['Can read', 'A–Z, 0–9 and , . / ?'],
        ['Engine', engine && `ONNX Runtime Web ${engine.version}`],
        ['Runs on', engine && `Processor (WebAssembly), ${engine.threads} thread${engine.threads === 1 ? '' : 's'}`],
        ['Start time', engine && `${engine.started.toFixed(1)} s`],
      ])}
    </div>
  )
}

import { makeStyles, tokens } from '@fluentui/react-components'
import { Code } from './Code'

const NARROW = '@media (max-width: 599px)'

const useStyles = makeStyles({
  hero: {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '36px 28px 32px',
    marginBottom: '40px',
    borderRadius: tokens.borderRadiusXLarge,
    backgroundColor: 'var(--heroBackground)',
    color: 'var(--heroForeground)',
    [NARROW]: { flexDirection: 'column', gap: '20px', padding: '22px 8px 24px', marginBottom: '32px' },
  },
  // On wide screens the two halves dissolve into one row of nine letters.
  half: { display: 'contents', [NARROW]: { display: 'flex', justifyContent: 'space-around' } },
  letter: { display: 'grid', justifyItems: 'center', gap: '14px', [NARROW]: { gap: '9px' } },
  char: { fontSize: '44px', lineHeight: '44px', fontWeight: 800, [NARROW]: { fontSize: '40px', lineHeight: '40px' } },
  code: { fontSize: '10px', color: 'var(--heroSignal)', [NARROW]: { fontSize: '8px' } },
})

export function Hero() {
  const s = useStyles()
  return (
    <div className={s.hero} role="img" aria-label="FIELDCOPY in Morse code">
      {['FIELD', 'COPY'].map((half) => (
        <span key={half} className={s.half}>
          {[...half].map((c) => (
            <span key={c} className={s.letter}>
              <span className={s.char}>{c}</span>
              <Code char={c} className={s.code} />
            </span>
          ))}
        </span>
      ))}
    </div>
  )
}

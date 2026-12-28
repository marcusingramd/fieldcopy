import { makeStyles, tokens } from '@fluentui/react-components'
import { Code } from './Code'

const NARROW = '@media (max-width: 599px)'

const useStyles = makeStyles({
  hero: {
    display: 'grid',
    gridTemplateColumns: 'repeat(8, auto)',
    justifyContent: 'space-evenly',
    alignItems: 'end',
    padding: '36px 16px 32px',
    marginBottom: '40px',
    borderRadius: tokens.borderRadiusXLarge,
    backgroundColor: tokens.colorBrandBackground,
    color: tokens.colorNeutralForegroundOnBrand,
    [NARROW]: { padding: '28px 8px 24px', marginBottom: '32px' },
  },
  heroLetter: { display: 'grid', justifyItems: 'center', gap: '14px' },
  heroChar: {
    fontSize: '56px',
    lineHeight: '56px',
    fontWeight: tokens.fontWeightSemibold,
    [NARROW]: { fontSize: '28px', lineHeight: '28px' },
  },
  heroCode: { fontSize: '16px', [NARROW]: { fontSize: '7px' } },
})

export function Hero() {
  const s = useStyles()
  return (
    <div className={s.hero} role="img" aria-label="SIDETONE in Morse code">
      {[...'SIDETONE'].map((c, i) => (
        <span key={i} className={s.heroLetter}>
          <span className={s.heroChar}>{c}</span>
          <Code char={c} className={s.heroCode} />
        </span>
      ))}
    </div>
  )
}

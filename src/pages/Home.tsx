import { Link, Text, makeStyles, tokens } from '@fluentui/react-components'
import { LockClosed20Regular } from '@fluentui/react-icons'
import { Activities, DECODER, KEYER, type Activity } from '../components/Activities'
import { Hero } from '../components/Hero'
import { FallingThumb, LearnThumb, ReferenceThumb } from '../components/Thumbs'

const REFERENCE: Activity = {
  href: '#reference',
  name: 'Reference',
  text: 'Look up any character, prosign or Q\u2060-\u2060code, or translate between text and Morse.',
  thumb: <ReferenceThumb />,
}

const PRACTICE: Activity = {
  href: '#practice',
  name: 'Practice',
  text: 'Train your ear and your sending with Falling signals, Word copy, Speed and Keying.',
  thumb: <FallingThumb />,
}

const LEARN: Activity = {
  href: '#learn',
  name: 'Learn',
  text: 'Learn Morse a few characters at a time, then prosigns, Q\u2060-\u2060codes and abbreviations.',
  thumb: <LearnThumb />,
}

const useStyles = makeStyles({
  section: { marginBottom: '40px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' },
  heading: { margin: 0 },
  local: { display: 'flex', gap: '8px', color: tokens.colorNeutralForeground3, '& svg': { flexShrink: 0 } },
  notice: { textAlign: 'justify', '@media (max-width: 599px)': { textAlign: 'left' } },
})

export function Home() {
  const s = useStyles()
  return (
    <>
      <Hero />
      <section className={s.section}>
        <Text as="h2" size={500} weight="bold" className={s.heading}>
          Tools
        </Text>
        <Activities items={[DECODER, KEYER, REFERENCE]} />
      </section>
      <section className={s.section}>
        <Text as="h2" size={500} weight="bold" className={s.heading}>
          Practice and learn
        </Text>
        <Activities items={[PRACTICE, LEARN]} />
      </section>
      <div className={s.local}>
        <LockClosed20Regular />
        <Text className={s.notice}>
          Your progress and settings are only saved in this browser, on this device. Nothing is uploaded. If you clear
          your browser data they will be deleted, so it's a good idea to export a backup in{' '}
          <Link inline href="#options">
            Settings
          </Link>
          .
        </Text>
      </div>
    </>
  )
}

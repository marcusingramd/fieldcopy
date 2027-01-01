import { Icon, Link, Text, color, makeStyles } from '../ui'
import { Activities, DECODER, KEYER, LOGBOOK, SHACK, type Activity } from '../components/Activities'
import { Hero } from '../components/Hero'
import { AppsThumb, FallingThumb, LearnThumb, ReferenceThumb } from '../components/Thumbs'

const REFERENCE: Activity = {
  href: '#reference',
  name: 'Reference',
  text: 'Look up any character, prosign or Q\u2060-\u2060code, or translate between text and Morse.',
  thumb: <ReferenceThumb />,
}

const PRACTICE: Activity = {
  href: '#practice',
  name: 'Practice',
  text: 'Train your ear and your sending with Falling signals, Word copy, Speed, Keying and Contacts.',
  thumb: <FallingThumb />,
}

const LEARN: Activity = {
  href: '#learn',
  name: 'Learn',
  text: 'Learn Morse a few characters at a time, then prosigns, Q\u2060-\u2060codes and abbreviations.',
  thumb: <LearnThumb />,
}

const ABOUT: Activity = {
  href: '#about',
  name: 'Apps and about',
  text: 'Download Fieldcopy for Windows, Android or Raspberry Pi, and read how it works and what it stores.',
  thumb: <AppsThumb />,
}

const useStyles = makeStyles({
  section: { marginBottom: '40px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px' },
  heading: { margin: 0 },
  local: { display: 'flex', gap: '8px', color: color.onSurfaceVariant, '& svg': { flexShrink: 0 } },
  notice: { textAlign: 'justify', '@media (max-width: 599px)': { textAlign: 'left' } },
})

export function Home() {
  const s = useStyles()
  return (
    <>
      <Hero />
      <section className={s.section}>
        <Text as="h2" className={s.heading} type="title-large">
          Tools
        </Text>
        <Activities items={[DECODER, KEYER, SHACK, LOGBOOK, REFERENCE]} />
      </section>
      <section className={s.section}>
        <Text as="h2" className={s.heading} type="title-large">
          Practice and learn
        </Text>
        <Activities items={[PRACTICE, LEARN]} />
      </section>
      <section className={s.section}>
        <Text as="h2" className={s.heading} type="title-large">
          About
        </Text>
        <Activities items={[ABOUT]} />
      </section>
      <div className={s.local}>
        <Icon name="lock" size={20} />
        <Text className={s.notice}>
          Your progress, log and settings are only saved in this browser, on this device. If you clear your browser data
          they will be deleted, so it's a good idea to export a backup in <Link href="#options">Settings</Link>.{' '}
          <Link href="#about">More about privacy</Link>
        </Text>
      </div>
    </>
  )
}

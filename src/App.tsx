import { useEffect, useState } from 'react'
import { Icon, Link, Tabs } from './ui'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Frame, useTheme, type Page } from './components/Frame'
import { InstallBanner } from './components/InstallBanner'
import { Notice } from './components/Notice'
import { SilentBanner } from './components/SilentBanner'
import { SilentToggle, setSilent } from './components/SilentToggle'
import { stop } from './lib/audio'
import type { Mode } from './lib/levels'
import { openedPractice, useDevice } from './lib/device'
import { useData } from './lib/store'
import { About } from './pages/About'
import { Contacts } from './pages/Contacts'
import { Decoder } from './pages/Decoder'
import { Falling } from './pages/Falling'
import { Home } from './pages/Home'
import { KeyerPage } from './pages/Keyer'
import { Keying } from './pages/Keying'
import { PracticePage } from './pages/PracticePage'
import { Prosigns } from './pages/Prosigns'
import { Learn } from './pages/Learn'
import { Logbook } from './pages/Logbook'
import { Reference } from './pages/Reference'
import { Shack } from './pages/Shack'
import { Session } from './pages/Session'
import { Speed } from './pages/Speed'
import { Welcome } from './pages/Welcome'
import { WordCopy } from './pages/WordCopy'
import { Options } from './pages/Options'

const PAGES: Page[] = [
  { id: 'home', name: 'Home', icon: 'home', active: 'home_fill' },
  { id: 'decoder', name: 'Decoder', icon: 'headphones', active: 'headphones_fill' },
  { id: 'keyer', name: 'Keyer', icon: 'keyboard', active: 'keyboard_fill' },
  { id: 'shack', name: 'Shack', icon: 'public', active: 'public_fill' },
  { id: 'logbook', name: 'Logbook', icon: 'list_alt', active: 'list_alt_fill' },
  { id: 'practice', name: 'Practice', icon: 'school', active: 'school_fill' },
  { id: 'reference', name: 'Reference', icon: 'menu_book', active: 'menu_book_fill' },
]

const TITLES: Record<string, string | undefined> = {
  decoder: 'Decoder',
  keyer: 'Keyer',
  shack: 'Shack',
  logbook: 'Logbook',
  practice: 'Practice',
  learn: 'Learn',
  prosigns: 'Prosigns',
  reference: 'Reference',
  options: 'Settings',
  about: 'About',
  speed: 'Speed',
  falling: 'Falling signals',
  keying: 'Keying',
  words: 'Word copy',
  contacts: 'Contacts',
}

function pageFromHash(): string {
  const id = location.hash.slice(1)
  // Old names, for saved links.
  if (id === 'games' || id === 'activities') return 'practice'
  if (
    id === 'learn' ||
    id === 'falling' ||
    id === 'words' ||
    id === 'contacts' ||
    id === 'keying' ||
    id === 'prosigns' ||
    id === 'speed' ||
    id === 'options' ||
    id === 'about' ||
    PAGES.some((p) => p.id === id)
  )
    return id
  return 'home'
}

export function App() {
  useTheme()
  const { settings, progress } = useData()
  const [page, setPage] = useState(pageFromHash)
  const [level, setLevel] = useState<{ mode: Mode | 'codes'; level: number } | null>(null)
  const { practice } = useDevice()
  // Practice has two parts, and prosigns are a tab of the first. Each has its own address.
  const part = page === 'learn' || page === 'prosigns' ? 'learn' : page === 'practice' ? 'practice' : null
  const tab = part ? 'practice' : page
  const asked = progress.experience !== null
  /** Practice opens on the part used last, or at first on the one that suits their answer. */
  const address = (id: string) =>
    id === 'practice' && asked ? (practice ?? (progress.experience === 'new' ? 'learn' : 'practice')) : id

  useEffect(() => {
    const onHash = () => {
      stop()
      setLevel(null)
      setPage(pageFromHash())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (part && asked) openedPractice(part)
  }, [part, asked])

  const title = TITLES[page]
  useEffect(() => {
    document.title = title ? `${title} - Fieldcopy` : 'Fieldcopy'
  }, [title])

  const silentLabel = settings.silent ? 'Turn sound on' : 'Turn silent mode on'
  return (
    <>
      <SilentBanner />
      {level?.mode === 'codes' ? (
        <Prosigns
          key={level.level}
          level={level.level}
          onExit={() => setLevel(null)}
          onNext={() => setLevel({ ...level, level: level.level + 1 })}
        />
      ) : level ? (
        <Session
          key={`${level.mode}-${level.level}`}
          mode={level.mode}
          level={level.level}
          onExit={() => setLevel(null)}
          onNext={() => setLevel({ ...level, level: level.level + 1 })}
        />
      ) : page === 'speed' ? (
        <Speed onExit={() => (location.hash = 'practice')} />
      ) : page === 'falling' ? (
        <Falling onExit={() => (location.hash = 'practice')} />
      ) : page === 'keying' ? (
        <Keying onExit={() => (location.hash = 'practice')} />
      ) : page === 'contacts' ? (
        <Contacts onExit={() => (location.hash = 'practice')} />
      ) : page === 'words' ? (
        <WordCopy onExit={() => (location.hash = 'practice')} />
      ) : (
        <Frame
          pages={PAGES}
          current={tab}
          address={address}
          full={page === 'decoder' || page === 'shack' || page === 'logbook'}
          banner={<InstallBanner />}
          sound={{
            side: (item, icon) => (
              <button
                type="button"
                className={item}
                aria-label={silentLabel}
                title={silentLabel}
                onClick={() => setSilent(!settings.silent)}
              >
                <span className={icon}>
                  <Icon name={settings.silent ? 'volume_off_fill' : 'volume_up'} />
                </span>
                {settings.silent ? 'Silent' : 'Sound'}
              </button>
            ),
            top: <SilentToggle />,
          }}
          footer={
            <>
              <div>
                <Link href="#about">About and privacy</Link>
              </div>
              <Link href="https://github.com/marcusingramd/fieldcopy" external>
                marcusingramd/fieldcopy
              </Link>{' '}
              on GitHub
              <div>Version {import.meta.env.VITE_VERSION}</div>
            </>
          }
        >
          <ErrorBoundary key={tab}>
            {page === 'home' ? <Home /> : null}
            {page === 'keyer' ? <KeyerPage /> : null}
            {page === 'decoder' ? <Decoder /> : null}
            {page === 'shack' ? <Shack /> : null}
            {page === 'logbook' ? <Logbook /> : null}
            {part && !asked ? (
              // Someone who came for the levels stays there.
              <Welcome
                onDone={(experience) => experience === 'new' && page === 'practice' && (location.hash = 'learn')}
              />
            ) : part ? (
              <>
                <Notice />
                <div style={{ marginBottom: 24 }}>
                  <Tabs
                    label="Practice"
                    items={[
                      { href: '#learn', name: 'Learn', current: part === 'learn' },
                      { href: '#practice', name: 'Practice', current: part === 'practice' },
                    ]}
                  />
                </div>
                {part === 'learn' ? (
                  <Learn codes={page === 'prosigns'} onStart={(mode, l) => setLevel({ mode, level: l })} />
                ) : (
                  <PracticePage />
                )}
              </>
            ) : null}
            {page === 'reference' ? <Reference /> : null}
            {page === 'options' ? <Options /> : null}
            {page === 'about' ? <About /> : null}
          </ErrorBoundary>
        </Frame>
      )}
    </>
  )
}

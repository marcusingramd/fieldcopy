import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { COMPACT, Icon, Link, Tabs, color, makeStyles, mergeClasses, type IconName } from './ui'
import { applyTheme } from './ui/theme'
import { ErrorBoundary } from './components/ErrorBoundary'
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

const PAGES: { id: string; name: string; icon: IconName; active: IconName }[] = [
  { id: 'home', name: 'Home', icon: 'home', active: 'home_fill' },
  { id: 'decoder', name: 'Decoder', icon: 'headphones', active: 'headphones_fill' },
  { id: 'keyer', name: 'Keyer', icon: 'keyboard', active: 'keyboard_fill' },
  { id: 'shack', name: 'Shack', icon: 'public', active: 'public_fill' },
  { id: 'logbook', name: 'Logbook', icon: 'list_alt', active: 'list_alt_fill' },
  { id: 'practice', name: 'Practice', icon: 'school', active: 'school_fill' },
  { id: 'reference', name: 'Reference', icon: 'menu_book', active: 'menu_book_fill' },
]

const FULL = ['speed', 'falling', 'keying', 'contacts', 'words']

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

/** Windows too low for the whole list at the side. */
const SHORT = '@media (min-width: 600px) and (max-height: 760px)'

const useStyles = makeStyles({
  root: {
    display: 'grid',
    gridTemplateColumns: '96px minmax(0, 1fr)',
    minHeight: '100dvh',
    [COMPACT]: { display: 'block', '--navHeight': 'calc(64px + env(safe-area-inset-bottom))' },
  },
  withBanner: { '--bannerHeight': '56px' },
  banner: { gridColumn: '1 / -1' },
  // At the side on larger screens.
  rail: {
    position: 'sticky',
    top: 0,
    alignSelf: 'start',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '4px',
    height: 'calc(100dvh - var(--bannerHeight, 0px))',
    padding: '20px 0 12px env(safe-area-inset-left)',
    [SHORT]: { paddingTop: '12px' },
    overflowY: 'auto',
    scrollbarWidth: 'none',
    backgroundColor: color.surfaceContainer,
    [COMPACT]: { display: 'none' },
  },
  logo: { display: 'flex', marginBottom: '20px', borderRadius: '12px', [SHORT]: { display: 'none' } },
  space: { flex: 1 },
  item: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '4px',
    flexShrink: 0,
    width: '100%',
    padding: '6px 0',
    border: 0,
    backgroundColor: 'transparent',
    color: color.onSurfaceVariant,
    fontSize: '12px',
    lineHeight: '16px',
    fontWeight: 600,
    textDecorationLine: 'none',
    cursor: 'pointer',
    [SHORT]: { padding: '2px 0' },
    '@media (max-width: 359px)': { fontSize: '11px' },
    '&:focus-visible': { outlineOffset: '-3px', borderRadius: '16px' },
    '&[aria-current]': { color: color.secondary },
    '&[aria-current] > span': { backgroundColor: color.secondaryContainer, color: color.onSecondaryContainer },
    '&:active > span::after': { opacity: 0.1 },
    '@media (hover: hover)': { '&:hover > span::after': { opacity: 0.08 } },
  },
  icon: {
    position: 'relative',
    display: 'flex',
    justifyContent: 'center',
    width: '56px',
    padding: '4px 0',
    borderRadius: '16px',
    transition: 'background-color 200ms',
    '&::after': {
      content: '""',
      position: 'absolute',
      inset: 0,
      borderRadius: 'inherit',
      backgroundColor: 'currentColor',
      opacity: 0,
    },
  },
  brand: { color: 'inherit', textDecorationLine: 'none' },
  // Phones have a bar at the top and one at the bottom instead.
  header: {
    display: 'none',
    [COMPACT]: {
      display: 'flex',
      alignItems: 'center',
      height: '56px',
      padding: '0 4px 0 16px',
      '& > :first-child': { display: 'flex', alignItems: 'center', gap: '10px', marginRight: 'auto' },
    },
  },
  bottomNav: {
    display: 'none',
    [COMPACT]: {
      display: 'grid',
      gridTemplateColumns: `repeat(${PAGES.length - 1}, minmax(0, 1fr))`,
      position: 'fixed',
      zIndex: 2,
      insetInline: 0,
      bottom: 0,
      height: 'var(--navHeight)',
      paddingBottom: 'env(safe-area-inset-bottom)',
      backgroundColor: color.surfaceContainer,
    },
  },
  content: {
    display: 'flex',
    flexDirection: 'column',
    minHeight: 'calc(100dvh - var(--bannerHeight, 0px))',
    [COMPACT]: { minHeight: 'calc(100dvh - 56px - var(--bannerHeight, 0px))' },
  },
  main: {
    flex: 1,
    width: '100%',
    maxWidth: '808px',
    margin: '0 auto',
    padding: '32px 24px 48px',
    [COMPACT]: { padding: '8px 16px 32px' },
  },
  // The decoder, the shack and the logbook set their own widths.
  full: { maxWidth: '1920px', paddingTop: '24px' },
  parts: { marginBottom: '24px' },
  footer: {
    padding: '16px 24px 24px',
    textAlign: 'center',
    fontSize: '12px',
    lineHeight: '20px',
    color: color.onSurfaceVariant,
    [COMPACT]: { paddingBottom: 'calc(20px + var(--navHeight))' },
  },
  // Leaves room for the button that goes back to the decoder.
  raised: { paddingBottom: '88px', [COMPACT]: { paddingBottom: 'calc(88px + var(--navHeight))' } },
})

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

function useSystemDark() {
  return useSyncExternalStore(
    (l) => {
      darkQuery.addEventListener('change', l)
      return () => darkQuery.removeEventListener('change', l)
    },
    () => darkQuery.matches,
  )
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
  const s = useStyles()
  const { settings, progress } = useData()
  const { theme, color: seed } = settings
  const systemDark = useSystemDark()
  const dark = theme === 'dark' || (theme === 'system' && systemDark)
  const [page, setPage] = useState(pageFromHash)
  const [level, setLevel] = useState<{ mode: Mode | 'codes'; level: number } | null>(null)
  const { practice, showInstall } = useDevice()
  const [place, setPlace] = useState<HTMLElement | null>(null)
  const [running, setRunning] = useState(false)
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

  /** Activities take the whole screen, without the navigation. */
  const full = level !== null || FULL.includes(page)

  const title = TITLES[page]
  useEffect(() => {
    document.title = title ? `${title} - Fieldcopy` : 'Fieldcopy'
  }, [title])

  // Before anything is drawn, as the waterfall reads the colors from the page.
  useLayoutEffect(() => applyTheme(seed, dark), [seed, dark])

  const silentLabel = settings.silent ? 'Turn sound on' : 'Turn silent mode on'
  const link = (id: string, name: string, icon: IconName, active: IconName) => {
    const current = id === tab
    return (
      <a key={id} href={`#${address(id)}`} className={s.item} aria-current={current ? 'page' : undefined}>
        <span className={s.icon}>
          <Icon name={current ? active : icon} />
        </span>
        {name}
      </a>
    )
  }
  const pages = PAGES.map((p) => link(p.id, p.name, p.icon, p.active))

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
        <div className={mergeClasses(s.root, showInstall && s.withBanner)}>
          <div className={s.banner}>
            <InstallBanner />
          </div>
          <div className={s.rail}>
            <a href="#home" className={s.logo} aria-label="Fieldcopy" tabIndex={-1}>
              <img src="./icon.svg" alt="" width={40} height={40} />
            </a>
            <nav aria-label="Pages" style={{ width: '100%' }}>
              {pages}
            </nav>
            <span className={s.space} />
            <button
              type="button"
              className={s.item}
              aria-label={silentLabel}
              title={silentLabel}
              onClick={() => setSilent(!settings.silent)}
            >
              <span className={s.icon}>
                <Icon name={settings.silent ? 'volume_off_fill' : 'volume_up'} />
              </span>
              {settings.silent ? 'Silent' : 'Sound'}
            </button>
            {link('options', 'Settings', 'settings', 'settings_fill')}
            {link('about', 'About', 'info', 'info_fill')}
          </div>
          <header className={s.header}>
            <a href="#home" className={mergeClasses('text title-large', s.brand)} aria-label="Fieldcopy, home">
              <img src="./icon.svg" alt="" width={28} height={28} />
              Fieldcopy
            </a>
            <SilentToggle />
            <a
              href="#options"
              className="icon-button state"
              aria-label="Settings"
              aria-current={page === 'options' ? 'page' : undefined}
            >
              <Icon name={page === 'options' ? 'settings_fill' : 'settings'} />
            </a>
            <a
              href="#about"
              className="icon-button state"
              aria-label="About"
              aria-current={page === 'about' ? 'page' : undefined}
            >
              <Icon name={page === 'about' ? 'info_fill' : 'info'} />
            </a>
          </header>
          <div className={s.content}>
            <main
              className={mergeClasses(s.main, (page === 'decoder' || page === 'shack' || page === 'logbook') && s.full)}
            >
              <ErrorBoundary key={tab}>
                {page === 'home' ? <Home /> : null}
                {page === 'keyer' ? <KeyerPage /> : null}
                {page === 'decoder' ? <div ref={setPlace} /> : null}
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
                    <div className={s.parts}>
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
            </main>
            <footer className={mergeClasses(s.footer, running && page !== 'decoder' && s.raised)}>
              <Link href="https://github.com/marcusingramd/fieldcopy" external>
                marcusingramd/fieldcopy
              </Link>{' '}
              on GitHub
              <div>Version {import.meta.env.VITE_VERSION}</div>
            </footer>
          </div>
          <nav className={s.bottomNav} aria-label="Pages">
            {/* Home is the name at the top. */}
            {pages.slice(1)}
          </nav>
        </div>
      )}
      {(page === 'decoder' || running) && (
        <Decoder place={place} open={page === 'decoder'} nav={!full} onRunning={setRunning} />
      )}
    </>
  )
}

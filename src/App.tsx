import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  Button,
  FluentProvider,
  Link,
  Tab,
  TabList,
  Text,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components'
import {
  BookOpen24Filled,
  BookOpen24Regular,
  Apps24Filled,
  Apps24Regular,
  HeadphonesSoundWave24Filled,
  HeadphonesSoundWave24Regular,
  Home24Filled,
  Home24Regular,
  Keyboard24Filled,
  Keyboard24Regular,
  Settings24Filled,
  Settings24Regular,
} from '@fluentui/react-icons'
import { ErrorBoundary } from './components/ErrorBoundary'
import { InstallBanner } from './components/InstallBanner'
import { Notice } from './components/Notice'
import { SilentBanner } from './components/SilentBanner'
import { themeFor } from './lib/themes'
import { SilentToggle } from './components/SilentToggle'
import { stop } from './lib/audio'
import type { Mode } from './lib/levels'
import { openedPractice, useDevice } from './lib/device'
import { useData } from './lib/store'
import { Decoder } from './pages/Decoder'
import { Falling } from './pages/Falling'
import { Home } from './pages/Home'
import { KeyerPage } from './pages/Keyer'
import { Keying } from './pages/Keying'
import { PracticePage } from './pages/PracticePage'
import { Prosigns } from './pages/Prosigns'
import { Learn } from './pages/Learn'
import { Reference } from './pages/Reference'
import { Session } from './pages/Session'
import { Speed } from './pages/Speed'
import { Welcome } from './pages/Welcome'
import { WordCopy } from './pages/WordCopy'
import { Options } from './pages/Options'

const PAGES = [
  { id: 'home', name: 'Home', icon: <Home24Regular />, active: <Home24Filled /> },
  { id: 'decoder', name: 'Decoder', icon: <HeadphonesSoundWave24Regular />, active: <HeadphonesSoundWave24Filled /> },
  { id: 'keyer', name: 'Keyer', icon: <Keyboard24Regular />, active: <Keyboard24Filled /> },
  { id: 'practice', name: 'Practice', icon: <Apps24Regular />, active: <Apps24Filled /> },
  { id: 'reference', name: 'Reference', icon: <BookOpen24Regular />, active: <BookOpen24Filled /> },
]

const TITLES: Record<string, string | undefined> = {
  decoder: 'Decoder',
  keyer: 'Keyer',
  practice: 'Practice',
  learn: 'Learn',
  prosigns: 'Prosigns',
  reference: 'Reference',
  options: 'Settings',
  speed: 'Speed',
  falling: 'Falling signals',
  keying: 'Keying',
  words: 'Word copy',
}

const NARROW = '@media (max-width: 599px)'
/** Where the tabs no longer fit beside the title. */
const BOTTOM_NAV = '@media (max-width: 767px)'

const useStyles = makeStyles({
  root: {
    minHeight: '100dvh',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: tokens.colorNeutralBackground1,
    [BOTTOM_NAV]: { '--navHeight': 'calc(65px + env(safe-area-inset-bottom))' },
  },
  withBanner: { '--bannerHeight': '48px' },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    height: '56px',
    padding: '0 max(24px, env(safe-area-inset-left))',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    [NARROW]: { height: '48px', padding: '0 8px 0 16px' },
  },
  current: { display: 'flex', color: tokens.colorBrandForeground1, '& svg': { width: '1em', height: '1em' } },
  title: { margin: '0 auto 0 0', display: 'flex', alignItems: 'center', gap: '8px' },
  page: {
    minWidth: 'auto',
    padding: '5px 10px',
    '&[aria-current]': { color: tokens.colorBrandForeground1 },
  },
  topNav: { display: 'flex', gap: '4px', [BOTTOM_NAV]: { display: 'none' } },
  bottomNav: {
    display: 'none',
    [BOTTOM_NAV]: {
      display: 'grid',
      gridTemplateColumns: `repeat(${PAGES.length}, minmax(0, 1fr))`,
      position: 'fixed',
      zIndex: 2,
      insetInline: 0,
      bottom: 0,
      paddingBottom: 'env(safe-area-inset-bottom)',
      backgroundColor: tokens.colorNeutralBackground1,
      borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    },
  },
  bottomTab: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '2px',
    padding: '8px 0 6px',
    textDecorationLine: 'none',
    fontSize: tokens.fontSizeBase200,
    '@media (max-width: 359px)': { fontSize: tokens.fontSizeBase100 },
    color: tokens.colorNeutralForeground2,
    '&[aria-current]': {
      color: tokens.colorBrandForeground1,
      '& > span': { backgroundColor: tokens.colorBrandBackground2 },
      fontWeight: tokens.fontWeightSemibold,
    },
  },
  bottomIcon: {
    display: 'flex',
    padding: '2px 14px',
    borderRadius: tokens.borderRadiusCircular,
    '@media (max-width: 359px)': { padding: '2px 10px' },
  },
  main: {
    flex: 1,
    width: '100%',
    maxWidth: '720px',
    margin: '0 auto',
    padding: '32px 24px 48px',
    [NARROW]: { padding: '20px 16px 32px' },
  },
  // The decoder sets its own widths.
  full: { maxWidth: '1920px' },
  parts: { marginBottom: '20px' },
  footer: {
    padding: '16px 24px',
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    textAlign: 'center',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorNeutralForeground3,
    '& a': { fontSize: 'inherit' },
    [BOTTOM_NAV]: { padding: '16px 16px calc(76px + env(safe-area-inset-bottom))' },
  },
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
    id === 'keying' ||
    id === 'prosigns' ||
    id === 'speed' ||
    id === 'options' ||
    PAGES.some((p) => p.id === id)
  )
    return id
  return 'home'
}

export function App() {
  const s = useStyles()
  const { settings, progress } = useData()
  const { theme, color } = settings
  const systemDark = useSystemDark()
  const dark = theme === 'dark' || (theme === 'system' && systemDark)
  const activeTheme = themeFor(color, dark)
  const [page, setPage] = useState(pageFromHash)
  const [level, setLevel] = useState<{ mode: Mode | 'codes'; level: number } | null>(null)
  const { practice, showInstall } = useDevice()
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

  useEffect(() => {
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    const background = activeTheme.colorNeutralBackground1
    document.documentElement.style.backgroundColor = background
    document.body.style.backgroundColor = background
    // The bars around the installed app.
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background)
  }, [dark, activeTheme])

  return (
    <FluentProvider theme={activeTheme}>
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
      ) : page === 'words' ? (
        <WordCopy onExit={() => (location.hash = 'practice')} />
      ) : (
        <div className={mergeClasses(s.root, showInstall && s.withBanner)}>
          <InstallBanner />
          <header className={s.header}>
            <Text as="h1" size={400} weight="bold" className={s.title}>
              <img src="./icon.svg" alt="" width={24} height={24} />
              Fieldcopy
            </Text>
            <nav className={s.topNav} aria-label="Pages">
              {PAGES.map((p) => (
                <Button
                  key={p.id}
                  as="a"
                  href={`#${address(p.id)}`}
                  appearance="subtle"
                  className={s.page}
                  icon={p.id === tab ? <span className={s.current}>{p.active}</span> : p.icon}
                  aria-current={p.id === tab ? 'page' : undefined}
                >
                  {p.name}
                </Button>
              ))}
            </nav>
            <SilentToggle />
            <Button
              as="a"
              href="#options"
              appearance="subtle"
              icon={page === 'options' ? <Settings24Filled className={s.current} /> : <Settings24Regular />}
              aria-label="Settings"
              title="Settings"
              aria-current={page === 'options' ? 'page' : undefined}
            />
          </header>
          <main className={mergeClasses(s.main, page === 'decoder' && s.full)}>
            <ErrorBoundary key={tab}>
              {page === 'home' ? <Home /> : null}
              {page === 'keyer' ? <KeyerPage /> : null}
              {page === 'decoder' ? <Decoder /> : null}
              {part && !asked ? (
                // Someone who came for the levels stays there.
                <Welcome
                  onDone={(experience) => experience === 'new' && page === 'practice' && (location.hash = 'learn')}
                />
              ) : part ? (
                <>
                  <Notice />
                  <TabList
                    className={s.parts}
                    appearance="filled-circular"
                    selectedValue={part}
                    onTabSelect={(_, d) => (location.hash = d.value as string)}
                  >
                    <Tab value="learn">Learn</Tab>
                    <Tab value="practice">Practice</Tab>
                  </TabList>
                  {part === 'learn' ? (
                    <Learn codes={page === 'prosigns'} onStart={(mode, l) => setLevel({ mode, level: l })} />
                  ) : (
                    <PracticePage />
                  )}
                </>
              ) : null}
              {page === 'reference' ? <Reference /> : null}
              {page === 'options' ? <Options /> : null}
            </ErrorBoundary>
          </main>
          <footer className={s.footer}>
            <Link href="https://github.com/marcusingramd/morse-trainer" target="_blank" rel="noreferrer">
              marcusingramd/morse-trainer
            </Link>{' '}
            on GitHub
            <div>Version {import.meta.env.VITE_VERSION}</div>
          </footer>
          <nav className={s.bottomNav}>
            {PAGES.map((p) => (
              <a
                key={p.id}
                href={`#${address(p.id)}`}
                className={s.bottomTab}
                aria-current={p.id === tab ? 'page' : undefined}
              >
                <span className={s.bottomIcon}>{p.id === tab ? p.active : p.icon}</span>
                {p.name}
              </a>
            ))}
          </nav>
        </div>
      )}
    </FluentProvider>
  )
}

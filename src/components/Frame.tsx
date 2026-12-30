import { useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react'
import { COMPACT, Icon, color, makeStyles, mergeClasses, type IconName } from '../ui'
import { applyTheme } from '../ui/theme'
import { useDevice } from '../lib/device'
import { useData } from '../lib/store'

export interface Page {
  id: string
  name: string
  icon: IconName
  active: IconName
}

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
    overflowY: 'auto',
    scrollbarWidth: 'none',
    backgroundColor: color.surfaceContainer,
    [COMPACT]: { display: 'none' },
  },
  logo: { display: 'flex', marginBottom: '20px', borderRadius: '12px' },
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
      gridAutoFlow: 'column',
      gridAutoColumns: 'minmax(0, 1fr)',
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
  // Some pages set their own widths.
  full: { maxWidth: '1920px', paddingTop: '24px' },
  footer: {
    padding: '16px 24px 24px',
    textAlign: 'center',
    fontSize: '12px',
    lineHeight: '20px',
    color: color.onSurfaceVariant,
    [COMPACT]: { paddingBottom: 'calc(20px + var(--navHeight))' },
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

/** Before anything is drawn, as the waterfall reads the colors from the page. */
export function useTheme() {
  const { theme, color: seed } = useData().settings
  const systemDark = useSystemDark()
  const dark = theme === 'dark' || (theme === 'system' && systemDark)
  useLayoutEffect(() => applyTheme(seed, dark), [seed, dark])
}

interface Props {
  pages: Page[]
  /** The page shown, or the one it belongs to. */
  current: string
  /** Where a page is, if not at its id. */
  address?: (id: string) => string
  /** Whether the page takes the whole width. */
  full: boolean
  banner?: ReactNode
  /** Shown before Settings, at the side and at the top. */
  sound?: { side: (item: string, icon: string) => ReactNode; top: ReactNode }
  footer: ReactNode
  children: ReactNode
}

/** The bars around every page. */
export function Frame({ pages, current, address = (id) => id, full, banner, sound, footer, children }: Props) {
  const s = useStyles()
  const { showInstall } = useDevice()
  const link = ({ id, name, icon, active }: Page) => (
    <a key={id} href={`#${address(id)}`} className={s.item} aria-current={id === current ? 'page' : undefined}>
      <span className={s.icon}>
        <Icon name={id === current ? active : icon} />
      </span>
      {name}
    </a>
  )
  const [first] = pages
  const settings = current === 'options'
  return (
    <div className={mergeClasses(s.root, !!banner && showInstall && s.withBanner)}>
      <div className={s.banner}>{banner}</div>
      <div className={s.rail}>
        <a href={`#${first.id}`} className={s.logo} aria-label="Fieldcopy" tabIndex={-1}>
          <img src="./icon.svg" alt="" width={40} height={40} />
        </a>
        <nav aria-label="Pages" style={{ width: '100%' }}>
          {pages.map(link)}
        </nav>
        <span className={s.space} />
        {sound?.side(s.item, s.icon)}
        {link({ id: 'options', name: 'Settings', icon: 'settings', active: 'settings_fill' })}
      </div>
      <header className={s.header}>
        <a
          href={`#${first.id}`}
          className={mergeClasses('text title-large', s.brand)}
          aria-label={`Fieldcopy, ${first.name.toLowerCase()}`}
        >
          <img src="./icon.svg" alt="" width={28} height={28} />
          Fieldcopy
        </a>
        {sound?.top}
        <a
          href="#options"
          className="icon-button state"
          aria-label="Settings"
          aria-current={settings ? 'page' : undefined}
        >
          <Icon name={settings ? 'settings_fill' : 'settings'} />
        </a>
      </header>
      <div className={s.content}>
        <main className={mergeClasses(s.main, full && s.full)}>{children}</main>
        <footer className={s.footer}>{footer}</footer>
      </div>
      <nav className={s.bottomNav} aria-label="Pages">
        {/* Home is the name at the top. */}
        {pages.filter((p) => p.id !== 'home').map(link)}
      </nav>
    </div>
  )
}

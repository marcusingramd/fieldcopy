import { useEffect, useState } from 'react'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { Frame, useTheme, type Page } from '../components/Frame'
import { Button, Confirm, Link, Message } from '../ui'
import { Decoder } from '../pages/Decoder'
import { Logbook } from '../pages/Logbook'
import { appState, fillScreen, setApp, tryModes, useApp } from './device'
import { History } from './History'
import { Licenses } from './Licenses'
import { Settings } from './Settings'
import { checkDaily, device } from './update'

const DECODER: Page = { id: 'decoder', name: 'Decoder', icon: 'headphones', active: 'headphones_fill' }
const LOGBOOK: Page = { id: 'logbook', name: 'Logbook', icon: 'list_alt', active: 'list_alt_fill' }
const HISTORY: Page = { id: 'history', name: 'History', icon: 'history', active: 'history_fill' }

const PAGES = { decoder: Decoder, logbook: Logbook, history: History, options: Settings, licenses: Licenses }
type Id = keyof typeof PAGES

const pageFromHash = (): Id => {
  const id = location.hash.slice(1)
  return Object.hasOwn(PAGES, id) ? (id as Id) : 'decoder'
}

export function App() {
  useTheme()
  const { history, update, passed } = useApp()
  const [page, setPage] = useState(pageFromHash)
  const [version, setVersion] = useState('')
  useEffect(() => {
    const onHash = () => {
      setPage(pageFromHash())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => {
    void device().then((d) => setVersion(d.version))
    void tryModes().catch(() => {})
    checkDaily().catch(() => {})
    if (appState().fullScreen) fillScreen(true)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F11') return
      e.preventDefault()
      fillScreen()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const Shown = PAGES[page]
  return (
    <>
      <Frame
        pages={history ? [DECODER, LOGBOOK, HISTORY] : [DECODER, LOGBOOK]}
        current={page === 'licenses' ? 'options' : page}
        full={page !== 'options' && page !== 'licenses'}
        footer={
          <>
            <Link href="https://fieldcopy.net/" external>
              fieldcopy.net
            </Link>
            <div>Version {version}</div>
          </>
        }
      >
        {update && update.version !== passed && (
          <div style={{ marginBottom: 16 }}>
            <Message
              actions={
                <>
                  <Button variant="text" onClick={() => setApp({ passed: update.version })}>
                    Not now
                  </Button>
                  <Button variant="text" href={update.url}>
                    Download
                  </Button>
                </>
              }
            >
              Version {update.version} is available.
            </Message>
          </div>
        )}
        <ErrorBoundary key={page}>
          <Shown />
        </ErrorBoundary>
      </Frame>
      <Confirm
        open={history === null}
        title="Keep a history?"
        action="Keep history"
        cancel="No"
        safe
        onConfirm={() => setApp({ history: true })}
        onClose={() => {
          // Also called after an answer.
          if (appState().history === null) setApp({ history: false })
        }}
      >
        Saves the text of everything you decode on this device, so that you can search it later. You can change this in
        Settings.
      </Confirm>
    </>
  )
}

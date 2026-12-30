const JUST_OPENED = 15_000
const CHECK_EVERY = 60 * 60 * 1000
/** How long a new version may take to arrive before reloading without it. */
const PATIENCE = 10_000

let waiting = false
/** Whether a new version has replaced this one, which can then load no more files. */
export const updateReady = () => waiting

/** Reloads after a failure, first fetching a new version if there is one, as that may have the fix. */
export async function reloadNewest() {
  const wait = new Promise((resolve) => setTimeout(resolve, PATIENCE))
  const fetched = async () => {
    const registration = await navigator.serviceWorker?.getRegistration()
    await registration?.update()
    const next = registration?.installing ?? registration?.waiting
    if (!next || waiting) return
    await new Promise<void>((resolve) => {
      next.addEventListener('statechange', () => {
        if (next.state === 'activated' || next.state === 'redundant') resolve()
      })
    })
  }
  await Promise.race([wait, fetched().catch(() => {})])
  location.reload()
}

/**
 * The offline copy is shown first, so a new version arrives while the old one is open.
 * This switches to it right after opening, or else on the next page change, but never during practice.
 */
export function keepUpdated() {
  const { serviceWorker } = navigator
  if (!serviceWorker) return
  // Without a controller this is the first visit, which is already up to date.
  let first = !serviceWorker.controller
  const opened = Date.now()

  const reload = () => {
    // Practice screens have no navigation bar, and the decoder is marked while in use.
    if (waiting && document.querySelector('nav') && !document.querySelector('[data-busy]')) location.reload()
  }
  serviceWorker.addEventListener('controllerchange', () => {
    if (first) return void (first = false)
    waiting = true
    if (Date.now() - opened < JUST_OPENED) reload()
  })
  // After the app has drawn the new page.
  window.addEventListener('hashchange', () => setTimeout(reload))

  let checked = opened
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - checked < CHECK_EVERY) return
    checked = Date.now()
    void serviceWorker.getRegistration().then((r) => r?.update().catch(() => {}))
  })
}

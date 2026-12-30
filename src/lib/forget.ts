import { dropKept } from '../decoder/kept'
import { clearDatabases } from './database'

/** Left for the page after it reloads, to say that it worked. */
export const DELETED = 'deleted'

/** Deletes all that was saved in this browser. The app's own files stay, so that it still opens offline. */
export async function deleteEverything() {
  dropKept()
  // Other tabs hear of this and start again, so that they don't save anything back. They get a moment for it.
  localStorage.clear()
  sessionStorage.clear()
  await new Promise((done) => setTimeout(done, 500))
  await clearDatabases()
  // The decoder's and the forecast's downloads.
  if ('caches' in window) await caches.delete('decoder')
  localStorage.clear()
  history.replaceState(DELETED, '')
  location.reload()
}

window.addEventListener('storage', (e) => {
  // Only when all of it is cleared.
  if (e.key !== null) return
  dropKept()
  location.reload()
})

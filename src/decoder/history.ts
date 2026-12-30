import { openDatabase } from '../lib/database'

/** What was decoded between starting and stopping. */
export interface Session {
  /** When it started, in milliseconds since 1970. */
  id: number
  to: number
  text: string
}

const STORE = 'sessions'
const access = openDatabase('fieldcopy-history', { [STORE]: { keyPath: 'id' } })
const SAVE_AFTER = 3000

/** Keeps the text of a session as it grows. */
export class Keeper {
  private readonly id = Date.now()
  private text = ''
  private timer: ReturnType<typeof setTimeout> | undefined

  add(text: string) {
    this.text += text
    if (this.text.trim()) this.timer ??= setTimeout(() => this.save(), SAVE_AFTER)
  }

  save() {
    clearTimeout(this.timer)
    this.timer = undefined
    const text = this.text.replace(/\s+/g, ' ').trim()
    if (text) void access(STORE, 'readwrite', (s) => s.put({ id: this.id, to: Date.now(), text })).catch(() => {})
  }
}

/** The latest first. */
export const loadSessions = async () => (await access<Session[]>(STORE, 'readonly', (s) => s.getAll())).reverse()
export const deleteSession = (id: number) => access(STORE, 'readwrite', (s) => s.delete(id))
export const deleteSessions = () => access(STORE, 'readwrite', (s) => s.clear())

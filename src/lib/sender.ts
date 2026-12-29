import { clock, sendCode } from './audio'
import { encodeAny, signals } from './morse'
import { getData } from './store'
import { ditLength } from './timing'

/** The next thing to send: a signal, a space (empty code) or something with no signal (null). */
export interface Token {
  length: number
  code: string | null
}

/** Letters in angle brackets, which are sent as one signal. */
const JOINED = '<[a-z]{1,4}>'
const JOINED_START = new RegExp(`^${JOINED}`, 'i')

/** Splits text into prosigns and what is between them. */
export const splitProsigns = (text: string) =>
  text
    .split(new RegExp(`(${JOINED})`, 'i'))
    .map((part, i) => ({ part, prosign: i % 2 === 1 }))
    .filter(({ part }) => part)

/** Reads a token from the text at `from`, or null if there is nothing complete there yet. */
export function tokenAt(text: string, from: number): Token | null {
  const rest = text.slice(from)
  if (!rest) return null
  const space = rest.match(/^\s+/)
  if (space) return { length: space[0].length, code: '' }
  const joined = rest.match(JOINED_START)
  if (joined) return { length: joined[0].length, code: signals(joined[0].toUpperCase())[0] }
  // Perhaps still being typed.
  if (/^<[a-z]{0,4}$/i.test(rest)) return null
  const char = String.fromCodePoint(rest.codePointAt(0)!)
  return { length: char.length, code: encodeAny(char) ?? null }
}

interface Handlers {
  /** Takes the next token, after which it can no longer be edited. */
  take: () => Token | null
  /** The signal now being sent, or null when there is no more to send. */
  onSignal: (code: string | null) => void
}

const LEAD = 0.02
/** How long before a character is due to take it from the text, in seconds. Longer than LEAD, or gaps would stretch. */
const AHEAD = 0.08

/** Sends text character by character while it is still being typed. */
export class Sender {
  private timer = 0
  private running = false
  private paused = false
  private endedAt = -Infinity
  private gap = 3
  private cut = () => {}

  constructor(private handlers: Handlers) {}

  /** Call when there may be more to send. */
  poke() {
    if (!this.running && !this.paused) this.next()
  }

  pause(paused: boolean) {
    this.paused = paused
    this.poke()
  }

  /** Stops at once. */
  reset() {
    window.clearTimeout(this.timer)
    this.cut()
    this.running = false
    this.endedAt = -Infinity
    this.gap = 3
    this.handlers.onSignal(null)
  }

  private next() {
    const { settings } = getData()
    const dit = ditLength(settings.keying)
    let token = this.paused ? null : this.handlers.take()
    while (token && !token.code) {
      if (token.code === '') this.gap = 7
      token = this.handlers.take()
    }
    if (!token?.code) {
      this.running = false
      return this.handlers.onSignal(null)
    }
    this.running = true
    const now = clock(settings)
    const start = Math.max(now + LEAD, this.endedAt + this.gap * dit)
    const { end, cut } = sendCode(token.code, start, dit, settings)
    this.cut = cut
    this.endedAt = end
    this.gap = 3
    this.handlers.onSignal(token.code)
    this.timer = window.setTimeout(() => this.next(), (end + 3 * dit - now - AHEAD) * 1000)
  }
}

import { clock, sendCode } from './audio'
import { ALL_CODES } from './codes'
import { encodeAny, signals } from './morse'
import { getData } from './store'
import { ditLength } from './timing'

/** The next thing to send: a signal, a space (empty code) or something with no signal (null). */
export interface Token {
  length: number
  code: string | null
  prosign?: boolean
}

/** Letters in angle brackets, which are sent as one signal. */
const JOINED = /^<[a-z]{1,4}>/i

/** Prosigns that need no brackets as a word of their own. AS does, being an ordinary word too. */
const WORDS = ALL_CODES.filter((c) => c.id.startsWith('<') && c.id !== '<AS>').map((c) => c.id.slice(1, -1))

const startsWord = (text: string, at: number) => at === 0 || /\s/.test(text[at - 1])

/**
 * Reads a token from the text at `from`, or null if there is nothing complete there yet.
 * `settled` means typing has stopped for now, so a word at the end is taken as it stands.
 */
export function tokenAt(text: string, from: number, settled: boolean): Token | null {
  const rest = text.slice(from)
  if (!rest) return null
  const space = rest.match(/^\s+/)
  if (space) return { length: space[0].length, code: '' }
  const joined = rest.match(JOINED)
  if (joined) return { length: joined[0].length, code: signals(joined[0].toUpperCase())[0], prosign: true }
  // Perhaps still being typed.
  if (/^<[a-z]{0,4}$/i.test(rest)) return null
  if (startsWord(text, from)) {
    const word = rest.match(/^\S+/)![0].toUpperCase()
    const ended = settled || word.length < rest.length
    if (ended && WORDS.includes(word)) return { length: word.length, code: signals(`<${word}>`)[0], prosign: true }
    if (!ended && WORDS.some((w) => w.startsWith(word))) return null
  }
  const char = String.fromCodePoint(rest.codePointAt(0)!)
  return { length: char.length, code: encodeAny(char) ?? null }
}

/** Where a prosign starts and ends in the text. */
export type Range = [start: number, end: number]

/** The prosigns still to be sent from `from` on. */
export function prosignsFrom(text: string, from: number): Range[] {
  const found: Range[] = []
  for (let at = from; at < text.length;) {
    const token = tokenAt(text, at, false)
    if (token?.prosign) found.push([at, at + token.length])
    at += token?.length ?? 1
  }
  return found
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

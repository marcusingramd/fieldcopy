import { sidetoneOff, sidetoneOn } from './audio'
import { getData } from './store'
import { ditLength, type Kind, type Mark } from './timing'

export type Contact = 'straight' | 'dit' | 'dah'

interface Handlers {
  /** The signal so far, and whether a tone is on. */
  onSignal: (code: string, on: boolean) => void
  /** A pause ended the character. */
  onChar: (code: string, marks: Mark[]) => void
  /** The length of a tone or of the silence before it, in seconds. */
  onTiming: (kind: Kind, seconds: number) => void
  /** Whether more is clearly to come, so a slow pause should not end the character. */
  isUnfinished: (code: string) => boolean
  /** A longer pause ended the word. */
  onWord: () => void
}

// Between the standard gaps of 1, 3 and 7 dits, so standard timing is read correctly.
const CHAR_GAP = 2.4
const WORD_GAP = 5
/** Seconds allowed when a character is clearly unfinished. */
const PATIENCE = 0.5

/** Turns key presses into signals: a straight key by timing, paddles by an iambic keyer. */
export class Keyer {
  private code = ''
  private timer = 0
  private wordTimer = 0
  private marks: Mark[] = []
  /** When the character's first tone began, and when the last tone ended. */
  private startedAt = 0
  private endedAt = 0
  private wordEnded = false

  // Straight key
  private downAt = 0
  /** Estimated dit length, which follows the operator's own speed. */
  private unit = 0

  // Paddles
  private held = { dit: false, dah: false }
  private queued = { dit: false, dah: false }
  private sending = false
  private last: 'dit' | 'dah' = 'dah'

  constructor(private handlers: Handlers) {}

  private get dit() {
    return ditLength(getData().settings.keying)
  }

  private get dahLength() {
    return getData().settings.keying.dahLength
  }

  /** Call before adding to `code`. */
  private toneStarts() {
    const now = performance.now()
    if (this.endedAt) {
      this.handlers.onTiming(this.code ? 'element' : this.wordEnded ? 'word' : 'letter', (now - this.endedAt) / 1000)
    }
    this.wordEnded = false
    if (!this.code) {
      this.marks = []
      this.startedAt = now
    }
    return now
  }

  private toneEnded(isDah: boolean, startedAt: number, length: number) {
    this.endedAt = startedAt + length * 1000
    this.marks.push({ start: (startedAt - this.startedAt) / 1000, length })
    this.handlers.onTiming(isDah ? 'dah' : 'dit', length)
  }

  press(contact: Contact) {
    if (contact === 'straight') {
      if (this.downAt) return
      this.clearTimers()
      this.downAt = this.toneStarts()
      sidetoneOn(getData().settings)
      this.handlers.onSignal(this.code, true)
      return
    }
    if (this.held[contact]) return
    this.held[contact] = true
    this.queued[contact] = true
    if (!this.sending) this.next()
  }

  release(contact: Contact) {
    if (contact !== 'straight') {
      this.held[contact] = false
      return
    }
    if (!this.downAt) return
    const startedAt = this.downAt
    const length = (performance.now() - startedAt) / 1000
    this.downAt = 0
    sidetoneOff()
    this.unit ||= this.dit
    // The dividing line sits midway, as a ratio, between a dit and a dah.
    const isDah = length >= this.unit * Math.sqrt(this.dahLength)
    const estimate = isDah ? length / this.dahLength : length
    this.unit = Math.min(this.dit * 1.25, Math.max(this.dit / 2, this.unit * 0.75 + estimate * 0.25))
    this.toneEnded(isDah, startedAt, length)
    this.code += isDah ? '-' : '.'
    this.handlers.onSignal(this.code, false)
    // Clipped dits do not mean the gaps are short too.
    this.waitForChar(Math.max(this.unit, this.dit))
  }

  /** Sends the next element. Squeezing both paddles alternates. */
  private next() {
    const wants = (c: 'dit' | 'dah') => this.held[c] || this.queued[c]
    const other = this.last === 'dit' ? 'dah' : 'dit'
    const element = wants(other) ? other : wants(this.last) ? this.last : null
    if (!element) {
      this.sending = false
      // One dit of silence has already passed.
      this.waitForChar(this.dit, this.dit)
      return
    }
    this.clearTimers()
    this.sending = true
    this.last = element
    this.queued[element] = false
    const length = element === 'dit' ? this.dit : this.dit * this.dahLength
    const startedAt = this.toneStarts()
    sidetoneOn(getData().settings, length)
    this.code += element === 'dit' ? '.' : '-'
    this.handlers.onSignal(this.code, true)
    this.timer = window.setTimeout(() => {
      this.toneEnded(element === 'dah', startedAt, length)
      this.handlers.onSignal(this.code, false)
      this.timer = window.setTimeout(() => this.next(), this.dit * 1000)
    }, length * 1000)
  }

  private waitForChar(unit: number, passed = 0) {
    this.clearTimers()
    const charGap = Math.max(CHAR_GAP * unit, this.handlers.isUnfinished(this.code) ? PATIENCE : 0) - passed
    const wordGap = Math.max(WORD_GAP * unit, charGap + passed + unit) - passed
    this.timer = window.setTimeout(() => {
      const code = this.code
      this.code = ''
      this.last = 'dah'
      this.handlers.onSignal('', false)
      this.handlers.onChar(code, this.marks)
    }, charGap * 1000)
    this.wordTimer = window.setTimeout(() => {
      this.wordEnded = true
      this.handlers.onWord()
    }, wordGap * 1000)
  }

  private clearTimers() {
    window.clearTimeout(this.timer)
    window.clearTimeout(this.wordTimer)
  }

  /** Lets go of everything and drops the unfinished character. */
  reset() {
    this.clearTimers()
    sidetoneOff()
    this.code = ''
    this.downAt = 0
    this.endedAt = 0
    this.wordEnded = false
    this.held = { dit: false, dah: false }
    this.queued = { dit: false, dah: false }
    this.sending = false
    this.last = 'dah'
    this.handlers.onSignal('', false)
  }
}

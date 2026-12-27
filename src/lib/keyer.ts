import { sidetoneOff, sidetoneOn } from './audio'
import { getData } from './store'

export type Contact = 'straight' | 'dit' | 'dah'

interface Handlers {
  /** The signal so far, and whether a tone is on. */
  onSignal: (code: string, on: boolean) => void
  /** A pause ended the character. */
  onChar: (code: string) => void
  /** A longer pause ended the word. */
  onWord: () => void
}

// Pauses are generous, so beginners are not cut off mid-character.
const CHAR_GAP = { dits: 3, min: 0.45 }
const WORD_GAP = { dits: 7, min: 1.4 }

/** Turns key presses into signals: a straight key by timing, paddles by an iambic keyer. */
export class Keyer {
  private code = ''
  private timer = 0
  private wordTimer = 0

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
    return 1.2 / getData().settings.keying.wpm
  }

  private get dahLength() {
    return getData().settings.keying.dahLength
  }

  press(contact: Contact) {
    if (contact === 'straight') {
      if (this.downAt) return
      this.clearTimers()
      this.downAt = performance.now()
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
    const length = (performance.now() - this.downAt) / 1000
    this.downAt = 0
    sidetoneOff()
    this.unit ||= this.dit
    // The dividing line sits midway, as a ratio, between a dit and a dah.
    const isDah = length >= this.unit * Math.sqrt(this.dahLength)
    const estimate = isDah ? length / this.dahLength : length
    this.unit = Math.min(this.dit * 1.25, Math.max(this.dit / 2, this.unit * 0.75 + estimate * 0.25))
    this.code += isDah ? '-' : '.'
    this.handlers.onSignal(this.code, false)
    this.waitForChar(this.unit)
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
    sidetoneOn(getData().settings, length)
    this.code += element === 'dit' ? '.' : '-'
    this.handlers.onSignal(this.code, true)
    this.timer = window.setTimeout(() => {
      this.handlers.onSignal(this.code, false)
      this.timer = window.setTimeout(() => this.next(), this.dit * 1000)
    }, length * 1000)
  }

  private waitForChar(unit: number, passed = 0) {
    this.clearTimers()
    const charGap = Math.max(CHAR_GAP.dits * unit, CHAR_GAP.min) - passed
    const wordGap = Math.max(WORD_GAP.dits * unit, WORD_GAP.min) - passed
    this.timer = window.setTimeout(() => {
      const code = this.code
      this.code = ''
      this.last = 'dah'
      this.handlers.onSignal('', false)
      this.handlers.onChar(code)
    }, charGap * 1000)
    this.wordTimer = window.setTimeout(() => this.handlers.onWord(), wordGap * 1000)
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
    this.held = { dit: false, dah: false }
    this.queued = { dit: false, dah: false }
    this.sending = false
    this.last = 'dah'
    this.handlers.onSignal('', false)
  }
}

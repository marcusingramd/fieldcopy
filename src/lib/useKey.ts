import { useEffect, useRef, useState } from 'react'
import { Keyer, type Contact } from './keyer'
import { useData } from './store'
import type { Kind, Mark } from './timing'

interface Handlers {
  onChar: (code: string, marks: Mark[]) => void
  onWord: () => void
  onTiming: (kind: Kind, seconds: number) => void
  isUnfinished?: (code: string) => boolean
}

/** Keying with the chosen keys while `active`, or by calling `press` and `release`. */
export function useKey(active: boolean, handlers: Handlers) {
  const { keying } = useData().settings
  const [signal, setSignal] = useState({ code: '', on: false })
  const [down, setDown] = useState<Contact[]>([])
  const latest = useRef(handlers)
  useEffect(() => {
    latest.current = handlers
  })

  const [keyer] = useState(
    () =>
      new Keyer({
        onSignal: (code, on) => setSignal({ code, on }),
        onChar: (code, marks) => latest.current.onChar(code, marks),
        onTiming: (kind, seconds) => latest.current.onTiming(kind, seconds),
        isUnfinished: (code) => !!latest.current.isUnfinished?.(code),
        onWord: () => latest.current.onWord(),
      }),
  )

  const press = (contact: Contact) => {
    keyer.press(contact)
    setDown((d) => (d.includes(contact) ? d : [...d, contact]))
  }
  const release = (contact: Contact) => {
    keyer.release(contact)
    setDown((d) => d.filter((c) => c !== contact))
  }

  // Raw listeners, because keying needs releases and may use Ctrl or Shift.
  useEffect(() => {
    if (!active) return
    const contactFor = (code: string): Contact | null => {
      if (keying.type === 'straight') return code === keying.straight.code ? 'straight' : null
      return code === keying.dit.code ? 'dit' : code === keying.dah.code ? 'dah' : null
    }
    /** A button reached with Tab keeps Space and Enter. One that was clicked does not need them. */
    const forButton = (e: KeyboardEvent) =>
      (e.key === ' ' || e.key === 'Enter') &&
      !!(e.target as HTMLElement).matches?.(':is(button, a, input, [role]):focus-visible')
    /** What is typed into a field isn't keyed. */
    const forText = (e: KeyboardEvent) => (e.target as HTMLElement).matches?.('input:not([type=range]), textarea')
    const onDown = (e: KeyboardEvent) => {
      const contact = contactFor(e.code)
      if (!contact || forButton(e) || forText(e)) return
      e.preventDefault()
      if (!e.repeat) press(contact)
    }
    const onUp = (e: KeyboardEvent) => {
      const contact = contactFor(e.code)
      if (!contact) return
      if (forText(e) && !down.includes(contact)) return
      release(contact)
      if (!forButton(e)) e.preventDefault()
    }
    const onBlur = () => {
      keyer.reset()
      setDown([])
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', onBlur)
    }
  })

  // The same when the key type changes, or a held key would never be released.
  useEffect(() => {
    setDown([])
    return () => keyer.reset()
  }, [keyer, active, keying.type])

  return { signal, down, press, release }
}

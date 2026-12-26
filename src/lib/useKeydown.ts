import { useEffect, useRef } from 'react'

/** Window key handler that always sees the latest render. Skips shortcuts and held keys. */
export function useKeydown(handler: (e: KeyboardEvent) => void) {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) ref.current(e)
    }
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])
}

/** True when a toolbar button has focus and should handle Enter and Space itself. */
export const inToolbar = (e: KeyboardEvent) => !!(e.target as HTMLElement).closest?.('[data-toolbar]')

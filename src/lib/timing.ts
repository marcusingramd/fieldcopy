import type { KeyingSettings } from './store'

export type Kind = 'dit' | 'dah' | 'element' | 'letter' | 'word'

/** Standard lengths in dits, and how often each occurs in PARIS, the word that defines WPM. */
export const STANDARD: Record<Kind, { name: string; dits: number; count: number }> = {
  dit: { name: 'Dit', dits: 1, count: 10 },
  dah: { name: 'Dah', dits: 3, count: 4 },
  element: { name: 'Gap in letter', dits: 1, count: 9 },
  letter: { name: 'Letter gap', dits: 3, count: 4 },
  word: { name: 'Word gap', dits: 7, count: 1 },
}
export const KINDS = Object.keys(STANDARD) as Kind[]

/** One tone of a character, in seconds from the character's start. */
export interface Mark {
  start: number
  length: number
}

export interface Timing {
  /** The latest lengths of each kind, in seconds. */
  recent: Record<Kind, number[]>
  /** The last character keyed. */
  last: { code: string; marks: Mark[] } | null
}

const RECENT = 12
/** Anything this many times too long is a rest, not timing. */
const REST = { dit: Infinity, dah: Infinity, element: Infinity, letter: 5, word: 3 }

export const emptyTiming = (): Timing => ({
  recent: { dit: [], dah: [], element: [], letter: [], word: [] },
  last: null,
})

export const ditLength = ({ wpm }: Pick<KeyingSettings, 'wpm'>) => 1.2 / wpm

export function addTiming(timing: Timing, kind: Kind, seconds: number, dit: number): Timing {
  if (seconds > STANDARD[kind].dits * dit * REST[kind]) return timing
  return { ...timing, recent: { ...timing.recent, [kind]: [...timing.recent[kind], seconds].slice(-RECENT) } }
}

/** The usual length, ignoring the odd slip. Null before there is any. */
export function typical(lengths: number[]): number | null {
  if (!lengths.length) return null
  const sorted = [...lengths].sort((a, b) => a - b)
  const middle = sorted.length / 2
  return (sorted[Math.floor(middle)] + sorted[Math.ceil(middle) - 1]) / 2
}

/** Speed as keyed, from everything measured so far. */
export function keyedWpm({ recent }: Timing): number | null {
  let dits = 0
  let seconds = 0
  for (const kind of KINDS) {
    const length = typical(recent[kind])
    if (length === null) continue
    dits += STANDARD[kind].count * STANDARD[kind].dits
    seconds += STANDARD[kind].count * length
  }
  return seconds ? (1.2 * dits) / seconds : null
}

/** How the character would be keyed at the standard timing. */
export function standardMarks(code: string, dit: number): Mark[] {
  let start = 0
  return [...code].map((c) => {
    const mark = { start, length: (c === '-' ? 3 : 1) * dit }
    start += mark.length + dit
    return mark
  })
}

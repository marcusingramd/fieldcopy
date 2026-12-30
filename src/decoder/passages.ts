import type { DecoderMode } from '../lib/store'

/** Final text as it came. */
export interface Heard {
  /** Seconds from the start of the recording. */
  at: number
  text: string
  hz: number | null
  wpm: number | null
  /** Seconds since its last letter was sent. Older recordings don't have it. */
  ago?: number
}

/** A short stretch of a recording, to be listened to and corrected. */
export interface Passage {
  from: number
  to: number
  decoded: string
  text: string
  /** Whether someone listened and says the text is right. */
  checked: boolean
}

/** How long a letter usually took to become final, for recordings that don't say. */
const USUAL_AGO: Record<DecoderMode, number> = { fast: 1.6, conversation: 2.7, accurate: 6.7 }
/** A silence that ends a passage. */
const PAUSE = 2.5
/** Seconds after which a passage ends at the next space, or anywhere. */
const LONG = 7
const LONGEST = 12
/** A letter's time is near its end, so its sound begins up to this much earlier. */
const LETTER = 1.2
const AFTER = 0.4

/** Splits a recording where words end. */
export function toPassages(heard: Heard[], pending: string, mode: DecoderMode, seconds: number): Passage[] {
  const chars = [...heard, { at: seconds, text: pending, ago: 0 }].flatMap(({ at, text, ago = USUAL_AGO[mode] }) =>
    [...text].map((char) => ({ char, time: at - ago })),
  )
  const groups: (typeof chars)[] = []
  let spaced = false
  for (const c of chars) {
    // Sent before the recording began.
    if (c.time < 0) continue
    if (c.char === ' ') {
      groups.at(-1)?.push(c)
      spaced = true
      continue
    }
    const group = groups.at(-1)
    const last = group?.findLast((x) => x.char !== ' ')
    const long = group ? c.time - group[0].time : 0
    if (group && last && c.time - last.time < PAUSE && long < (spaced ? LONG : LONGEST)) group.push(c)
    else groups.push([c])
    spaced = false
  }
  let before = 0
  return groups.map((group) => {
    const end = group.findLast((c) => c.char !== ' ')!.time
    const decoded = group
      .map((c) => c.char)
      .join('')
      .replace(/ +/g, ' ')
      .trim()
    const from = Math.max(0, before, group[0].time - LETTER)
    before = end
    const round = (x: number) => Math.round(x * 100) / 100
    return { from: round(from), to: round(Math.min(seconds, end + AFTER)), decoded, text: decoded, checked: false }
  })
}

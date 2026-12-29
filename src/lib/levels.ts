import { ALL_CHARS, DIGITS, LETTERS } from './morse'
import type { Progress, Stats } from './store'

export type Mode = 'simple' | 'koch'

export const MODES: Record<Mode, { name: string; levels: string[] }> = {
  simple: {
    name: 'Simple to complex',
    levels: ['ET', 'AIMN', 'SURW', 'DKGO', 'HVFL', 'PJBX', 'CYZQ', '123', '456', '7890', '.,?', '/='],
  },
  koch: {
    name: 'Koch',
    levels: ['KM', 'URE', 'SNA', 'PTL', 'WI.', 'JZ=', 'FOY', ',VG', '5/Q', '92H', '38B', '?47', 'C1D', '60X'],
  },
}

export const PROMPTS = 20
export const PASS = 0.9

const RECENT = 10
const MIN_ATTEMPTS = 8

export function isMastered(progress: Progress, char: string): boolean {
  const recent = progress.chars[char]?.recent ?? ''
  if (recent.length < MIN_ATTEMPTS) return false
  return [...recent].filter((r) => r === '1').length / recent.length >= PASS
}

export const masteredCount = (progress: Progress) => ALL_CHARS.filter((c) => isMastered(progress, c)).length

/** Silent answers only mark an item as met, because mastery means knowing it by ear. */
function record(prev: Stats | undefined, correct: boolean, silent: boolean): Stats {
  const stats = prev ?? { seen: 0, correct: 0, recent: '' }
  if (silent) return stats
  return {
    seen: stats.seen + 1,
    correct: stats.correct + (correct ? 1 : 0),
    recent: (stats.recent + (correct ? '1' : '0')).slice(-RECENT),
  }
}

export const recordAnswer = (progress: Progress, char: string, correct: boolean, silent: boolean): Progress => ({
  ...progress,
  chars: { ...progress.chars, [char]: record(progress.chars[char], correct, silent) },
})

export const recordCode = (progress: Progress, id: string, correct: boolean, silent: boolean): Progress => ({
  ...progress,
  codes: { ...progress.codes, [id]: record(progress.codes[id], correct, silent) },
})

/** A level is done once passed, or once its characters are mastered through the other mode. */
export function isDone(progress: Progress, mode: Mode, level: number): boolean {
  return (
    (progress.scores[mode][level] ?? 0) >= PASS || [...MODES[mode].levels[level]].every((c) => isMastered(progress, c))
  )
}

export function isUnlocked(progress: Progress, mode: Mode, level: number): boolean {
  return (
    progress.experience === 'alphabet' ||
    level === 0 ||
    isDone(progress, mode, level) ||
    isDone(progress, mode, level - 1)
  )
}

/** Every letter and number and whatever else was met, or for beginners only the characters met so far and the first level's. */
export function knownChars(progress: Progress): string[] {
  if (progress.experience !== 'new') {
    return ALL_CHARS.filter((c) => LETTERS.includes(c) || DIGITS.includes(c) || progress.chars[c])
  }
  const first = [...MODES[progress.mode].levels[0]]
  const seen = ALL_CHARS.filter((c) => progress.chars[c])
  return seen.length >= first.length ? seen : [...new Set([...seen, ...first])]
}

export function poolFor(mode: Mode, level: number): string[] {
  return [...MODES[mode].levels.slice(0, level + 1).join('')]
}

function pickWeighted(chars: string[], weight: (c: string) => number): string {
  let r = Math.random() * chars.reduce((sum, c) => sum + weight(c), 0)
  for (const c of chars) if ((r -= weight(c)) <= 0) return c
  return chars[chars.length - 1]
}

/** Picks a character at random, weakest most often. */
export function pickReview(progress: Progress, chars: string[]): string {
  return pickWeighted(chars, (c) => {
    const s = progress.chars[c]
    return s?.seen ? 1.2 - s.correct / s.seen : 1
  })
}

/** Over half the prompts are new characters; the rest review earlier ones, weakest most often. */
export function buildPrompts(progress: Progress, mode: Mode, level: number): string[] {
  const fresh = [...MODES[mode].levels[level]]
  const review = poolFor(mode, level).slice(0, -fresh.length)
  const freshCount = review.length ? Math.round(PROMPTS * 0.6) : PROMPTS
  const left = new Map<string, number>()
  const add = (c: string) => left.set(c, (left.get(c) ?? 0) + 1)
  for (let i = 0; i < freshCount; i++) add(fresh[i % fresh.length])
  for (let i = freshCount; i < PROMPTS; i++) add(pickReview(progress, review))

  const prompts: string[] = []
  while (prompts.length < PROMPTS) {
    const last = prompts.at(-1)
    let options = [...left.keys()].filter((c) => left.get(c)!)
    // Never three of the same in a row while there is an alternative.
    if (last && last === prompts.at(-2) && options.length > 1) options = options.filter((c) => c !== last)
    const next = pickWeighted(options, (c) => left.get(c)!)
    left.set(next, left.get(next)! - 1)
    prompts.push(next)
  }
  return prompts
}

import { MORSE } from '../lib/morse'
import type { Copy } from './copy'

export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)))
    row = next
  }
  return row[b.length]
}

/** Whether two words could be the same one, read differently. */
export function similar(a: string, b: string): boolean {
  const [x, y] = [a, b].map((t) => t.replaceAll(' ', ''))
  const most = Math.max(x.length, y.length)
  return x === y || (most > 2 && distance(x, y) <= Math.max(1, Math.floor(most / 3)))
}

/** How often a letter is right for each digit of confidence. The model is surer than it should be. */
const right = (digit: string) => (digit === '9' ? 0.97 : digit > '5' ? 0.7 : 0.5)

// Scores are logarithms of how likely it is that something sent was read as it was.
/** For a wrong letter that is one signal away, and for any other. */
const NEAR = -1.5
const FAR = -4
const MISSED = -4
const EXTRA = -2.5
/** A copy this far off says nothing, as it is probably something else. */
const WORST = -10

const alike = new Map<string, boolean>()
function isNear(a: string, b: string): boolean {
  const key = a + b
  let near = alike.get(key)
  if (near === undefined) alike.set(key, (near = distance(MORSE[a] ?? '', MORSE[b] ?? '') < 2))
  return near
}

interface Cell {
  char: string
  sure: string
  /** Whether a space comes before it. */
  spaced: boolean
}

const cells = ({ text, sure }: Copy): Cell[] =>
  [...text].flatMap((char, i) => (char === ' ' ? [] : [{ char, sure: sure[i] ?? '9', spaced: text[i - 1] === ' ' }]))

/** How likely some letters were read as others, and which was read as which. */
function match(sent: Cell[], read: Cell[]): { score: number; pairs: [number, number][] } {
  const width = read.length + 1
  const best = new Float64Array((sent.length + 1) * width)
  for (let i = 0; i <= sent.length; i++)
    for (let j = 0; j < width; j++) {
      if (!i && !j) continue
      best[i * width + j] = Math.max(
        i ? best[(i - 1) * width + j] + MISSED : -Infinity,
        j ? best[i * width + j - 1] + EXTRA + Math.log(1 - right(read[j - 1].sure)) / 2 : -Infinity,
        i && j ? best[(i - 1) * width + j - 1] + step(sent[i - 1], read[j - 1]) : -Infinity,
      )
    }
  const pairs: [number, number][] = []
  let [i, j] = [sent.length, read.length]
  while (i || j) {
    const here = best[i * width + j]
    if (i && j && here === best[(i - 1) * width + j - 1] + step(sent[i - 1], read[j - 1])) pairs.push([--i, --j])
    else if (i && here === best[(i - 1) * width + j] + MISSED) pairs.push([--i, -1])
    else pairs.push([-1, --j])
  }
  return { score: best[best.length - 1], pairs: pairs.reverse() }
}

function step(sent: Cell, read: Cell): number {
  const p = right(read.sure)
  return sent.char === read.char ? Math.log(p) : Math.log(1 - p) + (isNear(sent.char, read.char) ? NEAR : FAR)
}

const textOf = (list: Cell[]) => list.map((c, i) => (c.spaced && i ? ' ' : '') + c.char).join('')

/** The latest copies say enough, and keep the time in check. */
const MOST = 24

/**
 * What was most likely sent, given several readings of it. It can be better than each of them, as every letter can come
 * from another one. `worth` is added for a text that is likely in itself.
 */
export function likeliest(all: Copy[], worth: (text: string) => number = () => 0): Copy | null {
  const copies = all.slice(-MOST).map(cells)
  if (!copies.length) return null
  const total = (sent: Cell[]) =>
    copies.reduce((sum, read) => sum + Math.max(WORST, match(sent, read).score), worth(textOf(sent)))
  let best = copies[0]
  let score = -Infinity
  const tried = new Set<string>()
  const attempt = (sent: Cell[], margin = 0) => {
    const text = textOf(sent)
    if (!sent.length || tried.has(text)) return
    tried.add(text)
    const points = total(sent)
    if (points > score + margin) {
      score = points
      best = sent
    }
  }
  // Of two that are about as likely, the latest.
  copies.toReversed().forEach((c) => attempt(c, 1))
  // Then letter by letter, with what the other copies have there.
  for (let changed = true; changed;) {
    changed = false
    const from = best
    for (const read of copies) {
      const { score: fits, pairs } = match(from, read)
      if (fits <= WORST) continue
      let at = 0
      for (const [i, j] of pairs) {
        if (i >= 0) at = i + 1
        if (i >= 0 && j >= 0 && from[i].char === read[j].char) continue
        const next = from.slice()
        if (i >= 0 && j >= 0) next[i] = { ...read[j], spaced: from[i].spaced }
        else if (i >= 0) next.splice(i, 1)
        else next.splice(at, 0, read[j])
        attempt(next, 0.5)
      }
    }
    changed = best !== from
  }
  // Each letter is as sure as the surest copy that has it.
  const sure = best.map((c) => c.sure)
  for (const read of copies)
    for (const [i, j] of match(best, read).pairs)
      if (i >= 0 && j >= 0 && best[i].char === read[j].char && read[j].sure > sure[i]) sure[i] = read[j].sure
  return { text: textOf(best), sure: best.map((c, i) => (c.spaced && i ? '9' : '') + sure[i]).join('') }
}

/** Splits something of several words into the times it was sent, if it was sent more than once. */
export function copiesOf(words: Copy[]): Copy[] {
  const whole = (part: Copy[]): Copy => ({
    text: part.map((w) => w.text).join(' '),
    sure: part.map((w) => w.sure).join('9'),
  })
  for (let n = words.length; n > 1; n--) {
    const parts = split(words, n)
    if (parts) return parts.map(whole)
  }
  return [whole(words)]
}

/** Splits words into so many parts that are alike, which can have spaces in other places. */
function split(words: Copy[], count: number): Copy[][] | null {
  const size = words.reduce((sum, w) => sum + w.text.length, 0) / count
  const parts: Copy[][] = [[]]
  let letters = 0
  for (const w of words) {
    if (parts.length < count && letters && letters + w.text.length / 2 > size * parts.length) parts.push([])
    parts.at(-1)!.push(w)
    letters += w.text.length
  }
  const text = (part: Copy[]) => part.map((w) => w.text).join('')
  if (parts.length < count || parts.some((p) => text(p).length < 2)) return null
  return parts.every((p, i) => !i || similar(text(p), text(parts[i - 1]))) ? parts : null
}

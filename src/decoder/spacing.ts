import type { Letter, Reading } from './reader'
import { ABBREVIATIONS } from './plain'
import { VOCABULARY, isWord } from './vocabulary'

/** Longest word to look for. */
const LONGEST = 14
/** Seconds of silence that always end a word. */
const REST = 1.5
/** How likely another station must be to start here, for its first word to be kept apart. */
const SURE = 0.5
const PAUSE = 0.4
/** What it costs to add a space where none was heard, and to leave out one that was. */
const ADD = 3
const DROP = 4
/** Extra for adding a space next to a word that is not known, or every long word would be cut at the words inside it. */
const STRANGE = 5
/** Extra for making another word of two that were heard apart, as MATES of MAT ES. */
const JOINED = 2
/** Extra for each space left out of a word that is not known, or garbled letters would all run together. */
const GLUED = 3

const CALL = /^(?:[A-Z]{1,2}|[0-9][A-Z]|[A-Z][0-9])[0-9]{1,2}[A-Z]{1,3}$/
const CALLING = /^(?:[A-Z]{1,2}|[0-9][A-Z]|[A-Z][0-9])[0-9]{1,2}[A-Z]/
/** For cutting a run such as K1ABCDEW2XYZ anywhere but around the DE. */
const RUN_ON = 6
/** What a DE before a known callsign makes up for, so that it is found after garbled letters too. */
const SIGNS = 10
/** For adding a space inside a known callsign. */
const BROKEN = 4
const REPORT = /^[1-5][1-9N][9N]$/
const NUMBER = /^[0-9]+[A-Z]?$/
/** Often sent as a word of their own. */
const ALONE = new Set('AEKRU')

/** Comes before a name, so what follows need not be a known word. */
const DEAR = 'DR'
/** These do too. What they introduce in one piece is not cut at the words inside it, as TAKES HI. */
const INTRODUCES = new Set(['NAME', 'OP', 'QTH'])
const BETWEEN = new Set(['IS', 'HR', 'NR', 'ST', 'SAN'])
const INTRODUCED = 7

export interface Spaced {
  letters: Letter[]
  /** Where each letter was before, or -1 for a space that was added. */
  from: number[]
}

/** Whether a callsign has taken letters from the DE between it and the next one. */
function runOn(piece: string, rest: string, spaced: boolean): boolean {
  const [call, next] = piece.endsWith('DE')
    ? [piece.slice(0, -2), rest]
    : piece.endsWith('D') && rest.startsWith('E') && !spaced
      ? [piece.slice(0, -1), rest.slice(1)]
      : ['', '']
  return CALL.test(call) && CALLING.test(next) && !next.startsWith(call)
}

const isCall = (text: string) => text.length > 3 && CALL.test(text)
const CLOSING = 'TU'

/** Whether a callsign that is heard on its own elsewhere has run together with the TU after it. */
const closes = (piece: string, heard: Map<string, number>) =>
  piece.endsWith(CLOSING) && !heard.has(piece) && isCall(piece.slice(0, -2)) && heard.has(piece.slice(0, -2))

/** The callsign heard on its own elsewhere that some letters start with, if any. */
const known = (rest: string, heard: Map<string, number>) =>
  [6, 5, 4].map((n) => rest.slice(0, n)).find((call) => isCall(call) && heard.has(call))

/** Whether the text ends with such a callsign, so that its last letters aren't a DE. */
const endsKnown = (text: string, heard: Map<string, number>) =>
  [6, 5, 4].some((n) => isCall(text.slice(-n)) && heard.has(text.slice(-n)))

/** How unlikely a word is, with those heard on their own elsewhere in the conversation more likely. */
function costOf(
  text: string,
  heard: Map<string, number>,
  given: Set<string>,
  alone: boolean,
  split: boolean,
): { cost: number; strange: boolean } {
  const know = (cost: number) => ({ cost, strange: false })
  // These end the word before them.
  if (text.length > 1 && /[?.,]$/.test(text)) return costOf(text.slice(0, -1), heard, given, alone, split)
  if (alone && ALONE.has(text)) return know(1.5)
  // Any other English word is less likely than those of the hobby.
  if (!ABBREVIATIONS.has(text) && !VOCABULARY.has(text) && isWord(text)) return know(split ? 2 + JOINED : 2)
  if (ABBREVIATIONS.has(text) || VOCABULARY.has(text)) return know(text.length === 1 ? 3.5 : text.length === 2 ? 2 : 1)
  if (REPORT.test(text)) return know(1.5)
  if (CALL.test(text.replace(/\/[A-Z0-9]{1,3}$/, '').replace(/^[A-Z0-9]{1,3}\//, ''))) return know(2)
  if (NUMBER.test(text)) return know(2.5)
  if (!split && given.has(text)) return know(INTRODUCED)
  const times = heard.get(text) ?? 0
  if (text.length > 3 && times > 1) return know(10)
  // In one piece elsewhere, so the spaces inside it are likely wrong here.
  if (split && text.length > 4 && times) return know(5)
  return { cost: 3 + 1.6 * text.length, strange: true }
}

/**
 * Many operators run words together or leave gaps inside them. This moves the spaces to where they make words.
 */
export function respace(letters: Letter[], readings: Reading[]): Spaced {
  const heard = new Map<string, number>()
  const given = new Set<string>()
  let introduced = false
  let word = ''
  for (const { char } of [...letters, { char: ' ' }]) {
    if (char !== ' ') word += char
    else {
      if (word) heard.set(word, (heard.get(word) ?? 0) + 1)
      if (introduced && /^[A-Z]{4,12}$/.test(word)) given.add(word)
      introduced = INTRODUCES.has(word) || (introduced && (!word || BETWEEN.has(word)))
      word = ''
    }
  }
  const out: Spaced = { letters: [], from: [] }
  const keep = (i: number) => {
    out.letters.push(letters[i])
    out.from.push(i)
  }

  /** Puts the spaces into one stretch, given where its letters are. */
  const settle = (at: number[]) => {
    const text = at.map((i) => letters[i].char).join('')
    const spaced = at.map((i, k) => k > 0 && letters[i - 1].char === ' ')
    // Standard gaps are 3 dits between letters and 7 between words.
    const longer = at.map((i) => {
      const { gap, dit } = letters[i]
      return dit ? Math.max(-1, Math.min(1.5, (gap / dit - 4) / 2)) : 0
    })
    const best = [0]
    const back = [0]
    for (let end = 1; end <= at.length; end++) {
      best[end] = Infinity
      let dropped = 0
      let glued = 0
      for (let start = end - 1; start >= Math.max(0, end - LONGEST); start--) {
        const piece = text.slice(start, end)
        const { cost, strange } = costOf(
          piece,
          heard,
          given,
          (!start || spaced[start]) && (end === at.length || spaced[end]),
          dropped > 0,
        )
        const cut = runOn(piece, text.slice(end), end < at.length && spaced[end]) || closes(piece, heard) ? RUN_ON : 0
        const added = (k: number) => k > 0 && k < at.length && !spaced[k]
        const signs =
          piece === 'DE' && added(start) && known(text.slice(end), heard) && !endsKnown(text.slice(0, end), heard)
            ? SIGNS
            : 0
        const broken =
          added(end) &&
          !(isCall(piece) && heard.has(piece)) &&
          (known(text.slice(start), heard)?.length ?? 0) > piece.length
            ? BROKEN
            : 0
        const dear = text.slice(back[start], start) === DEAR && piece.length > 3
        const odd = strange && ((added(start) && !dear) || added(end)) ? STRANGE : 0
        const total =
          best[start] +
          (dear && strange ? cost / 2 : cost) +
          odd +
          cut -
          signs +
          broken +
          dropped +
          (strange ? glued : 0) +
          (added(start) ? ADD - longer[start] : 0)
        if (total < best[end]) {
          best[end] = total
          back[end] = start
        }
        if (spaced[start]) {
          dropped += DROP + longer[start]
          glued += GLUED
        }
      }
    }
    const begins = new Set<number>()
    for (let end = at.length; end > 0; end = back[end]) begins.add(back[end])
    at.forEach((i, k) => {
      if (k > 0 && begins.has(k)) {
        if (spaced[k]) keep(i - 1)
        else {
          out.letters.push({
            char: ' ',
            utc: letters[i - 1].utc,
            gap: letters[i].gap,
            hz: null,
            level: null,
            dit: null,
          })
          out.from.push(-1)
        }
      }
      keep(i)
    })
  }

  let stretch: number[] = []
  letters.forEach((l, i) => {
    if (l.char === ' ') return
    if (stretch.length && (l.gap > REST || (l.gap > PAUSE && (readings[i]?.start ?? 0) > SURE))) {
      settle(stretch)
      if (letters[i - 1].char === ' ') keep(i - 1)
      stretch = []
    }
    stretch.push(i)
  })
  settle(stretch)
  if (letters.at(-1)?.char === ' ') keep(letters.length - 1)
  return out
}

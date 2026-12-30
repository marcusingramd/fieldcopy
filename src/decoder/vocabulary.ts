import { ENGLISH } from './english'
import words from './words/vocabulary.txt?raw'

/** Words often sent, used to put back spaces that were left out. Names and places keep their letters together. */
export const VOCABULARY = new Set(words.trim().split(/\s+/))

/** Endings that the word list leaves out, with what they may have replaced. */
const ENDINGS: [string, string[]][] = [
  ['IES', ['Y']],
  ['IED', ['Y']],
  ['ES', ['']],
  ['S', ['']],
  ['ED', ['', 'E']],
  ['ING', ['', 'E']],
  ['LY', ['']],
  ['ER', ['', 'E']],
]
const isListed = (word: string) => VOCABULARY.has(word) || ENGLISH.has(word)

export const isWord = (word: string) =>
  isListed(word) ||
  ENDINGS.some(
    ([ending, before]) =>
      word.length > ending.length + 2 &&
      word.endsWith(ending) &&
      before.some((b) => isListed(word.slice(0, -ending.length) + b)),
  )

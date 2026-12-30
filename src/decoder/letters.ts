import type { Letter } from './reader'

/** The least silence there can be before a letter, in seconds. */
export const LEAST_GAP = 0.02

/** Adds letters to a conversation. A space takes the gap of the letter after it, and two in a row count as one. */
export function append(letters: Letter[], added: Letter[]) {
  for (const letter of added) {
    const last = letters.at(-1)
    if (letter.char === ' ') {
      if (last && last.char !== ' ') letters.push(letter)
      continue
    }
    if (last?.char === ' ') last.gap = Math.max(LEAST_GAP, letter.gap)
    letters.push(letter)
  }
}

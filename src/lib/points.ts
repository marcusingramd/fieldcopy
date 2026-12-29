import { compare } from './words'

/** What one character is worth: more when it is picked from more characters, and more at higher speeds. */
export const worth = (characters: number, wpm: number) => (Math.log2(Math.max(2, characters)) * wpm) / 10

/** Characters copied, less any extra ones typed, so guessing does not pay. */
export function copiedCount(target: string, typed: string): number {
  const copied = compare(target, typed).filter(Boolean).length
  return Math.max(0, copied - Math.max(0, typed.length - target.length))
}

export interface BestSpeed {
  wpm: number
  /** How many characters the words were made from. Zero if it was not saved. */
  characters: number
}

/** The harder of two speeds. A lower one can win if the words were made from more characters. */
export function betterSpeed(a: BestSpeed, b: BestSpeed): BestSpeed {
  if (!a.wpm || !b.wpm) return a.wpm ? a : b
  const known = a.characters && b.characters
  const [x, y] = known ? [worth(a.characters, a.wpm), worth(b.characters, b.wpm)] : [a.wpm, b.wpm]
  // On a tie, keep the one that says how it was measured.
  return y > x || (y === x && !a.characters) ? b : a
}

export const speedText = ({ wpm, characters }: BestSpeed) =>
  characters ? `${wpm} WPM, ${characters} characters` : `${wpm} WPM`

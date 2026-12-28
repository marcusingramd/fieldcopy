export const MORSE: Record<string, string> = {
  A: '.-',
  B: '-...',
  C: '-.-.',
  D: '-..',
  E: '.',
  F: '..-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '.---',
  K: '-.-',
  L: '.-..',
  M: '--',
  N: '-.',
  O: '---',
  P: '.--.',
  Q: '--.-',
  R: '.-.',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '-..-',
  Y: '-.--',
  Z: '--..',
  0: '-----',
  1: '.----',
  2: '..---',
  3: '...--',
  4: '....-',
  5: '.....',
  6: '-....',
  7: '--...',
  8: '---..',
  9: '----.',
  '.': '.-.-.-',
  ',': '--..--',
  '?': '..--..',
  '/': '-..-.',
  '=': '-...-',
}

export const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
export const DIGITS = [...'1234567890']
export const PUNCTUATION = [...'.,?/=']
export const ALL_CHARS = [...LETTERS, ...DIGITS, ...PUNCTUATION]

const FROM_MORSE = new Map(ALL_CHARS.map((c) => [MORSE[c], c]))

/** The signals in a word. `<AR>` is one signal, with its letters run together. */
export function signals(word: string): string[] {
  const joined = word.match(/^<(.+)>$/)
  if (joined) return [[...joined[1]].map((c) => MORSE[c]).join('')]
  return [...word].map((c) => MORSE[c]).filter(Boolean)
}

/** Recognized when keyed freely, but not taught. */
const MORE_PUNCTUATION: Record<string, string> = {
  '.----.': "'",
  '-.-.--': '!',
  '-.--.-': ')',
  '---...': ':',
  '-.-.-.': ';',
  '-....-': '-',
  '.-..-.': '"',
  '.--.-.': '@',
}
export const decodeAny = (code: string): string | undefined => FROM_MORSE.get(code) ?? MORE_PUNCTUATION[code]

export const decodeChar = (code: string): string | undefined => FROM_MORSE.get(code)

export function encode(text: string): string {
  return text
    .toUpperCase()
    .trim()
    .split(/\s+/)
    .map((word) =>
      [...word]
        .map((c) => MORSE[c])
        .filter(Boolean)
        .join(' '),
    )
    .filter(Boolean)
    .join(' / ')
}

export function decode(morse: string): string {
  return morse
    .replace(/[·•]/g, '.')
    .replace(/[−–—_]/g, '-')
    .trim()
    .split(/\s*[/|\n]\s*|\s{3,}/)
    .map((word) =>
      word
        .split(/\s+/)
        .filter(Boolean)
        .map((c) => FROM_MORSE.get(c) ?? '�')
        .join(''),
    )
    .join(' ')
}

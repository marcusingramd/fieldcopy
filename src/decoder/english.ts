import words from './words/english.txt?raw'

/** Common English words from SCOWL by Kevin Atkinson, without those formed from another by a regular ending. */
export const ENGLISH = new Set(words.trim().split(/\s+/))

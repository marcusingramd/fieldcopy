import { converse, type Conversation } from './conversation'
import { UNREAD, read, type Letter, type Reading, type Run } from './reader'
import { respace } from './spacing'

/** Every letter of a conversation, and what the reader makes of each. */
export interface Memory {
  letters: Letter[]
  readings: Reading[]
}

/** Keeps memory and the time per reading in check over many hours. */
const MAX_LETTERS = 12000

/** Reads the latest letters and sorts them all into who said what. */
export async function sortLetters(memory: Memory, run: Run, most = MAX_LETTERS): Promise<Conversation> {
  if (memory.letters.length > most) {
    // New letters have no reading yet, so both are cut at the same place and not to the same length.
    const cut = memory.letters.length - most / 2
    memory.letters = memory.letters.slice(cut)
    memory.readings = memory.readings.slice(cut)
  }
  const { readings } = memory
  const spaced = respace(memory.letters, readings)
  // An added space belongs to the word before it. One that was left out until now has not been read.
  const own = spaced.from.map((at, i) => readings[at < 0 ? spaced.from[i - 1] : at] ?? UNREAD)
  const fresh = await read(spaced.letters, own, run)
  spaced.from.forEach((at, i) => {
    if (at >= 0) readings[at] = own[i]
  })
  return converse(spaced, own, fresh)
}

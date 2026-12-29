import { expect, test } from 'vitest'
import { sortLetters, type Memory } from '../src/decoder/memory'
import { LENGTH, LABELS, type Run } from '../src/decoder/reader'

const TEXT =
  'CQ CQ DE K1ABC K1ABC K DL2XYZ GM OM TNX FER CALL UR RST 599 NAME IS BOB QTH OHIO HW CPY ES HAPPY NEW YEAR 73 TU '

function random(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31
    return seed / 2 ** 31
  }
}

/** Says that a letter after a long gap starts a turn, and marks each label with the letter's place in the text. */
const run: Run = async (_ids, signal) => {
  const start = new Float32Array(LENGTH)
  const label = new Float32Array(LENGTH * LABELS.length)
  const voice = new Float32Array(LENGTH * 16).fill(0.25)
  for (let i = 0; i < LENGTH; i++) {
    start[i] = signal[i * 9] > 1 ? 0.95 : 0.01
    label[i * LABELS.length] = 1
  }
  const tensor = (data: Float32Array) => ({ data }) as never
  return { start: tensor(start), label: tensor(label), voice: tensor(voice) }
}

async function listen(count: number, most: number, seed: number) {
  const next = random(seed)
  const memory: Memory = { letters: [], readings: [] }
  let conversation = await sortLetters(memory, run, most)
  for (let i = 0; i < count; i++) {
    let char = TEXT[i % TEXT.length]
    if (char === ' ' && next() < 0.15) continue
    if (char !== ' ' && next() < 0.04) char = 'E'
    const turn = i % TEXT.length === 0
    const space = memory.letters.at(-1)?.char === ' '
    memory.letters.push({
      char,
      utc: i * 200,
      gap: turn ? 4 : space ? 0.5 : 0.2,
      hz: char === ' ' ? null : 600,
      level: 20,
      dit: 0.06,
    })
    if (next() < 0.25) conversation = await sortLetters(memory, run, most)
  }
  return { memory, conversation: await sortLetters(memory, run, most) }
}

test.each([1, 2, 3])('a long conversation goes on after old letters are dropped (%i)', async (seed) => {
  const { memory, conversation } = await listen(2200, 700, seed)
  expect(memory.letters.length).toBeLessThanOrEqual(700)
  expect(memory.readings.length).toBe(memory.letters.length)
  const words = conversation.messages.flatMap((m) => m.words)
  expect(words.length).toBeGreaterThan(80)
})

test('letters and readings are cut at the same place', async () => {
  const { memory } = await listen(890, 900, 4)
  const marked = memory.letters.map((l, i) => [l, memory.readings[i]] as const)
  const add = 900 - memory.letters.length + 3
  for (let i = 0; i < add; i++) memory.letters.push({ ...memory.letters[0], char: 'E' })
  await sortLetters(memory, run, 900)
  // The model reads the latest letters again, so only the oldest can be compared.
  expect(memory.letters[0]).toBe(marked[marked.length + add - 450][0])
  expect(memory.readings[0]).toBe(marked[marked.length + add - 450][1])
})

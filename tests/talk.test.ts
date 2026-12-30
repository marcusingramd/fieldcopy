import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { converse } from '../src/decoder/conversation'
import { plain } from '../src/decoder/plain'
import { UNREAD, features, type Label, type Letter, type Reading } from '../src/decoder/reader'
import { respace } from '../src/decoder/spacing'

interface Case {
  letters: [string, number, number, number | null, number | null, number | null, number | null][]
  readings: [number, Label, number][]
  voices: number[][]
  fresh: number
  result?: unknown
}

/** The apps are checked against the same file, by src-tauri/decoder/tests/talk.rs. */
const FILE = process.env.TALK ?? 'src-tauri/decoder/tests/talk.json'
const cases = JSON.parse(readFileSync(FILE, 'utf8')) as Case[]

function sorted({ letters, readings, voices, fresh }: Case) {
  const all = letters.map(([char, utc, gap, hz, level, dit, sure]): Letter => ({
    char,
    utc,
    gap,
    hz,
    level,
    dit,
    sure: sure ?? undefined,
  }))
  const read = readings.map(([start, label, voice]): Reading => ({
    start,
    label,
    voice: Float32Array.from(voices[voice]),
  }))
  const spaced = respace(all, read)
  const own = spaced.from.map((at, i) => read[at < 0 ? spaced.from[i - 1] : at] ?? UNREAD)
  const conversation = converse(spaced, own, fresh)
  const { signal } = features(spaced.letters.slice(-320))
  return JSON.parse(
    JSON.stringify({
      text: spaced.letters.map((l) => l.char).join(''),
      signal: signal.reduce((sum, x, i) => sum + x * ((i % 7) + 1), 0),
      conversation,
      plain: conversation.messages.map((m) => plain(m.words)),
    }),
  ) as unknown
}

test('letters are sorted into the same conversations as before', () => {
  if (process.env.UPDATE) {
    for (const c of cases) c.result = sorted(c)
    writeFileSync(FILE, JSON.stringify(cases))
  }
  for (const c of cases) expect(sorted(c)).toEqual(c.result)
}, 60_000)

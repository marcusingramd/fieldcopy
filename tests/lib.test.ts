import { expect, test } from 'vitest'
import { plain } from '../src/decoder/plain'
import { UNREAD } from '../src/decoder/reader'
import { respace } from '../src/decoder/spacing'
import { getData, importData } from '../src/lib/store'
import { readZip, writeZip } from '../src/lib/zip'
import { buildRound, buildSpeedRound } from '../src/lib/words'

test('a damaged or old backup is repaired', () => {
  importData(
    JSON.parse(
      '{"version":1,"settings":{"decoder":{"mode":"odd","sensitivity":"x"}},"progress":{"chars":{"K":{"seen":"?"}}}}',
    ),
  )
  const { settings, progress } = getData()
  expect(['fast', 'accurate', 'conversation']).toContain(settings.decoder.mode)
  expect(settings.decoder.sensitivity).toBeTypeOf('number')
  expect(progress.points).toBeDefined()
})

test('text that is not a backup is refused', () => {
  expect(() => importData({ version: 2 })).toThrow()
})

test('a backup can have only some parts', () => {
  const before = getData()
  importData({ version: 1, settings: { ...before.settings, wpm: 33 } })
  expect(getData().settings.wpm).toBe(33)
  expect(getData().progress).toBe(before.progress)
  importData({ version: 1, progress: { experience: 'alphabet' } })
  expect(getData().progress.experience).toBe('alphabet')
  expect(getData().settings.wpm).toBe(33)
})

test('files come back out of a ZIP file', async () => {
  const sound = new Uint8Array(70_000).map((_, i) => i % 251)
  const zip = await writeZip([
    { name: 'a.json', blob: new Blob(['{"é":1}']) },
    { name: 'b/c.wav', blob: new Blob([sound]) },
  ])
  const files = await readZip(zip)
  expect(await files.get('a.json')?.text()).toBe('{"é":1}')
  expect(new Uint8Array(await files.get('b/c.wav')!.arrayBuffer())).toEqual(sound)
  await expect(readZip(new Blob(['no']))).rejects.toThrow()
})

test('rounds are full even with two known characters', () => {
  importData(
    JSON.parse(
      '{"version":1,"progress":{"experience":"new","chars":{"K":{"seen":5,"correct":5},"5":{"seen":5,"correct":5}}}}',
    ),
  )
  const { progress } = getData()
  expect(buildRound(progress, 'callsigns')).toHaveLength(10)
  expect(buildRound(progress, 'words')).toHaveLength(10)
  expect(buildSpeedRound(progress)).toHaveLength(20)
})

test('abbreviations of a long chat are written out', () => {
  const words = 'VY GUD CPY. IM RUNNING 400 W FRM HR ES WXHR IS 27 C . W TAMAR ? HWCPY?'.split(' ')
  const text = plain(words.map((w) => ({ text: w, sure: '9'.repeat(w.length), label: 'other' })))
  expect(text.map((p) => p.text).join(' ')).toBe(
    "Very good copy. I'm running 400 watts from here and weather here is 27 °C . W tamar ? How do you copy?",
  )
})

test('spaces go where they make words', () => {
  const space = (text: string) => {
    const letters = [...text].map((char) => ({ char, gap: 0.2, utc: 0, hz: null, level: null, dit: null }))
    return respace(
      letters,
      letters.map(() => ({ ...UNREAD })),
    )
      .letters.map((l) => l.char)
      .join('')
  }
  expect(space('RZ6ODER8TS GM')).toBe('RZ6O DE R8TS GM')
  expect(space('ON6FTDEN1TO')).toBe('ON6FT DE N1TO')
  expect(space('KA1W UR 599 OVMDEKA1WTUEE')).toBe('KA1W UR 599 OVM DE KA1W TU EE')
  expect(space('CQ DE K1ADE K1ADE')).toBe('CQ DE K1ADE K1ADE')
  expect(space('TNXFER THE QSO')).toBe('TNX FER THE QSO')
  expect(space('ES NOTE UR PWR FROM A SMALL PLACE')).toBe('ES NOTE UR PWR FROM A SMALL PLACE')
  expect(space('OK TKSFERCALL DR KRASSY')).toBe('OK TKS FER CALL DR KRASSY')
})

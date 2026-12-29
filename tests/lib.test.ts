import { expect, test } from 'vitest'
import { getData, importData } from '../src/lib/store'
import { buildRound, buildSpeedRound } from '../src/lib/words'

test('a damaged or old backup is repaired', () => {
  importData(
    '{"version":1,"settings":{"decoder":{"mode":"odd","sensitivity":"x"}},"progress":{"chars":{"K":{"seen":"?"}}}}',
  )
  const { settings, progress } = getData()
  expect(['fast', 'accurate', 'conversation']).toContain(settings.decoder.mode)
  expect(settings.decoder.sensitivity).toBeTypeOf('number')
  expect(progress.points).toBeDefined()
})

test('text that is not a backup is refused', () => {
  expect(() => importData('not json')).toThrow()
})

test('rounds are full even with two known characters', () => {
  importData(
    '{"version":1,"progress":{"experience":"new","chars":{"K":{"seen":5,"correct":5},"5":{"seen":5,"correct":5}}}}',
  )
  const { progress } = getData()
  expect(buildRound(progress, 'callsigns')).toHaveLength(10)
  expect(buildRound(progress, 'words')).toHaveLength(10)
  expect(buildSpeedRound(progress)).toHaveLength(20)
})

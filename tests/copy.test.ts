import { expect, test } from 'vitest'
import { digit, join, latest, parts } from '../src/decoder/copy'

test('decoded text keeps its confidence in step', () => {
  expect([0, 0.65, 0.99, 1].map(digit)).toEqual(['0', '6', '9', '9'])
  const all = join({ text: 'CQ ', sure: '989' }, { text: ' DE  K', sure: '912993' })
  expect(all).toEqual({ text: 'CQ DE K', sure: '9891293' })
  expect(join(all, { text: '1', sure: '4' }, 3)).toEqual({ text: ' K1', sure: '934' })
  expect(latest(all, 5)).toEqual({ text: 'DE K', sure: '1293' })
  expect(latest(all, 1)).toEqual({ text: 'K', sure: '3' })
  expect(parts(all)).toEqual([
    { text: 'C', doubt: 'none' },
    { text: 'Q', doubt: 'some' },
    { text: ' ', doubt: 'none' },
    { text: 'DE', doubt: 'much' },
    { text: ' ', doubt: 'none' },
    { text: 'K', doubt: 'much' },
  ])
})

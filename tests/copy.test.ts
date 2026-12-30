import { expect, test } from 'vitest'
import { digit, join, latest, parts } from '../src/decoder/copy'
import { plain } from '../src/decoder/plain'
import type { Word } from '../src/decoder/conversation'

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

test('messages stay in step with their confidence when written out', () => {
  const word = (text: string, sure: string, label: Word['label'] = 'other') => ({ text, sure, label })
  const out = plain([
    word('TNX', '999'),
    word('FER', '939'),
    word('QSO', '999'),
    word('BOB', '948', 'name'),
    word('ANTENNA', '9999399'),
    word('ANT', '799'),
    word('5NN', '929', 'report'),
    word('5NN', '991', 'report'),
    word('K1ABC', '99299', 'from'),
  ])
  for (const { text, sure } of out) expect(sure.length, text).toBe(text.length)
  expect(out.map((p) => [p.text, p.sure])).toEqual([
    ['Thanks for the contact', '3'.repeat(22)],
    ['Bob', '948'],
    ['antenna', '9999799'],
    ['599', '999'],
    ['K1ABC', '99299'],
  ])
})

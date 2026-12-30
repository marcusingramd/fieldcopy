import { expect, test } from 'vitest'
import { copiesOf, likeliest, similar } from '../src/decoder/repeats'

const copy = (text: string, sure = '9'.repeat(text.length)) => ({ text, sure })

test('several readings of a word give the likeliest one', () => {
  // Neither is right, but each has the letters the other lacks.
  expect(likeliest([copy('SV8UV', '99949'), copy('EV8EUV', '499999'), copy('SV8EUU', '999994')])?.text).toBe('SV8EUV')
  expect(likeliest([copy('VIC'), copy('VIC'), copy('VIY', '993')])).toEqual(copy('VIC'))
  // A sure letter beats an unsure one, and the latest wins when they are even.
  expect(likeliest([copy('KA1W'), copy('KA1J', '9993')])?.text).toBe('KA1W')
  expect(likeliest([copy('DAVE'), copy('MARK')])?.text).toBe('MARK')
  expect(likeliest([])).toBe(null)
})

test('a place sent twice is split into its copies', () => {
  const texts = (words: string) => copiesOf(words.split(' ').map((w) => copy(w))).map((c) => c.text)
  expect(texts('BADGER HEAD BADGER HEAT')).toEqual(['BADGER HEAD', 'BADGER HEAT'])
  expect(texts('E VIA EVIA')).toEqual(['E VIA', 'EVIA'])
  expect(texts('NEW YORK')).toEqual(['NEW YORK'])
  expect(similar('MIKE', 'PAVEL')).toBe(false)
})

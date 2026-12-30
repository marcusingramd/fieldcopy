import { describe, expect, it } from 'vitest'
import { activationToAdif, fromAdif, toAdif } from '../src/log/adif'
import {
  baseCall,
  counted,
  duplicateOf,
  isCallsign,
  readFrequency,
  readReferences,
  workedBands,
  type Activation,
  type Contact,
} from '../src/log/contact'

const contact = (patch: Partial<Contact>): Contact => ({
  id: Math.random().toString(),
  time: Date.parse('2026-12-30T14:05:09Z'),
  call: 'W1ABC',
  khz: 14060,
  band: '20 m',
  mode: 'CW',
  sent: '599',
  received: '579',
  name: '',
  place: '',
  reference: '',
  notes: '',
  station: 'K1XYZ',
  ...patch,
})
const park: Activation = {
  id: 'p',
  programme: 'pota',
  references: ['US-0001', 'US-4567'],
  station: 'K1XYZ/P',
  from: Date.parse('2026-12-30T14:00:00Z'),
  to: null,
}
let n = 0
const id = () => String(n++)

describe('the log', () => {
  it('reads what is typed', () => {
    expect([readFrequency('14.060'), readFrequency('7035.5'), readFrequency('x')]).toEqual([14060, 7035.5, null])
    expect(readReferences('pota', 'us-0001, us-4567')).toEqual(['US-0001', 'US-4567'])
    expect(readReferences('pota', 'W4C/WM-001')).toBeNull()
    expect(readReferences('sota', 'w4c/wm-001')).toEqual(['W4C/WM-001'])
    expect(['W1ABC', 'EA8/DL1ABC/P', 'HELLO', '123', 'W1/'].map(isCallsign)).toEqual([true, true, false, false, false])
    expect(['EA8/DL1ABC/P', 'W1ABC/7', 'G4X'].map(baseCall)).toEqual(['DL1ABC', 'W1ABC', 'G4X'])
  })
  it('counts what a park or summit needs', () => {
    const log = [
      contact({ activation: 'p' }),
      contact({ activation: 'p' }),
      contact({ activation: 'p', band: '40 m' }),
      contact({ activation: 'p', reference: 'US-0009' }),
      contact({ activation: 'p', time: Date.parse('2026-12-31T00:00:01Z') }),
      contact({}),
    ]
    expect(counted(park, log, '2026-12-30')).toBe(3)
    expect(counted(park, log, '2026-12-31')).toBe(1)
    expect(counted({ ...park, programme: 'sota' }, log, '2026-12-30')).toBe(1)
    expect(duplicateOf(contact({ activation: 'p' }), log)).toBe(log[0])
    expect(duplicateOf(contact({ mode: 'SSB' }), log)).toBeUndefined()
    expect([...workedBands(log).get('W1ABC')!]).toEqual(['20 m', '40 m'])
  })
  it('writes ADIF and reads it back', () => {
    const log = [
      contact({ activation: 'p', name: 'José', place: 'Boston', notes: 'a <b:3> c', reference: 'US-0009' }),
      contact({ call: 'F5ABC', mode: 'FT4', khz: null, band: '70 cm' }),
    ]
    const text = toAdif(log, [park])
    expect(text).toContain('<CALL:5>W1ABC <QSO_DATE:8>20261230 <TIME_ON:6>140509 <BAND:3>20m <FREQ:5>14.06 <MODE:2>CW')
    expect(text).toContain('<MODE:4>MFSK <SUBMODE:3>FT4')
    const back = fromAdif(text, id)
    expect(back.contacts.map(({ id: _, activation: __, ...c }) => c)).toEqual(
      log.map(({ id: _, activation: __, ...c }) => ({ ...c, name: c.name && 'Jose' })),
    )
    expect(back.activations[0].references).toEqual(park.references)
    expect(back.contacts[0].activation).toBe(back.activations[0].id)
  })
  it('makes a file for one park', () => {
    const text = activationToAdif(park, 'US-4567', [contact({ activation: 'p' }), contact({})])
    expect(text.match(/<EOR>/g)).toHaveLength(1)
    expect(text).toContain('<MY_SIG:4>POTA <MY_SIG_INFO:7>US-4567')
  })
  it('leaves out what it cannot use', () => {
    const read = fromAdif('<CALL:4>W1AB<QSO_DATE:8>20200101<EOR> <QSO_DATE:8>20200101<EOR>', id)
    expect([read.contacts.length, read.skipped]).toEqual([1, 1])
  })
})

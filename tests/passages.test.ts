import { expect, test } from 'vitest'
import { toPassages } from '../src/decoder/passages'
import { Recorder, correctedFile, readPassages } from '../src/decoder/recording'

const settings = {
  mode: 'fast',
  source: 'microphone',
  input: '',
  sensitivity: 5,
  noise: 'off',
  hz: null,
  within: 300,
  plain: true,
} as const

test('recordings are split where words end and at pauses', () => {
  const heard = [...'CQ CQ DE K1ABC K  TNX'].map((text, i) => ({
    at: i + 1 + (i > 16 ? 5 : 0),
    text,
    hz: 600,
    wpm: 20,
    ago: 1,
  }))
  const lines = toPassages(heard, ' FB', 'fast', 30)
  expect(lines.map((l) => l.text)).toEqual(['CQ CQ DE', 'K1ABC K', 'TNX', 'FB'])
  expect(lines[0].from).toBe(0)
  lines.forEach((l, i) => expect(l.from).toBeGreaterThanOrEqual(i ? lines[i - 1].from : 0))
  expect(toPassages([{ at: 1, text: 'OLD', hz: 600, wpm: 20 }], '', 'conversation', 9)).toEqual([])
})

test('corrections are saved with the recording', async () => {
  const recorder = new Recorder(settings)
  recorder.add(new Float32Array(9600 * 4).fill(0.5))
  recorder.note('DAVF ', '', 600, 20, 1)
  const recording = recorder.finish({ stations: [], messages: [] })
  const [line] = await readPassages(recording)
  expect(line).toMatchObject({ decoded: 'DAVF', to: 3.4 })
  const file = await correctedFile(recording, [{ ...line, text: 'DAVE', checked: true }])
  const view = new DataView(await file.arrayBuffer())
  expect(view.getUint32(4, true)).toBe(file.size - 8)
  expect(view.getUint32(40, true)).toBe(9600 * 4 * 2)
  expect(await file.text()).toContain('"decoded":"DAVF","text":"DAVE"')
  // It can be corrected again.
  expect(await readPassages({ ...recording, file })).toEqual([line])
})

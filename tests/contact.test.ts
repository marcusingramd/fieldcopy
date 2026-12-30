import { describe, expect, it } from 'vitest'
import { COUNT, begin, handsOver, isRight, respond, type State } from '../src/contact/contact'

/** Repeatable. */
function dice(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}
const run = (state: State, ...texts: string[]) =>
  texts.reduce((r, text) => respond(r.state, text), { state, overs: [] } as ReturnType<typeof respond>)

describe('made-up contacts', () => {
  it('goes from CQ to goodbye', () => {
    const { state, overs } = begin('contact', 'K1XYZ', dice(5))
    const o = state.others[0]
    expect(overs[0].text).toContain(`DE ${o.call}`)
    // Spaces in the wrong places don't matter.
    const first = run(state, `${o.call} DE K1 XY Z K`)
    expect(first.overs[0].text).toContain(`NAME ${o.name}`)
    expect(run(first.state, 'NAME?').overs[0].text).toBe(`R NAME ${o.name} ${o.name} K`)
    expect(run(first.state, 'AGN?').overs).toEqual(first.overs)
    expect(run(first.state, 'QRS').state.slower).toBe(1)
    expect(run(first.state, 'TNX NAME TOM').overs[0].text).toContain('RST?')
    const second = run(first.state, 'R UR RST 5NN NAME TOM HW? K')
    expect(second.overs[0].text).toContain('FB TOM')
    expect(run(second.state, '73').state).toMatchObject({ step: 'done', worked: [0] })
    expect(run(state, 'K1XYA K').overs[0].text).toContain('PSE UR CALL')
  })
  it('works a contest one by one', () => {
    let { state } = begin('contest', 'K1XYZ', dice(9))
    state = run(state, 'CQ TEST DE K1XYZ').state
    for (let i = 0; i < COUNT.contest; i++) {
      const o = state.others[i]
      expect(state.last).toEqual([{ from: i, text: o.call }])
      const reply = run(state, `${o.call} 5NN 001`)
      expect(reply.overs[0].text).toContain(o.number)
      state = run(reply.state, 'TU').state
    }
    expect(state).toMatchObject({ step: 'done', worked: [0, 1, 2, 3, 4] })
  })
  it('picks stations out of a pile-up', () => {
    let { state } = begin('pileup', 'K1XYZ', dice(3))
    const start = run(state, 'CQ DE K1XYZ K')
    expect(start.overs).toHaveLength(4)
    const call = start.state.others[2].call
    expect(run(start.state, `${call.slice(-3)}?`).overs.map((o) => o.from)).toContain(2)
    expect(run(start.state, `${call.slice(-3)}?`).overs.length).toBeLessThan(4)
    state = run(start.state, `${call} 5NN`, 'TU').state
    expect(state).toMatchObject({ worked: [2], step: 'call' })
    expect(state.last).toHaveLength(3)
  })
  it('checks the log', () => {
    const o = { ...begin('contest', 'K1XYZ', dice(1)).state.others[0], report: '599', number: '023' }
    expect(isRight(o, 'report', '5nn') && isRight(o, 'number', '23')).toBe(true)
    expect(isRight(o, 'call', '')).toBe(false)
  })
  it('knows when a turn is over', () => {
    expect(['W1AB DE K1XY K', 'UR 599 <KN>', 'AGN?', 'TU'].map(handsOver)).toEqual([true, true, true, false])
    expect(['K', 'W1AB DE K', 'UR RST'].map(handsOver)).toEqual([false, false, false])
  })
})

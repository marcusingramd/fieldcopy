import { distance } from '../decoder/repeats'

export type Kind = 'contact' | 'contest' | 'pileup'

/** A made-up station. */
export interface Other {
  call: string
  name: string
  place: string
  /** The report it gives. */
  report: string
  /** What it sends in a contest. */
  number: string
  state: string
  /** How it sounds: its pitch beside the user's, its speed as a share of the chosen one, how loud and how late. */
  hz: number
  pace: number
  level: number
  late: number
}

export interface Over {
  from: number
  text: string
}

/** What the stations wait for: a CQ, a callsign, a report, or the end. */
export type Step = 'cq' | 'call' | 'report' | 'end' | 'done'

export interface State {
  kind: Kind
  me: string
  others: Other[]
  step: Step
  /** The station in contact, if there is one. */
  current: number | null
  /** The stations worked, in order. */
  worked: number[]
  /** What was sent last, for sending it again. */
  last: Over[]
  /** Characters of callsigns that the user sent correctly. */
  sent: number
  /** How many times they were asked to slow down. */
  slower: number
}

export const COUNT: Record<Kind, number> = { contact: 1, contest: 5, pileup: 4 }

const list = (text: string) => text.trim().split(/\s+/)
const NAMES =
  list(`JOHN BOB BILL JIM MIKE DAVE TOM STEVE PAUL MARK PETER HANS UWE JAN LARS OLE SVEN IVAN ALEX NICK JOSE LUIS MARIO
PIERRE KEN ANNA MARIA SUE MARY JANE LINDA EVA RON DON RAY JOE JACK GARY KEVIN BRIAN ERIC DAN ED AL SAM MAX LEO FRED FRANK KARL`)
const HOMES: [string, string[]][] = [
  ['W K N KB KD WA AB', list('BOSTON CHICAGO DALLAS DENVER SEATTLE MIAMI ATLANTA RENO OMAHA TULSA')],
  ['G M0 2E0 G4', list('LONDON LEEDS YORK BRISTOL KENT DEVON')],
  ['DL DK DJ', list('BERLIN HAMBURG BONN DRESDEN ULM')],
  ['F', list('PARIS LYON NICE LILLE')],
  ['I IK IZ', list('ROME MILANO TORINO BARI')],
  ['EA', list('MADRID VIGO SEVILLA')],
  ['SM', list('MALMO STOCKHOLM')],
  ['OH', list('TURKU OULU')],
  ['PA', list('UTRECHT BREDA')],
  ['OK', list('PRAGUE BRNO')],
  ['VE', list('TORONTO OTTAWA CALGARY')],
  ['JA', list('TOKYO OSAKA KYOTO')],
  ['VK', list('SYDNEY PERTH BRISBANE')],
  ['ZL', list('AUCKLAND')],
]
/** States by the number in a callsign. */
const STATES = [
  'CO MN IA',
  'MA ME CT',
  'NY NJ',
  'PA MD',
  'VA NC GA FL',
  'TX OK LA',
  'CA',
  'WA OR AZ',
  'MI OH WV',
  'IL IN WI',
].map(list)
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

type Random = () => number
const pick = <T>(items: T[] | string, random: Random) => items[Math.floor(random() * items.length)] as T

function suffix(length: number, random: Random) {
  return Array.from({ length }, () => pick<string>(LETTERS, random)).join('')
}

function makeOther(kind: Kind, random: Random): Other {
  // Several at once are from one country, as they usually are for a park.
  const [prefixes, places] = kind === 'pileup' ? HOMES[0] : random() < 0.4 ? HOMES[0] : pick(HOMES, random)
  const prefix = pick(prefixes.split(' '), random)
  const digit = Math.floor(random() * 10)
  const call = prefix + (/\d$/.test(prefix) ? '' : digit) + suffix(random() < 0.35 ? 2 : 3, random)
  return {
    call,
    name: pick(NAMES, random),
    place: pick(places, random),
    report: `5${pick([5, 6, 7, 7, 8, 9, 9], random)}9`,
    number: String(1 + Math.floor(random() ** 2 * 900)).padStart(3, '0'),
    state: pick(STATES[Number(/\d/.exec(call)![0])], random),
    hz: 0,
    pace: kind === 'contact' ? 1 : 0.9 + random() * 0.25,
    level: 1,
    late: 0,
  }
}

const OFFSETS = [-170, 130, -60, 230]

export function begin(kind: Kind, me: string, random: Random = Math.random): { state: State; overs: Over[] } {
  const others: Other[] = []
  while (others.length < COUNT[kind]) {
    const other = makeOther(kind, random)
    const taken = [me, ...others.map((o) => o.call)]
    if (taken.some((call) => distance(call, other.call) < 3)) continue
    if (kind === 'pileup') {
      other.hz = OFFSETS[others.length]
      other.level = 0.55 + random() * 0.45
      other.late = random() * 1.5
    }
    others.push(other)
  }
  const state: State = {
    kind,
    me,
    others,
    step: kind === 'contact' ? 'call' : 'cq',
    current: kind === 'contact' ? 0 : null,
    worked: [],
    last: [],
    sent: 0,
    slower: 0,
  }
  // In the first kind someone else calls CQ.
  return kind === 'contact' ? send(state, `CQ CQ CQ DE ${others[0].call} ${others[0].call} K`) : { state, overs: [] }
}

type Reply = { state: State; overs: Over[] }

const say = (state: State, overs: Over[], patch: Partial<State> = {}): Reply => ({
  state: { ...state, ...patch, last: overs },
  overs,
})
/** From the station in contact. */
const send = (state: State, text: string, patch: Partial<State> = {}): Reply =>
  say(state, [{ from: state.current!, text }], patch)
const again = (state: State): Reply => ({ state, overs: state.last })

/** Those who still want a contact call: the next one in a contest, or all at once. */
function calling(state: State): Reply {
  const waiting = state.others.map((_, i) => i).filter((i) => !state.worked.includes(i))
  if (!waiting.length) return { state: { ...state, step: 'done', current: null, last: [] }, overs: [] }
  const now = state.kind === 'contest' ? waiting.slice(0, 1) : waiting
  return say(
    state,
    now.map((i) => ({ from: i, text: state.others[i].call })),
    { step: 'call', current: null },
  )
}

/** Without spaces, as those are where most sending goes wrong. */
const squash = (text: string) => text.replace(/<[A-Z]+>|[^A-Z0-9/]/g, '')
const REPORT = /[1-5][1-9N][0-9NT]/
const wantsAgain = (text: string) => /\?|AGN|RPT|QSM/.test(text)

/** What the other stations send after the user has sent `text`. */
export function respond(state: State, text: string): Reply {
  const said = squash(text)
  if (!said && !text.includes('?')) return { state, overs: [] }
  if (/QRS/.test(said) && state.last.length)
    return { state: { ...state, slower: Math.min(3, state.slower + 1) }, overs: state.last }
  return state.kind === 'contact' ? inContact(state, text, said) : calledBy(state, text, said)
}

function inContact(state: State, text: string, said: string): Reply {
  const other = state.others[0]
  const { me } = state
  const over = `${me} DE ${other.call}`
  /** Without the callsigns, whose digits could look like a report. */
  const rest = said.replaceAll(me, ' ').replaceAll(other.call, ' ')
  const hasReport = REPORT.test(rest)
  switch (state.step) {
    case 'call': {
      if (said.includes(me)) {
        const sent = state.sent + (said.includes(other.call) ? other.call.length : 0) + me.length
        return send(
          state,
          `${over} R TNX FER CALL <BT> UR RST ${other.report} ${other.report} <BT> NAME ${other.name} ${other.name} <BT> QTH ${other.place} ${other.place} <BT> HW? ${over} K`,
          { step: 'report', sent },
        )
      }
      if (wantsAgain(text) || said.length < 3) return again(state)
      return { state, overs: [{ from: 0, text: `PSE UR CALL AGN? DE ${other.call} K` }] }
    }
    case 'report': {
      if (!hasReport && wantsAgain(text)) {
        const parts = [
          /NAME|NM|OP/.test(rest) && `NAME ${other.name} ${other.name}`,
          /QTH|PLACE/.test(rest) && `QTH ${other.place} ${other.place}`,
          /RST|RPRT/.test(rest) && `RST ${other.report} ${other.report}`,
          /CALL/.test(rest) && `CALL ${other.call} ${other.call}`,
        ].filter(Boolean)
        return parts.length ? { state, overs: [{ from: 0, text: `R ${parts.join(' <BT> ')} K` }] } : again(state)
      }
      if (!hasReport) return { state, overs: [{ from: 0, text: 'R UR RST? MY RST? K' }] }
      const name = /\b(?:NAME|NM|OP)\s+(?:IS\s+|HR\s+)*([A-Z]{2,12})\b/.exec(text)?.[1]
      return send(state, `R R FB ${name ?? 'OM'} TNX FER QSO <BT> 73 ES GL <AR> ${over} <SK>`, { step: 'end' })
    }
    case 'end':
      if (wantsAgain(text)) return again(state)
      return send(state, 'E E', { step: 'done', worked: [0] })
    default:
      return { state, overs: [] }
  }
}

function calledBy(state: State, text: string, said: string): Reply {
  const waiting = state.others.map((_, i) => i).filter((i) => !state.worked.includes(i))
  const exchange = (o: Other) => (state.kind === 'contest' ? o.number : o.state)
  switch (state.step) {
    case 'cq':
      return calling(state)
    case 'call': {
      const found = waiting.find((i) => said.includes(state.others[i].call))
      const rest = found === undefined ? said : said.replaceAll(state.others[found].call, ' ')
      const reported = REPORT.test(rest.replaceAll(state.me, ' '))
      if (found !== undefined && reported) {
        const o = state.others[found]
        const reply = state.kind === 'contest' ? `R 5NN ${o.number}` : `R R UR 5NN 5NN ${o.state} ${o.state} K`
        return send({ ...state, current: found }, reply, { step: 'report', sent: state.sent + o.call.length })
      }
      // The callsign without a report yet.
      if (found !== undefined)
        return say(state, [{ from: found, text: state.kind === 'contest' ? 'RR NR?' : 'R R UR RST? K' }])
      // Part of a callsign, or one with a mistake in it.
      const parts = text
        .replace(/<[A-Z]+>/g, ' ')
        .split(/[^A-Z0-9/]+/)
        .filter((w) => w.length > 1 && !/^(?:[1-5][1-9N][0-9NT]|AGN|RPT|PSE|CQ|DE|TEST|QRZ|TU|UR)$/.test(w))
      const meant = waiting.filter((i) =>
        parts.some((w) => state.others[i].call.includes(w) || (w.length > 3 && distance(w, state.others[i].call) < 2)),
      )
      return meant.length
        ? say(
            state,
            meant.map((i) => ({ from: i, text: `${state.others[i].call} ${state.others[i].call}` })),
          )
        : calling(state)
    }
    case 'report': {
      const o = state.others[state.current!]
      if (wantsAgain(text) && !/TU|73|QRZ/.test(said))
        return { state, overs: [{ from: state.current!, text: `${exchange(o)} ${exchange(o)}` }] }
      return calling({ ...state, worked: [...state.worked, state.current!] })
    }
    default:
      return { state, overs: [] }
  }
}

export type Field = 'call' | 'report' | 'name' | 'place' | 'number' | 'state'
export const FIELDS: Record<Kind, Field[]> = {
  contact: ['call', 'report', 'name', 'place'],
  contest: ['call', 'number'],
  pileup: ['call', 'state'],
}

/** As it counts: 5NN is 599, and 012 is 12. */
const tidy = (field: Field, value: string) => {
  const clean = value.toUpperCase().replace(/\s/g, '')
  if (field !== 'report' && field !== 'number') return clean
  return clean
    .replaceAll('N', '9')
    .replace(/[TO]/g, '0')
    .replace(/^0+(?=.)/, '')
}
export const isRight = (other: Other, field: Field, value: string) => tidy(field, value) === tidy(field, other[field])

/** Whether the last word hands over, so there is no need to wait. */
export function handsOver(text: string): boolean {
  const words = text.trim().split(/\s+/)
  const last = words.at(-1) ?? ''
  if (/^<(?:KN|SK|AR|BK)>$/.test(last) || last.endsWith('?')) return true
  // A lone K can also be the start of a callsign.
  return words.length > 1 && /^(?:K|KN|BK|TU)$/.test(last) && !/^(?:DE|K)$/.test(words.at(-2)!)
}

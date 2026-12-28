import { PASS } from './levels'
import { signals } from './morse'
import type { Progress } from './store'

/** Angle brackets mean the letters are sent as one signal, with no gaps. */
const LISTS = {
  prosigns: {
    name: 'Prosigns',
    list: `
<AR> End of message
<SK> End of contact
K Go ahead, anyone
<KN> Go ahead, named station only
R Received
<BT> New section
<AS> Wait
<BK> Back to you
<SN> Understood
<KA> Start of message
<CL> Closing down
<HH> Mistake, correction follows
<SOS> Distress call`,
  },
  qcodes: {
    name: 'Q-codes',
    list: `
QTH My location is
QSL I confirm receipt
QRZ Who is calling me?
QSO A contact
QRM Interference from other stations
QRN Static noise
QSB Your signal is fading
QRS Send more slowly
QRQ Send faster
QRL This frequency is busy
QSY Change frequency
QRP Reduce power
QRO Increase power
QRV I am ready
QRX Stand by, I will call you again
QRT Stop sending`,
  },
  abbreviations: {
    name: 'Abbreviations',
    list: `
CQ Calling any station
DE From, or this is
73 Best regards
TU Thank you
UR Your, or you are
RST Signal report
5NN 599, a perfect signal report
ES And
FB Excellent
OM A friendly name for an operator
GM Good morning
GA Good afternoon
GE Good evening
GN Good night
HW How do you copy?
AGN Again
PSE Please
TNX Thank you
RIG Radio equipment
ANT Antenna
PWR Power
WX Weather
DX Long distance
HI Laughter
HR Here
NR Number
OP Operator
STN Station
SIG Signal
ABT About
VY Very
FER For
CPY Copy
CFM Confirm
WKD Worked, or contacted
GL Good luck
CUL See you later
88 Love and kisses
YL A female operator
XYL Wife`,
  },
}

export type CodeGroup = keyof typeof LISTS

export interface CodeItem {
  /** Also what is sent, such as `<AR>` or `QTH`. */
  id: string
  meaning: string
}

export const CODE_GROUPS = Object.fromEntries(
  Object.entries(LISTS).map(([key, { name, list }]) => [
    key,
    {
      name,
      items: list
        .trim()
        .split('\n')
        .map((line): CodeItem => {
          const space = line.indexOf(' ')
          return { id: line.slice(0, space), meaning: line.slice(space + 1) }
        }),
    },
  ]),
) as Record<CodeGroup, { name: string; items: CodeItem[] }>

export const ALL_CODES = Object.values(CODE_GROUPS).flatMap((g) => g.items)

const PROSIGNS = new Map(ALL_CODES.filter((c) => c.id.startsWith('<')).map((c) => [signals(c.id)[0], c]))
/** The prosign a signal stands for. The mistake signal is eight dits, but few people count them. */
export const findProsign = (code: string): CodeItem | undefined =>
  PROSIGNS.get(/^\.{7,}$/.test(code) ? '........' : code)

export const CODE_IDS = new Set(ALL_CODES.map((c) => c.id))

export const CODE_PROMPTS = 16
const LEVEL_SIZE = 4
const CHOICES = 4
const LEARNED_RUN = '111'

/** Learned once the last three answers were right. */
export const isLearned = (progress: Progress, id: string) => !!progress.codes[id]?.recent.endsWith(LEARNED_RUN)

export interface CodeLevel {
  group: CodeGroup
  /** Position within the group. */
  number: number
  items: CodeItem[]
}

export const CODE_LEVELS: CodeLevel[] = (Object.keys(CODE_GROUPS) as CodeGroup[]).flatMap((group) => {
  const { items } = CODE_GROUPS[group]
  const count = Math.ceil(items.length / LEVEL_SIZE)
  // Split evenly, so the last level is not left with a single code.
  const edge = (i: number) => Math.ceil((i * items.length) / count)
  return Array.from({ length: count }, (_, i) => ({ group, number: i + 1, items: items.slice(edge(i), edge(i + 1)) }))
})

/** A level is done once passed, or once all its codes are learned. */
export const isCodeLevelDone = (progress: Progress, level: number) =>
  (progress.scores.codes[level] ?? 0) >= PASS || CODE_LEVELS[level].items.every((c) => isLearned(progress, c.id))

/** Each group can be started at any time. */
export const isCodeLevelUnlocked = (progress: Progress, level: number) =>
  progress.experience === 'alphabet' ||
  CODE_LEVELS[level].number === 1 ||
  isCodeLevelDone(progress, level) ||
  isCodeLevelDone(progress, level - 1)

export type CodeStep = { kind: 'teach'; item: CodeItem } | { kind: 'prompt'; item: CodeItem; choices: string[] }

function shuffle<T>(items: T[]): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

/** A prompt with the right meaning and others from the same group. */
export function codePrompt(group: CodeGroup, item: CodeItem): CodeStep {
  const others = new Set(CODE_GROUPS[group].items.map((c) => c.meaning))
  others.delete(item.meaning)
  return { kind: 'prompt', item, choices: shuffle([item.meaning, ...shuffle([...others]).slice(0, CHOICES - 1)]) }
}

/** Introduces the level's codes, then mixes them with ones from earlier levels, those not yet learned first. */
export function buildCodeRound(progress: Progress, level: number): CodeStep[] {
  const { group, number, items } = CODE_LEVELS[level]
  const teach = isCodeLevelDone(progress, level) ? [] : items.filter((c) => !isLearned(progress, c.id))
  const earlier = CODE_LEVELS.slice(level - number + 1, level).flatMap((l) => l.items)
  const review = shuffle(earlier).sort((a, b) => Number(isLearned(progress, a.id)) - Number(isLearned(progress, b.id)))
  const prompts: CodeItem[] = []
  while (prompts.length < CODE_PROMPTS) {
    // Each pass covers the level and one earlier code, without the same code twice in a row.
    let pass = shuffle([...items, ...review.splice(0, 1)])
    if (pass[0] === prompts.at(-1)) pass = [...pass.slice(1), pass[0]]
    prompts.push(...pass)
  }
  return [
    ...teach.map((item): CodeStep => ({ kind: 'teach', item })),
    ...prompts.slice(0, CODE_PROMPTS).map((item) => codePrompt(group, item)),
  ]
}

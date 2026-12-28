import { knownChars } from './levels'
import { DIGITS, LETTERS } from './morse'
import type { Progress } from './store'

export type CopyMode = 'words' | 'callsigns'

export const ROUND = 10

const WORDS = `
at am an as be by do go he if in is it me my no of on or so to up us we
tee tea eat ate tie ten net met man ant tan mat tin nit aim men mean meat team tame name mate time item mine nine main
and are but can day did for get had has her him his how its let may new not now off old one our out own put ran red
run sat saw say see set she sit six sun the too top two use war was way who why win yes yet you air arm art ask bad bag
bed big bit box boy bus buy car cat cup cut dog dry ear end eye far few fly fun gas got gun hat hot ice job key law leg
lot low map mix oil pay pen pie rain rest rise road rose ruin sand seat send sent star stem stir suit swim tone town
tree true turn twin user unit want warm warn wear west wire wise word work worn able also area away back ball band bank
base bell best bird blue boat body book born both call calm camp card care case city clay club coal coat code cold come
cook cool copy corn dark date days dead deep desk door down draw drop duck east easy edge even ever face fact fall farm
fast feel feet file fill film find fine fire fish five flag flat flow food foot form four free full game gate gift girl
give glad goal gold good gray grow half hand hard have head hear heat help here high hill hold home hope hour idea
into iron join jump just keep kind king knew know lake land last late lead left less life lift like line list live long
look lost loud love luck made mail make many mark mile milk mind miss moon more most move much must near neck need news
next nice none north note only open over page paid pair park part pass past path plan play poor post pull push quiz race
radio rate read real rich ride ring river rock roll roof room rope rule safe said sail salt same save seem self ship
shop show side sign silk size skin slow snow soft soil some song soon sort soul south step stop such sure take talk
tall tape task taxi tell test than that them then they thin this tide till tiny told took tool trip tube type very view
vote wait walk wall wash wave week well went were what when wide wife wild will wind wing wish with wood yard year zero
about above again alone along angle apple april beach began black block board brave bread break brown build carry catch
chain chair chief child clean clear climb clock cloud coast count cover cross dance dream drink drive early earth eight
enemy enjoy enter equal event every field fight first floor force fresh front fruit glass grand grass great green group
happy heart heavy horse house human judge knife large laugh learn leave level light lucky major maybe metal might money
month mouth music never night noise ocean offer often order other paint paper party peace phone photo piece pilot place
plain plane plant point power press price print prize proud quick quiet reach ready right round route scale score seven
shape sharp sheet shine short sight since skill sleep small smart smile smoke solid sound space speak speed spell spend
sport stage stand start state steam steel stone store storm story sugar table teach thank their there thick thing think
three tight today touch tower track trade train trust truth under until usual visit voice watch water wheel where which
while white whole world worth write wrong young antenna signal station morse weather monitor receive operator message
`
  .toUpperCase()
  .trim()
  .split(/\s+/)

// Common national prefixes. Real callsigns are a prefix, a digit, then up to three letters.
const PREFIXES =
  `K W N AA AB KB KC KD KE WA WB G M F I DL DK EA EI HA HB JA JE LA LU LZ OE OH OK ON OZ PA PY SM SP SV UA UR VE VA VK YO ZL ZS`.split(
    ' ',
  )

const pick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)]

const known = (progress: Progress) => new Set(knownChars(progress))
const usable = (word: string, chars: Set<string>) => [...word].every((c) => chars.has(c))

export function canCopyCallsigns(progress: Progress): boolean {
  const chars = known(progress)
  return DIGITS.some((d) => chars.has(d)) && PREFIXES.some((p) => usable(p, chars))
}

function group(chars: string[]): string {
  return Array.from({ length: 2 + Math.floor(Math.random() * 3) }, () => pick(chars)).join('')
}

function callsign(prefixes: string[], digits: string[], letters: string[]): string {
  const suffix = Array.from({ length: 2 + Math.floor(Math.random() * 2) }, () => pick(letters)).join('')
  return pick(prefixes) + pick(digits) + suffix
}

/** A round of different words, shortest first, using only characters met so far. */
export function buildRound(progress: Progress, mode: CopyMode): string[] {
  const chars = known(progress)
  const letters = LETTERS.filter((c) => chars.has(c))
  const round = new Set<string>()
  if (mode === 'callsigns') {
    const prefixes = PREFIXES.filter((p) => usable(p, chars))
    const digits = DIGITS.filter((c) => chars.has(c))
    while (round.size < ROUND) round.add(callsign(prefixes, digits, letters))
  } else {
    const words = [...new Set(WORDS)].filter((w) => usable(w, chars))
    while (round.size < ROUND && round.size < words.length) round.add(pick(words))
    // Too few real words early on: make up the round with letter groups.
    while (round.size < ROUND) round.add(group(letters.length > 1 ? letters : [...chars]))
  }
  return [...round].sort((a, b) => a.length - b.length)
}

const ENOUGH_WORDS = 8

/** A word using only `chars`. It never begins with, or begins, one of `others`, so typing can tell them apart. */
export function pickWord(chars: string[], maxLength: number, others: string[]): string {
  const set = new Set(chars)
  const words = WORDS.filter((w) => w.length <= maxLength && usable(w, set))
  const clash = (word: string) => others.some((o) => o.startsWith(word) || word.startsWith(o))
  let word = ''
  for (let i = 0; i < 30 && (!word || clash(word)); i++) {
    // Too few real words early on: use letter groups.
    word = words.length >= ENOUGH_WORDS ? pick(words) : group(chars).slice(0, maxLength)
  }
  return word
}

/** Marks which characters of `target` were copied, allowing for missed or extra ones (longest common subsequence). */
export function compare(target: string, typed: string): boolean[] {
  const n = target.length
  const m = typed.length
  const best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      best[i][j] = target[i] === typed[j] ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1])
    }
  }
  const copied = new Array<boolean>(n).fill(false)
  for (let i = 0, j = 0; i < n && j < m;) {
    if (target[i] === typed[j]) {
      copied[i] = true
      i++
      j++
    } else if (best[i + 1][j] >= best[i][j + 1]) i++
    else j++
  }
  return copied
}

export const SPEED_ROUND = 20
export const MAX_SPEED = 40
export const MIN_SPEED = 5

/** Short words of similar length, so speed is what makes them harder. */
export function buildSpeedRound(progress: Progress): string[] {
  const chars = known(progress)
  const letters = LETTERS.filter((c) => chars.has(c))
  const words = [...new Set(WORDS)].filter((w) => w.length >= 3 && w.length <= 5 && usable(w, chars))
  const round = new Set<string>()
  while (round.size < SPEED_ROUND && round.size < words.length) round.add(pick(words))
  const list = [...round]
  while (list.length < SPEED_ROUND) list.push(group(letters.length > 1 ? letters : [...chars]))
  return list
}

/** A little below the best so far, or the speed already in use. */
export const startSpeed = (best: number, current: number) => Math.max(MIN_SPEED, best ? best - 3 : current)

/** Climbs quickly until the first miss, then one up for a hit and two down for a miss. */
export function nextSpeed(speed: number, answers: boolean[]): number {
  const step = !answers.at(-1) ? -2 : answers.every(Boolean) ? 2 : 1
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed + step))
}

/** The average over the second half, once the speed has settled. */
export function speedReached(speeds: number[]): number {
  const settled = speeds.slice(-SPEED_ROUND / 2)
  return Math.round(settled.reduce((sum, x) => sum + x, 0) / settled.length)
}

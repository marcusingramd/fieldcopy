import { MORSE } from '../lib/morse'
import { NO_COPY, digit, type Copy } from './copy'
import type { Label, Letter, Reading } from './reader'
import { ABBREVIATIONS } from './plain'
import { copiesOf, distance, likeliest, similar } from './repeats'
import type { Spaced } from './spacing'
import { isWord } from './vocabulary'

export interface Word extends Copy {
  label: Label
  /** What it most likely was, going by the other times it was sent. */
  meant?: Copy
}

export interface Station {
  id: number
  call: string | null
  name: string | null
  place: string | null
  /** The latest report it was given. */
  report: string | null
  hz: number | null
  wpm: number | null
}

export interface Message {
  /** Position of its first letter, which stays the same as more is heard. */
  id: number
  station: number
  /** When it started and ended, in milliseconds since 1970. */
  from: number
  to: number
  words: Word[]
  hz: number | null
  wpm: number | null
}

export interface Conversation {
  stations: Station[]
  messages: Message[]
}

/** Seconds of silence after which the same station's text starts a new message. */
const REST = 6
const SURE = 0.5
/** From training: how alike two voices are, as the odds that they are the same station. */
const VOICE_SCALE = 6
/** Without good reason to tell them apart, the station that last spoke is not the one that starts now. */
const TURN = 4
const SAME_CALL = 7
const OTHER_CALL = 6
const PITCH_APART = 6
/** Decibels above the noise. Fading moves one station about this much. */
const FADES = 8
const LEVEL_APART = 5
const PACE_APART = 4
/** For two stations with the same callsign to be one: in Hz, and in doublings of the speed. */
const SAME_PITCH = 1.5
const SAME_PACE = 0.15
/** What an unsigned callsign counts for. */
const UNSIGNED = 0.4
/** Turns with little to go by only become a new station if they fit none at all. */
const UNCLEAR = -4
const PASSES = 3
/** What it is worth that a callsign, name or report is likely in itself, in the scores of `likeliest`. */
const VALID = 6
/** The confidence of a letter that comes from another time it was sent. */
const UNSURE = '6'

const middle = (values: number[]) =>
  values.length ? values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] : null
const known = (values: (number | null)[]) => values.filter((v) => v !== null)

/** A prefix, a digit and a suffix, perhaps with something after a slash. */
const CALL = /^(?:[A-Z0-9]{1,3}\/)?(?:[A-Z]{1,2}|[0-9][A-Z]|[A-Z][0-9])[0-9]{1,2}[A-Z]{1,4}(?:\/[A-Z0-9]{1,3})?$/
export const isCall = (text: string) => CALL.test(text)
const inMorse = (text: string) => [...text].map((c) => MORSE[c] ?? '').join('')
/** Whether two callsigns, one perhaps misread, are the same. */
function sameCall(a: string, b: string): boolean {
  const apart = distance(a, b)
  // Short callsigns are close to each other, but a letter can be left out of a longer one.
  if (Math.max(a.length, b.length) < 5) return apart === 0
  // Two wrong letters can come from one slip, as V sent as IU.
  return apart < 2 || (apart === 2 && distance(inMorse(a), inMorse(b)) <= 2)
}

/** The most common of several readings of the same thing. */
function agreed(values: string[], valid: (v: string) => boolean = () => true): string | null {
  const votes = new Map<string, number>()
  for (const v of values) votes.set(v, (votes.get(v) ?? 0) + (valid(v) ? 3 : 1))
  let best: string | null = null
  for (const [v, n] of votes) if (best === null || n >= (votes.get(best) ?? 0)) best = v
  return best
}

const list = (words: string) => new Set(words.trim().split(/\s+/))

/** Never a name or place, whatever the model makes of them. */
const PLAIN = list('NAME OP QTH RST UR HR IS HW BT AR SK KN BK DE ES FB TU TNX R K RIG ANT WX PWR NR')

/** Words that come right before someone's own name. */
const CUES = list('NAME OP NM HANDLE')
/** Words that are followed by a thing, not by someone's name. */
const LINKS = list('A AN THE ON IN AT OF INTO WITH BY MY UR YOUR OUR HIS HER THIS THAT NO ANY SOME I WE N S E W')
/** Ordinary words that are sometimes sent where a name could be. Leaves out those that are also names. */
const ORDINARY = list(`
A AN THE AND BUT OR IF SO AS AT BY IN ON OF OFF OUT UP DOWN TO FOR FROM WITH I ME MY WE US OUR YOU YOUR U HE SHE HIS HER IT ITS
THEY THIS THAT THESE THERE HERE WHERE WHEN WHAT WHO HOW WHY AM IS ARE BE BEEN WAS WERE DO DID DOES DOING DONE GO GOING GONE WENT
COME CAME GET GOT GIVE GAVE TAKE TOOK MAKE MADE SEE SAW SEEN HEAR HEARD COPY CALL CALLS CALLING WORK WORKED WORKING JOB RUN RUNNING
USE USED USING BUILD BUILT KIT KEY KEYS RIG RIGS RADIO STATION SIGNAL SIGNALS SIG SIGS BAND BANDS POWER WIRE ANTENNA BEAM DIPOLE
VERTICAL TOWER TUNER AMP PADDLE PADDLES FIST SPEED CODE NOISE WEATHER RAIN SNOW SUN SUNNY WIND WINDY COLD WARM HOT WET DRY CLOUDY
GOOD GUD GREAT NICE FINE BEST BETTER BAD OLD NEW BIG SMALL LONG SHORT HIGH LOW FAST SLOW HARD EASY VERY MUCH MANY MORE MOST SOME
ANY ALL BOTH EACH EVERY OTHER SAME ONLY JUST STILL ALSO AGAIN AGN NOW NW THEN TODAY TONIGHT TOMORROW YESTERDAY MORNING EVENING
NIGHT DAY WEEK MONTH YEAR YEARS YR YRS TIME HOUR HOURS LICENSED RETIRED HOME HOUSE GARDEN TREE TREES HILL MOUNTAIN LAKE RIVER PARK
FIELD TOWN CITY ROAD CAR DOG CAT WIFE FAMILY FRIEND FRIENDS COFFEE TEA BEER DINNER LUNCH CLUB CONTEST TEST NET BOOK MUSIC GAME PLAY
DRIVE PAST CALLED PLACE TRY LISTEN SEND SENDING SENT QRT QRZ QRX QRP QRO QRM QRN QSB QSY QSL QSO PSE PLS THANKS WELCOME HAPPY GLAD SURE MAYBE SORRY WOW YES
ZDRAVEJ ZDRAVI ZDRAWI RADVAM RADWAM BLAGODARA HUBAVO HUBAWO JELAA GODINA HOLA CIAO GRACIAS GRAZIE MERCI DANKE DANK HERZLICHEN
NO NOT ONE TWO THREE FOUR FIVE SIX TEN FIRST LAST NEXT BACK AWAY NEAR FAR BUG HAND STRAIGHT HPE HOPE CUAGN CUL WID ABT INTO OVER MUST TOO VIA HAVE HAS HAD CAN
ABOUT AFTER BEFORE READY RDY
`)

const SPOTS = list('PLACE TOWN VILLAGE CITY SUBURB')
/** What comes between QTH and a place. */
const NEARBY = list('IS HR NR NEAR IN')
/** What can be a name or a place when it comes before IS. Of anything else, as in DINNER IS RDY, it says what it is like. */
const SUBJECTS = list('NAME OP NM HANDLE HR QTH THIS IT')
/** Ordinary words that are also in the names of places, at the end and at the start. */
const PARTS = list('TOWN CITY LAKE HILL HILLS RIVER PARK BEACH ISLAND VALLEY SPRINGS FALLS')
const FIRST = list('ST SAN SANTA NEW OLD FORT PORT LOS LAS LA EL CAPE LAKE MOUNT MT NORTH SOUTH EAST WEST')
/** Parts of the United States, as in PORTLAND OR, and those that are more often something else when sent twice. */
const STATES = list(
  'AL AK AZ AR CA CO CT DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN MO MS MT NC ND NE NH NJ NM NV NY OH OK OR PA RI SC SD TN TX UT VA VT WA WI WV WY',
)
const UNLIKELY = list('AL AR DE GA HI IN LA ME NM OH OK')
/** How far a place is from one that is better known, as in 15 KM N OF LAUNCESTON. */
const FROM = /^(?:[0-9]+ )?(?:(?:KM|KMS|MI|MILES|N|S|E|W|NE|NW|SE|SW|NORTH|SOUTH|EAST|WEST) )+OF /

/**
 * The model sometimes takes an ordinary word for a name or a place. Those go back to being ordinary, unless they follow
 * a word such as NAME or were given as a name elsewhere in the conversation.
 */
function checkLabels(letters: Letter[], readings: Reading[]): Reading[] {
  const words: (Word & { from: number; to: number })[] = []
  letters.forEach((l, i) => {
    if (l.char === ' ' || (i && letters[i - 1].char !== ' ')) return
    let to = i + 1
    while (to < letters.length && letters[to].char !== ' ') to++
    const [word] = toWords(letters.slice(i, to), readings.slice(i, to))
    words.push({ ...word, from: i, to })
  })
  // The place of the word before, or before that when a name is sent several times.
  const before = words.map((w, i) => {
    while (i && words[i - 1].text === w.text) i--
    return i - 1
  })
  const textOf = (i: number) => words[i]?.text ?? ''
  const textBefore = (i: number) => textOf(before[i])
  const isNamed = (word: string) =>
    CUES.has(word) || (word.length > 2 && !ORDINARY.has(word) && distance(word, 'NAME') < 2)
  const cued = (i: number) => isNamed(textBefore(i))
  const isKnown = (text: string) => ORDINARY.has(text) || ABBREVIATIONS.has(text) || PLAIN.has(text)
  /** Whether IS says what something else is like, as in DINNER IS RDY. */
  const isLike = (i: number) => {
    const subject = textBefore(i) === 'IS' ? textOf(before[i] - 1) : ''
    return subject.length > 1 && !SUBJECTS.has(subject) && !isNamed(subject) && (isKnown(subject) || isWord(subject))
  }

  const checked = readings.slice()
  const set = (w: (typeof words)[number], label: Label) => {
    w.label = label
    for (let k = w.from; k < w.to; k++) checked[k] = { ...checked[k], label }
  }
  const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 3 && distance(a, b) < 2)
  const next = (from: number, count: number) => words.slice(from, from + count).map((w) => w.text)
  /** How many words are sent and then sent again, as names and places often are. */
  const twice = (from: number) =>
    [3, 2, 1].find(
      (n) => from + 2 * n <= words.length && next(from, n).every((w, k) => alike(w, textOf(from + n + k))),
    ) ?? 0
  const canBePlace = (i: number) => /^[A-Z]{3,}$/.test(textOf(i)) && !isKnown(textOf(i))
  const inTwo = (i: number) => FIRST.has(textOf(i)) && canBePlace(i + 1)
  const startsPlace = (i: number) => canBePlace(i) || inTwo(i)
  /** How many words belong to the place that starts here. */
  const lengthOf = (i: number) => twice(i) * 2 || (inTwo(i) ? (PARTS.has(textOf(i + 2)) ? 3 : 2) : 1)

  words.forEach((w, i) => {
    if (w.text === 'QTH') {
      let at = i + 1
      while (NEARBY.has(textOf(at))) at++
      if (startsPlace(at) || STATES.has(textOf(at))) for (const x of words.slice(at, at + lengthOf(at))) set(x, 'place')
    }
    if (STATES.has(w.text) && w.label !== 'name' && w.label !== 'place') {
      const pair = textOf(i + 1) === w.text && !UNLIKELY.has(w.text)
      if (pair || (textOf(i - 1) === 'IN' && w.text !== 'DE'))
        for (const x of words.slice(i, i + lengthOf(i))) set(x, 'place')
    }
    // A place can follow a name with nothing in between, as in NAME KEN KEN TOKYO TOKYO.
    let cue = before[i]
    while (textOf(cue) === 'IS' || textOf(cue) === 'HR') cue--
    const named = isNamed(textOf(cue))
    if (!named || w.label !== 'name' || textOf(i + 1) === w.text || !startsPlace(i + 1)) return
    const again = alike(textOf(i - 1), w.text)
    if (distance(w.text, textOf(i + 1)) < 2) return
    const isNew =
      words[i + 1].label === 'name' ? textOf(i + 1).slice(0, 2) !== w.text.slice(0, 2) : !isWord(textOf(i + 1))
    if (twice(i + 1) || inTwo(i + 1) || (again && isNew))
      for (const x of words.slice(i + 1, i + 1 + lengthOf(i + 1))) set(x, 'place')
  })

  const given = new Set<string>()
  words.forEach((w, i) => {
    const introduced = /^(IS|HR)$/.test(textBefore(i)) && !ORDINARY.has(w.text) && !isLike(i)
    if (w.label === 'name' && (cued(i) || introduced)) given.add(w.text)
  })
  const isGiven = (text: string) =>
    given.has(text) || (text.length > 3 && !ORDINARY.has(text) && [...given].some((n) => distance(n, text) < 2))

  words.forEach((w, i) => {
    if ((w.label === 'name' || w.label === 'place') && isLike(i) && !given.has(w.text)) return set(w, 'other')
    // As in HR SNOWING NW.
    const isNews = w.label === 'place' && textBefore(i) === 'HR' && textOf(before[i] - 1) !== 'QTH' && isWord(w.text)
    if (isNews) return set(w, 'other')
    if (w.label !== 'name' || cued(i) || isGiven(w.text)) return
    if (isKnown(w.text) || LINKS.has(textBefore(i))) set(w, 'other')
  })
  for (let i = 0; i < words.length; i++) {
    let end = i
    while (words[end]?.label === 'place') end++
    // As in KANSAS CITY.
    if (end > i && words[end]?.label === 'other' && PARTS.has(textOf(end)) && textOf(end + 1) !== 'IS')
      set(words[end++], 'place')
    // What follows a place that was sent twice is something else, and so are ordinary words after it.
    const count = twice(i) * 2
    const another = twice(i + count) && (startsPlace(i + count) || STATES.has(textOf(i + count)))
    if (count && count < end - i && !another) while (end > i + count) set(words[--end], 'other')
    const isExtra = (word: string) => isKnown(word) && !STATES.has(word) && !PARTS.has(word)
    while (end - i > 1 && (isExtra(textOf(end - 1)) || textOf(end) === 'IS')) set(words[--end], 'other')
    // As in GRASS IS WET.
    const isSubject = end - i === 1 && textOf(end) === 'IS' && isWord(textOf(i)) && !NEARBY.has(textOf(i - 1))
    if (
      (isSubject && textOf(i - 1) !== 'QTH') ||
      words.slice(i, end).every((w) => ORDINARY.has(w.text) && !STATES.has(w.text))
    )
      for (const w of words.slice(i, end)) set(w, 'other')
    // A name that follows is a place, and is often sent twice.
    if (words[i].text === 'CALLED' && SPOTS.has(textOf(i - 1)) && words[i + 1]?.label === 'other')
      for (const w of words.slice(i + 1, i + 1 + (twice(i + 1) * 2 || 1))) set(w, 'place')
    i = Math.max(i, end - 1)
  }
  return checked
}

/** Joins the letters of each word, and gives it the label most of its letters have. */
function toWords(letters: Letter[], readings: Reading[]): Word[] {
  const words: Word[] = []
  let text = ''
  let sure = ''
  let votes = new Map<Label, number>()
  const finish = () => {
    if (!text) return
    const [label] = [...votes].reduce((a, b) => (b[1] > a[1] ? b : a))
    words.push({ text, sure, label: label !== 'report' && PLAIN.has(text) ? 'other' : label })
    text = sure = ''
    votes = new Map()
  }
  letters.forEach((l, i) => {
    if (l.char === ' ') return finish()
    text += l.char
    sure += digit(l.sure ?? 1)
    votes.set(readings[i].label, (votes.get(readings[i].label) ?? 0) + 1)
  })
  finish()
  return words
}

interface Group extends Copy {
  at: number
  words: Word[]
}

/** Words of one kind that belong together, such as the parts of a place or of a callsign sent with a gap. */
function groups(words: Word[], label: Label, joiner: string): Group[] {
  const out: Group[] = []
  words.forEach((w, i) => {
    if (w.label !== label) return
    const last = out.at(-1)
    const joins =
      last && words[i - 1]?.label === label && (joiner || (!isCall(last.text) && isCall(last.text + w.text)))
    // The same thing is often sent twice.
    if (joins && w.text !== words[i - 1].text) {
      last.text += joiner + w.text
      last.sure += (joiner && '9') + w.sure
      last.words.push(w)
    } else out.push({ text: w.text, sure: w.sure, at: i, words: [w] })
  })
  return out
}

/** Words that come before someone's own name. */
const INTRODUCES = new Set(['NAME', 'OP', 'NM', 'HANDLE', 'IS', 'HR', 'AM'])

/** The signal reports in some words. One can be sent with a gap in it, and is often sent twice. */
function reports(words: Word[]): Copy[] {
  const out: Copy[] = []
  let part: Copy = NO_COPY
  for (const { text, sure, label } of words) {
    const digits = text.replaceAll('N', '9')
    const goesOn = digits.length < 3 && part.text.length < 3
    part =
      label !== 'report'
        ? NO_COPY
        : { text: (goesOn ? part.text : '') + digits, sure: (goesOn ? part.sure : '') + sure }
    if (part.text.length === 3) out.push(part)
  }
  return out
}
const isReport = (text: string) => /^[1-5][1-9]9$/.test(text)

interface Turn {
  first: number
  end: number
  words: Word[]
  voice: Float32Array
  hz: number | null
  /** Decibels above the noise. */
  level: number | null
  /** Length of a dit, in doublings. */
  pace: number | null
  /** Letters that could be measured. */
  measured: number
  /** Whether it gives its own callsign after DE, CQ or TEST. */
  signed: boolean
  /** The callsigns it gives as its own and as the other's. */
  own: string[]
  other: string[]
  /** Every callsign in it, with how sure each letter is. */
  calls: Copy[]
  station: number
}

/** Without a pause this long, in seconds, another station has to sound different. */
const PAUSE = 1
/** Letters either side of a start to compare. */
const SIDE = 10
const ENOUGH = 4
/** In dits. */
const QUICK = 4.5

/** Whether two sounds are the same in every way. Different stations can be 1 Hz, 3 dB and a tenth in speed apart. */
const isTwin = (hz: number, level: number, pace: number) => hz / 1.2 + level / 5 + pace / 0.12 < 1.7

/** Whether the letters before and after a point could come from the same station, sending on without a pause. */
function carriesOn(letters: Letter[], from: number, at: number): boolean {
  const { gap } = letters[at]
  if (gap > PAUSE) return false
  const quick = gap < (middle(known(letters.slice(at, at + SIDE).map((l) => l.dit))) ?? 0) * QUICK
  if (at && letters[at - 1].char !== ' ' && quick) return true
  const before = letters.slice(Math.max(from, at - SIDE), at)
  const after = letters.slice(at, at + SIDE)
  const pair = (key: 'hz' | 'level' | 'dit') => {
    const [a, b] = [before, after].map((side) => known(side.map((l) => l[key])))
    return a.length < ENOUGH || b.length < ENOUGH ? null : [middle(a)!, middle(b)!]
  }
  const [hz, level, dit] = [pair('hz'), pair('level'), pair('dit')]
  // Another station takes longer than the gap between two letters or words to answer.
  if (!hz || !level || !dit) return at > from && quick
  return isTwin(Math.abs(hz[0] - hz[1]), Math.abs(level[0] - level[1]), Math.abs(Math.log2(dit[0] / dit[1])))
}

/** Where each turn begins. A likely start is moved to the beginning of its word. */
function starts(letters: Letter[], readings: Reading[]): number[] {
  const found: number[] = []
  for (let i = 0; i < letters.length; i++) {
    const p = readings[i].start
    if (p < SURE || p < (readings[i - 1]?.start ?? 0) || p < (readings[i + 1]?.start ?? 0)) continue
    let at = i
    if (letters[at].char === ' ') at++
    else if (letters[at - 1]?.char !== ' ') {
      if (letters[at - 2]?.char === ' ') at--
      else if (letters[at + 1]?.char === ' ') at += 2
    }
    if (at < letters.length && at !== found.at(-1) && !carriesOn(letters, found.at(-1) ?? 0, at)) found.push(at)
  }
  return found
}

const SIGNS = new Set(['DE', 'CQ', 'TEST'])

/** A callsign after DE is the sender's own. With one of those, any other callsign is someone else's. */
function callsigns(words: Word[]): Pick<Turn, 'own' | 'other' | 'calls' | 'signed'> {
  const own = groups(words, 'from', '')
  const to = groups(words, 'to', '')
  const other = to.map((g) => g.text)
  const calls = [...own, ...to]
  const signed = own.filter(({ text, at }) => {
    while (at && words[at - 1].text === text) at--
    return SIGNS.has(words[at - 1]?.text) && isCall(text)
  })
  if (!signed.length) return { own: own.map((g) => g.text), other, calls, signed: false }
  const mine = (text: string) => !isCall(text) || signed.some((s) => sameCall(s.text, text))
  return {
    own: own.map((g) => g.text).filter(mine),
    other: [...other, ...own.map((g) => g.text).filter((text) => !mine(text))],
    calls,
    signed: true,
  }
}

function voiceOf(readings: Reading[]): Float32Array {
  const sum = new Float32Array(readings[0].voice.length)
  for (const r of readings) for (let k = 0; k < sum.length; k++) sum[k] += r.voice[k]
  const size = Math.hypot(...sum) || 1
  return sum.map((x) => x / size)
}

const alike = (a: Float32Array, b: Float32Array) => a.reduce((sum, x, k) => sum + x * b[k], 0) * VOICE_SCALE

/** How far apart two turns are in something measured, or null if it was not measured in both. */
function apart(a: Turn, b: Turn, key: 'hz' | 'level' | 'pace'): number | null {
  const [x, y] = [a[key], b[key]]
  return x === null || y === null ? null : Math.abs(x - y)
}

const twin = (a: Turn, b: Turn) => {
  const [hz, level] = [apart(a, b, 'hz'), apart(a, b, 'level')]
  // A few letters do not show the speed well.
  const pace = Math.min(a.measured, b.measured) < ENOUGH ? 0 : apart(a, b, 'pace')
  return hz !== null && level !== null && pace !== null && isTwin(hz, level, pace)
}

/** Points for how alike two turns sound, from what was measured. */
function sounds(turn: Turn, others: Turn[]): number {
  // The nearest in time, as some radios drift and signals fade.
  const [closest] = others
    .filter((t) => t.measured >= Math.min(ENOUGH, turn.measured))
    .sort((a, b) => Math.abs(a.first - turn.first) - Math.abs(b.first - turn.first))
  if (!closest || !turn.measured) return 0
  const hz = apart(turn, closest, 'hz') ?? 0
  const level = apart(turn, closest, 'level') ?? 0
  const pace = apart(turn, closest, 'pace') ?? 0
  let points = hz < 3 ? 2 : hz < 6 ? 0 : -Math.min(PITCH_APART, hz / 4)
  points += level < FADES / 2 ? 2 : level < FADES ? 0 : -Math.min(LEVEL_APART, (level - FADES) / 2 + 1)
  if (Math.min(turn.measured, closest.measured) < ENOUGH) return points
  points += pace < 0.1 ? 1 : pace < 0.25 ? 0 : -Math.min(PACE_APART, pace * 6)
  return twin(turn, closest) ? points + 2 : points
}

/** Points for or against a turn being from the station that sent some others. */
function fit(turn: Turn, others: Turn[], fresh: number): number {
  let points = sounds(turn, others)
  // Voices can only be compared within one run of the model.
  const near = others.filter((t) => t.first >= fresh && turn.first >= fresh)
  if (near.length) points += near.reduce((sum, t) => sum + alike(t.voice, turn.voice), 0) / near.length
  const own = agreed(turn.own, isCall)
  const other = agreed(turn.other, isCall)
  const signed = others.some((t) => t.signed)
  const call = agreed(
    others.filter((t) => t.signed === signed).flatMap((t) => t.own),
    isCall,
  )
  // Without DE before it, a callsign could also be that of the station being called.
  const sure = turn.signed && signed ? 1 : UNSIGNED
  if (own && call)
    points += sameCall(own, call) ? SAME_CALL * sure : isCall(own) && isCall(call) ? -OTHER_CALL * sure : -1
  if (other && call && isCall(other) && sameCall(other, call)) points -= OTHER_CALL
  // Whoever this station calls is someone else.
  if (own && isCall(own) && others.some((t) => t.other.some((c) => sameCall(c, own)))) points -= OTHER_CALL * sure
  return points
}

function isOne(a: Turn[], b: Turn[]): boolean {
  const [x, y] = [a, b].map((list) =>
    agreed(
      list.flatMap((t) => t.own),
      isCall,
    ),
  )
  if (!x || !y || !isCall(x) || !isCall(y) || !sameCall(x, y) || ![...a, ...b].some((t) => t.signed)) return false
  const far = (key: 'hz' | 'level' | 'pace') => {
    const [p, q] = [a, b].map((list) => middle(known(list.map((t) => t[key]))))
    return p === null || q === null ? Infinity : Math.abs(p - q)
  }
  return far('hz') < SAME_PITCH && far('level') < FADES && far('pace') < SAME_PACE
}

/** Sorts turns by station. First in order, then again now that what came later is known too. */
function assign(turns: Turn[], fresh: number): Turn[][] {
  let count = 0
  for (let pass = 0; pass < PASSES; pass++) {
    turns.forEach((turn, i) => {
      let best = -1
      let score = turn.measured < ENOUGH ? UNCLEAR : 0
      for (let id = 0; id < count; id++) {
        const others = turns.filter((t) => t.station === id && t !== turn)
        if (!others.length) continue
        let points = fit(turn, others, fresh)
        if (turns[i - 1]?.station === id) points -= twin(turn, turns[i - 1]) ? 0 : TURN
        if (pass && turns[i + 1]?.station === id) points -= twin(turn, turns[i + 1]) ? 0 : TURN
        if (points > score) {
          score = points
          best = id
        }
      }
      turn.station = best < 0 ? count++ : best
    })
  }
  // Two that sound alike and give the same callsign are one.
  const sent = (id: number) => turns.filter((t) => t.station === id)
  for (let a = 0; a < count; a++)
    for (let b = a + 1; b < count; b++) if (isOne(sent(a), sent(b))) for (const t of sent(b)) t.station = a
  // Number the stations in the order they are first heard.
  const members = new Map<number, Turn[]>()
  for (const t of turns) members.set(t.station, [...(members.get(t.station) ?? []), t])
  const lists = [...members.values()]
  lists.forEach((list, id) => list.forEach((t) => (t.station = id)))
  return lists
}

/** Turns read letters into who said what. `fresh` is the first letter the model read in its latest run. */
export function converse({ letters, from }: Spaced, read: Reading[], fresh: number): Conversation {
  const readings = checkLabels(letters, read)
  const begins = starts(letters, readings)
  const firstLetter = letters.findIndex((l) => l.char !== ' ')
  if (firstLetter < 0) return { stations: [], messages: [] }
  if (!begins.length || begins[0] > firstLetter + 2) begins.unshift(firstLetter)
  else begins[0] = firstLetter

  const turns = begins.map((first, i): Turn => {
    const end = begins[i + 1] ?? letters.length
    const words = toWords(letters.slice(first, end), readings.slice(first, end))
    return {
      first,
      end,
      words,
      voice: voiceOf(readings.slice(first, end)),
      hz: middle(known(letters.slice(first, end).map((l) => l.hz))),
      level: middle(known(letters.slice(first, end).map((l) => l.level))),
      pace: middle(known(letters.slice(first, end).map((l) => l.dit)).map(Math.log2)),
      measured: known(letters.slice(first, end).map((l) => l.hz)).length,
      ...callsigns(words),
      station: -1,
    }
  })

  const members = assign(turns, fresh)
  // Answering a CQ with the other's callsign first can look like the sender's own.
  const signedBy = turns.filter((t) => t.signed).flatMap((t) => t.own.map((call) => ({ call, station: t.station })))
  for (const t of turns) {
    if (t.signed) continue
    const theirs = (call: string) =>
      signedBy.some((s) => s.station !== t.station && sameCall(s.call, call)) &&
      !signedBy.some((s) => s.station === t.station && sameCall(s.call, call))
    t.other.push(...t.own.filter(theirs))
    t.own = t.own.filter((call) => !theirs(call))
  }

  const stations = members.map((list, id): Station => {
    const own = letters.filter((_, i) => list.some((t) => i >= t.first && i < t.end))
    const dit = middle(known(own.map((l) => l.dit)))
    return {
      id,
      call: agreed(
        list.flatMap((t) => t.own),
        isCall,
      ),
      name: null,
      place: null,
      report: null,
      hz: middle(known(own.map((l) => l.hz))),
      wpm: dit && Math.round(1.2 / dit),
    }
  })

  // Names, places and reports say something about the sender or about whoever they are talking to.
  const names = stations.map((): Copy[] => [])
  const places = stations.map((): Copy[] => [])
  /** Those that came after QTH. */
  const located = stations.map(() => new Set<string>())
  const said = new Set<string>()
  /** Names that a station gave as its own. */
  const own = stations.map(() => new Set<string>())
  const introduces = (turn: Turn, at: number) => INTRODUCES.has(turn.words[at - 1]?.text)
  /** The same for a name sent several times. */
  const introducesAny = (turn: Turn, at: number) => {
    while (turn.words[at - 1]?.label === 'name') at--
    return introduces(turn, at)
  }
  /** Whether a station's callsign was heard more than once, from itself or from others. */
  const certain = ({ id, call }: Station) => {
    const heard = turns.flatMap((t) => (t.station === id ? t.own : t.other))
    return call !== null && isCall(call) && heard.filter((c) => sameCall(c, call)).length > 1
  }
  turns.forEach((turn, i) => {
    const addressed = agreed(turn.other, isCall)
    const partner =
      stations.find((s) => addressed && s.call && s.id !== turn.station && sameCall(addressed, s.call))?.id ??
      turns.find((t) => addressed && t.station !== turn.station && t.own.some((c) => sameCall(addressed, c)))
        ?.station ??
      turns.slice(0, i).findLast((t) => t.station !== turn.station)?.station ??
      turns.slice(i + 1).find((t) => t.station !== turn.station)?.station
    let introduced = false
    for (const { text, at, words } of groups(turn.words, 'name', ' ')) {
      introduced = introduces(turn, at) || (introduced && turn.words[at - 1]?.label === 'name')
      // Someone who only sends their name, as in UR 599 PAUL 73, has it repeated back by the other station.
      const repeated = () =>
        turns
          .slice(i + 1)
          .some(
            (t) =>
              t.station === partner &&
              groups(t.words, 'name', ' ').some((g) => g.text === text && !introducesAny(t, g.at)),
          )
      if (!introduced && !said.has(text) && repeated()) introduced = true
      said.add(text)
      const end = words.findIndex((w) => /[/.,?]/.test(w.text))
      const parts = words.slice(0, end < 0 ? undefined : end + 1).flatMap((w) => {
        const name = w.text.replace(/[/.,?].*$/, '')
        return name ? [{ text: name, sure: w.sure.slice(0, name.length) }] : []
      })
      if (!parts.length) continue
      const whose = introduced ? turn.station : partner
      if (whose === undefined) continue
      // Sent again but read another way, as in MAI MAT, is not a second name.
      const again = parts.some((p, k) =>
        parts.some((q, l) => l < k && (similar(p.text, q.text) || p.text.slice(0, 2) === q.text.slice(0, 2))),
      )
      const found = again ? parts : copiesOf(parts)
      names[whose].push(...found)
      if (introduced) found.forEach((n) => own[whose].add(n.text))
    }
    places[turn.station].push(
      ...groups(turn.words, 'place', ' ').flatMap(({ text, at, words }) => {
        let first = at - 1
        while (NEARBY.has(turn.words[first]?.text)) first--
        const far = FROM.exec(text)?.[0].trim().split(' ').length ?? 0
        const found = copiesOf(words.slice(far)).map((p) =>
          // Sent slowly, as in C T.
          /^[A-Z]( [A-Z]){1,2}$/.test(p.text)
            ? { text: p.text.replaceAll(' ', ''), sure: p.sure.replace(/(.)./g, '$1') }
            : p,
        )
        if (turn.words[first]?.text === 'QTH')
          for (const { text } of found) if (!/^[0-9]/.test(text)) located[turn.station].add(text)
        return found
      }),
    )
    const report = likeliest(reports(turn.words), (r) => (isReport(r) ? VALID : 0))?.text
    if (report && isReport(report) && partner !== undefined) stations[partner].report = report
    if (!addressed || !isCall(addressed) || partner === undefined) return
    if (!certain(stations[partner])) stations[partner].call = addressed
  })
  // What others call a station counts as much as what it calls itself, as either can be misread.
  for (const s of stations) {
    const copies = (t: Turn, some: string[]) => t.calls.filter((c) => some.includes(c.text))
    const calls = turns.flatMap((t) => (t.station === s.id ? copies(t, t.own) : []))
    const called = turns.flatMap((t) => (t.station === s.id ? [] : copies(t, t.other)))
    // Its own come last, which decides between two heard equally often.
    const all = [
      ...called.filter((c) => [...calls.map((o) => o.text), s.call ?? ''].some((o) => sameCall(o, c.text))),
      ...calls,
    ]
    if (calls.length && certain(s)) s.call = likeliest(all, (call) => (isCall(call) ? VALID : 0))?.text ?? s.call
    // Noise read as letters is no callsign.
    if (s.call && (s.call.length > 10 || !/[0-9]/.test(s.call))) s.call = null
  }
  for (const s of stations) {
    const used = (name: string) =>
      own[s.id].has(name) && turns.some((t) => t.station !== s.id && t.words.some((w) => w.text === name))
    s.name = likeliest(names[s.id], (name) => (used(name) ? VALID : 0))?.text ?? null
    // Someone's name is no place.
    s.place =
      likeliest(
        places[s.id].filter((p) => !names.some((list) => list.some((n) => n.text === p.text))),
        (place) => (located[s.id].has(place) ? VALID : 0),
      )?.text ?? null
  }

  const named = new Set(stations.flatMap(({ name }) => (name && name.length > 2 && !ORDINARY.has(name) ? [name] : [])))
  const calls = stations.flatMap(({ call }) => (call && isCall(call) ? [call] : []))
  /** Adds what a misread callsign or name was, if it was one that is known by now. */
  const corrected = (word: Word): Word => {
    const { text, label } = word
    const options =
      label === 'from' || label === 'to'
        ? calls.filter((c) => sameCall(c, text))
        : label === 'name'
          ? [...named].filter((n) => similar(n, text))
          : []
    if (!options.length || options.includes(text)) return word
    const [nearest] = options.toSorted((a, b) => distance(a, text) - distance(b, text))
    return {
      ...word,
      meant: { text: nearest, sure: nearest.replace(/./g, (c, i) => (text[i] === c ? word.sure[i] : UNSURE)) },
    }
  }
  const messages: Message[] = []
  // A start that turned out to be the same station again is not a new message.
  const joined = turns.filter((t, i) => {
    const same = turns[i - 1]?.station === t.station
    if (same) turns.findLast((x, k) => k < i && (k === 0 || turns[k - 1].station !== x.station))!.end = t.end
    return !same
  })
  for (const turn of joined) {
    // A long pause by the same station, as between two calls, starts a new message.
    const parts = [turn.first]
    for (let i = turn.first + 1; i < turn.end; i++) if (letters[i].char !== ' ' && letters[i].gap > REST) parts.push(i)
    parts.forEach((first, k) => {
      const end = parts[k + 1] ?? turn.end
      const own = letters.slice(first, end)
      const spoken = own.filter((l) => l.char !== ' ')
      if (!spoken.length) return
      const dit = middle(known(own.map((l) => l.dit)))
      messages.push({
        id: from[first],
        station: turn.station,
        from: spoken[0].utc,
        to: spoken[spoken.length - 1].utc,
        words: toWords(own, readings.slice(first, end)).map((w) =>
          corrected(w.label === 'other' && named.has(w.text) ? { ...w, label: 'name' } : w),
        ),
        hz: middle(known(own.map((l) => l.hz))),
        wpm: dit && Math.round(1.2 / dit),
      })
    })
  }
  return { stations, messages }
}

import type { Label, Letter, Reading } from './reader'

export interface Word {
  text: string
  label: Label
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
const PASSES = 3

const middle = (values: number[]) =>
  values.length ? values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] : null
const known = (values: (number | null)[]) => values.filter((v) => v !== null)

export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)))
    row = next
  }
  return row[b.length]
}

/** A prefix, a digit and a suffix, perhaps with something after a slash. */
const CALL = /^(?:[A-Z0-9]{1,3}\/)?(?:[A-Z]{1,2}|[0-9][A-Z]|[A-Z][0-9])[0-9]{1,2}[A-Z]{1,4}(?:\/[A-Z0-9]{1,3})?$/
export const isCall = (text: string) => CALL.test(text)
/** Whether two callsigns, one perhaps misread, are the same. */
const sameCall = (a: string, b: string) => distance(a, b) <= (Math.min(a.length, b.length) > 4 ? 1 : 0)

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
const PLAIN = list('NAME OP QTH RST UR HR IS HW BT AR SK KN BK DE ES FB TU TNX R K RIG ANT WX PWR')

/** Words that come right before someone's own name. */
const CUES = list('NAME OP NM HANDLE')
/** Words that are followed by a thing, not by someone's name. */
const LINKS = list('A AN THE ON IN AT OF INTO WITH BY MY UR YOUR OUR HIS HER THIS THAT NO ANY SOME I WE')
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
TRY LISTEN SEND SENDING SENT QRT QRZ QRX QRP QRO QRM QRN QSB QSY QSL QSO PSE PLS THANKS WELCOME HAPPY GLAD SURE MAYBE SORRY WOW YES
NO NOT ONE TWO THREE FOUR FIVE SIX TEN FIRST LAST NEXT BACK AWAY NEAR FAR BUG HAND STRAIGHT HPE HOPE CUAGN CUL WID ABT INTO OVER
`)

/**
 * The model sometimes takes an ordinary word for a name. Those go back to being ordinary, unless they follow a word
 * such as NAME or were given as a name elsewhere in the conversation.
 */
function checkNames(letters: Letter[], readings: Reading[]): Reading[] {
  const words: (Word & { from: number; to: number })[] = []
  letters.forEach((l, i) => {
    if (l.char === ' ' || (i && letters[i - 1].char !== ' ')) return
    let to = i + 1
    while (to < letters.length && letters[to].char !== ' ') to++
    const [word] = toWords(letters.slice(i, to), readings.slice(i, to))
    words.push({ ...word, from: i, to })
  })
  // The word before, or before that when a name is sent several times.
  const before = words.map((w, i) => {
    while (i && words[i - 1].text === w.text) i--
    return words[i - 1] as Word | undefined
  })
  const cued = (i: number) => {
    const word = before[i]?.text ?? ''
    return CUES.has(word) || (word.length > 2 && !ORDINARY.has(word) && distance(word, 'NAME') < 2)
  }
  const given = new Set<string>()
  words.forEach((w, i) => {
    if (w.label === 'name' && (cued(i) || (/^(IS|HR)$/.test(before[i]?.text ?? '') && !ORDINARY.has(w.text))))
      given.add(w.text)
  })
  const isGiven = (text: string) =>
    given.has(text) || (text.length > 3 && !ORDINARY.has(text) && [...given].some((n) => distance(n, text) < 2))

  const checked = readings.slice()
  words.forEach((w, i) => {
    if (w.label !== 'name' || cued(i) || isGiven(w.text)) return
    if (!ORDINARY.has(w.text) && !LINKS.has(before[i]?.text ?? '')) return
    w.label = 'other'
    for (let k = w.from; k < w.to; k++) checked[k] = { ...checked[k], label: 'other' }
  })
  return checked
}

/** Joins the letters of each word, and gives it the label most of its letters have. */
function toWords(letters: Letter[], readings: Reading[]): Word[] {
  const words: Word[] = []
  let text = ''
  let votes = new Map<Label, number>()
  const finish = () => {
    if (!text) return
    const [label] = [...votes].reduce((a, b) => (b[1] > a[1] ? b : a))
    words.push({ text, label: (label === 'name' || label === 'place') && PLAIN.has(text) ? 'other' : label })
    text = ''
    votes = new Map()
  }
  letters.forEach((l, i) => {
    if (l.char === ' ') return finish()
    text += l.char
    votes.set(readings[i].label, (votes.get(readings[i].label) ?? 0) + 1)
  })
  finish()
  return words
}

/** Words of one kind that belong together, such as the parts of a place or of a callsign sent with a gap. */
function groups(words: Word[], label: Label, joiner: string): { text: string; at: number }[] {
  const out: { text: string; at: number }[] = []
  words.forEach((w, i) => {
    if (w.label !== label) return
    const last = out.at(-1)
    const joins =
      last && words[i - 1]?.label === label && (joiner || (!isCall(last.text) && isCall(last.text + w.text)))
    // The same thing is often sent twice.
    if (joins && w.text !== words[i - 1].text) last.text += joiner + w.text
    else out.push({ text: w.text, at: i })
  })
  return out
}

/** Something of several words that was sent twice, once. */
function once(text: string): string {
  const words = text.split(' ')
  const half = words.length / 2
  return words.slice(0, half).join(' ') === words.slice(half).join(' ') ? words.slice(0, half).join(' ') : text
}

/** Words that come before someone's own name. */
const INTRODUCES = new Set(['NAME', 'OP', 'NM', 'HANDLE', 'IS', 'HR', 'AM'])

interface Turn {
  first: number
  end: number
  words: Word[]
  voice: Float32Array
  hz: number | null
  /** The callsigns it gives as its own and as the other's. */
  own: string[]
  other: string[]
  station: number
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
    if (at < letters.length && at !== found.at(-1)) found.push(at)
  }
  return found
}

function voiceOf(readings: Reading[]): Float32Array {
  const sum = new Float32Array(readings[0].voice.length)
  for (const r of readings) for (let k = 0; k < sum.length; k++) sum[k] += r.voice[k]
  const size = Math.hypot(...sum) || 1
  return sum.map((x) => x / size)
}

const alike = (a: Float32Array, b: Float32Array) => a.reduce((sum, x, k) => sum + x * b[k], 0) * VOICE_SCALE

/** Points for or against a turn being from the station that sent some others. */
function fit(turn: Turn, others: Turn[], fresh: number): number {
  let points = 0
  // Voices can only be compared within one run of the model.
  const near = others.filter((t) => t.first >= fresh && turn.first >= fresh)
  if (near.length) points += near.reduce((sum, t) => sum + alike(t.voice, turn.voice), 0) / near.length
  // The nearest in time, as some radios drift.
  const [closest] = others
    .filter((t) => t.hz !== null)
    .sort((a, b) => Math.abs(a.first - turn.first) - Math.abs(b.first - turn.first))
  if (closest?.hz && turn.hz !== null) {
    const apart = Math.abs(closest.hz - turn.hz)
    points += apart < 3 ? 2 : apart < 6 ? 0 : -Math.min(PITCH_APART, apart / 4)
  }
  const own = agreed(turn.own, isCall)
  const other = agreed(turn.other, isCall)
  const call = agreed(
    others.flatMap((t) => t.own),
    isCall,
  )
  if (own && call) points += sameCall(own, call) ? SAME_CALL : isCall(own) && isCall(call) ? -OTHER_CALL : -1
  if (other && call && isCall(other) && sameCall(other, call)) points -= OTHER_CALL
  // Whoever this station calls is someone else.
  if (own && isCall(own) && others.some((t) => t.other.some((c) => sameCall(c, own)))) points -= OTHER_CALL
  return points
}

/** Sorts turns by station. First in order, then again now that what came later is known too. */
function assign(turns: Turn[], fresh: number): Turn[][] {
  let count = 0
  for (let pass = 0; pass < PASSES; pass++) {
    turns.forEach((turn, i) => {
      let best = -1
      let score = 0
      for (let id = 0; id < count; id++) {
        const others = turns.filter((t) => t.station === id && t !== turn)
        if (!others.length) continue
        let points = fit(turn, others, fresh)
        if (turns[i - 1]?.station === id) points -= TURN
        if (pass && turns[i + 1]?.station === id) points -= TURN
        if (points > score) {
          score = points
          best = id
        }
      }
      turn.station = best < 0 ? count++ : best
    })
  }
  // Number the stations in the order they are first heard.
  const members = new Map<number, Turn[]>()
  for (const t of turns) members.set(t.station, [...(members.get(t.station) ?? []), t])
  const lists = [...members.values()]
  lists.forEach((list, id) => list.forEach((t) => (t.station = id)))
  return lists
}

/** Turns read letters into who said what. `fresh` is the first letter the model read in its latest run. */
export function converse(letters: Letter[], read: Reading[], fresh: number): Conversation {
  const readings = checkNames(letters, read)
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
      own: groups(words, 'from', '').map((g) => g.text),
      other: groups(words, 'to', '').map((g) => g.text),
      station: -1,
    }
  })

  const members = assign(turns, fresh)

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
  const names = stations.map((): string[] => [])
  const places = stations.map((): string[] => [])
  const said = new Set<string>()
  const introduces = (turn: Turn, at: number) => INTRODUCES.has(turn.words[at - 1]?.text)
  turns.forEach((turn, i) => {
    const addressed = agreed(turn.other, isCall)
    const partner =
      stations.find((s) => addressed && s.call && s.id !== turn.station && sameCall(addressed, s.call))?.id ??
      turns.slice(0, i).findLast((t) => t.station !== turn.station)?.station ??
      turns.slice(i + 1).find((t) => t.station !== turn.station)?.station
    let introduced = false
    for (const { text, at } of groups(turn.words, 'name', ' ')) {
      introduced = introduces(turn, at) || (introduced && turn.words[at - 1]?.label === 'name')
      // Someone who only sends their name, as in UR 599 PAUL 73, has it repeated back by the other station.
      const repeated = () =>
        turns
          .slice(i + 1)
          .some(
            (t) =>
              t.station === partner &&
              groups(t.words, 'name', ' ').some((g) => g.text === text && !introduces(t, g.at)),
          )
      if (!introduced && !said.has(text) && repeated()) introduced = true
      said.add(text)
      if (introduced) names[turn.station].push(text)
      else if (partner !== undefined) names[partner].push(text)
    }
    places[turn.station].push(...groups(turn.words, 'place', ' ').map((g) => once(g.text)))
    const report = agreed(groups(turn.words, 'report', '').map((g) => g.text.replaceAll('N', '9')))
    if (report && partner !== undefined) stations[partner].report = report
    // A station that was called but never gave its own callsign.
    if (addressed && isCall(addressed) && partner !== undefined) stations[partner].call ??= addressed
  })
  for (const s of stations) {
    s.name = agreed(names[s.id])
    s.place = agreed(places[s.id])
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
        id: first,
        station: turn.station,
        from: spoken[0].utc,
        to: spoken[spoken.length - 1].utc,
        words: toWords(own, readings.slice(first, end)),
        hz: middle(known(own.map((l) => l.hz))),
        wpm: dit && Math.round(1.2 / dit),
      })
    })
  }
  return { stations, messages }
}

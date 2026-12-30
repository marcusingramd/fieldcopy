import type { Copy } from './copy'
import type { Word } from './conversation'

/** Several words that mean something together, longest first. */
const PHRASES: [string, string][] = [
  ['TNX FER QSO', 'thanks for the contact'],
  ['HPE CUAGN', 'hope to see you again'],
  ['HPE CU AGN', 'hope to see you again'],
  ['UR RST IS', 'your signal report is'],
  ['UR RST', 'your signal report is'],
  ['U R RST', 'your signal report is'],
  ['HW COPY', 'how do you copy?'],
  ['WX HR IS', 'the weather here is'],
  ['WX HR', 'weather here'],
  ['WX RPT', 'weather report'],
  ['MY QTH', 'my location'],
  ['UR QTH', 'your location'],
  ['R U', 'are you'],
  ['FOR AR', 'for amateur radio'],
  ['TNX FER THE QSO', 'thanks for the contact'],
  ['TU FER THE QSO', 'thank you for the contact'],
  ['TU FER QSO', 'thank you for the contact'],
  ['N OF', 'north of'],
  ['S OF', 'south of'],
  ['E OF', 'east of'],
  ['W OF', 'west of'],
  ['THE N', 'the north'],
  ['THE S', 'the south'],
  ['THE E', 'the east'],
  ['THE W', 'the west'],
  ['RST IS', 'signal report'],
  ['UR SIG', 'your signal'],
  ['HW CPY', 'how do you copy?'],
  ['NAME IS', 'my name is'],
  ['NAME HR IS', 'my name is'],
  ['NAME HR', 'my name is'],
  ['QTH IS', 'my location is'],
  ['QTH HR IS', 'my location is'],
  ['QTH HR', 'my location is'],
  ['OP IS', 'operator is'],
  ['INV VEE', 'inverted vee'],
  ['HI HI', 'haha'],
  ['R R', 'received'],
  ['E E', 'bye'],
  ['73 73', 'best regards'],
  ['VY 73', 'best regards'],
  ['BEST 73', 'best regards'],
  ['TNX FER CALL', 'thanks for the call'],
  ['TNX QSO', 'thanks for the contact'],
  ['TNX FB QSO', 'thanks for the excellent contact'],
]

const WORDS: Record<string, string> = Object.fromEntries(
  `CQ calling any station|DE this is|K over|KN over to you|AR end of message|SK end of contact|BK back to you|BT .|AS wait
R received|RR received|TU thank you|TNX thanks|TKS thanks|UR your|U you|ES and|FER for|FB excellent|OM old friend|DR dear
GM good morning|GA good afternoon|GE good evening|GN good night|GD good day|GB goodbye|GL good luck|GUD good|HR here|HW how do you copy?
CPY copy|CFM confirmed|PSE please|AGN again|ABT about|VY very|MNI many|WX weather|TEMP temperature|ANT antenna|PWR power|RIG radio
RST signal report|RPRT report|RPT report|SIG signal|SIGS signals|QTH my location is|QSO contact|QSL confirmed|QRZ who is calling?
QRM interference|QRN static|QSB fading|QRS slower please|QRQ faster please|QRP low power|QRO high power|QRT closing down|QRV ready
QRX stand by|QSY changing frequency|QRL frequency in use|CUAGN see you again|CUL see you later|CU see you|HPE hope|CONDX conditions
COND conditions|CONGRATS congratulations|NAME my name is|OP operator|NR number|STN station|STNS stations|DX long distance|HI haha
WKD worked|WID with|YRS years|YR year|SRI sorry|TMW tomorrow|BURO bureau|XYL wife|YL lady operator|LIC licensed|SOLID solid
73 best regards|72 best regards|88 love and kisses|EE bye|CL closing down|SN understood|HH correction:|TEST contest|OK OK
MTRS metres|FT feet|WRK work|WRKG working|GG going|NW now|THRU through|BCNU see you|CUZ because|INFO information|HNY happy new year|BTU back to you
FRM from|PLSNT pleasant|PROPGN propagation|PROP propagation|BRK break|ATM at the moment|VG very good|HBREW homebrew|HMBREW homebrew
HIHI haha|HWCPY how do you copy?|WXHR weather here|WXRPT weather report|WXRPRT weather report|RU are you|IM I'm|IVE I've|ITS it's|THATS that's|DONT don't|DIDNT didn't|CANT can't|ISNT isn't|PLS please|SKED schedule
HVE have|HV have|KNW know|TDA today|YDA yesterday|TMRW tomorrow|XMAS Christmas|FREQ frequency|DEG degrees|XCVR transceiver|TRX transceiver
XMTR transmitter|RCVR receiver|VERT vertical|NITE night|TKU thank you|WRKD worked|CPI copy|CPYD copied|SUM some|ENUF enough
AWDH goodbye|AWDS goodbye|VSICKO everything|ZDR hello|ZDRAVEJ hello|ZDRAWEJ hello|BLAGODARA thank you|BLG thank you
BTR better|BTW by the way|CLD called|CLG calling|CLR clear|CUD could|CUM come|DIFF difference|DWN down|ENJ enjoy|EVE evening
EVNG evening|EVY every|FONE phone|FWD forward|GESS guess|GLD glad|GND ground|GRP group|GVG giving|HLO hello|HPY happy|HRD heard
HRS hours|HVY heavy|HWY highway|INV inverted|INVVEE inverted vee|JST just|KEYR keyer|LID poor operator|LNG long|LOOKG looking
LSN listen|LTR later|LVG leaving|MGR manager|MINS minutes|MRNG morning|AFTN afternoon|MSG message|MSGS messages|NCS net control
NIL nothing|OPR operator|OPS operators|OVR over|PBL problem|PROB probably|PSBL possible|RCD received
RCVD received|RCVG receiving|RCV receive|SASE stamped envelope|SED said|SEZ says|SHUD should|SPKR speaker
TFC traffic|THO though|TNG thing|TRBL trouble|TRCVR transceiver|TWR tower|TXT text|UFB really excellent|URS yours|VFB very good
WKG working|WKND weekend|WTS watts|WUD would|YDAY yesterday|YTDY yesterday|YRSELF yourself|BATT battery|DPL dipole|EFHW end-fed half wave
BKFST breakfast|XTAL crystal|BTH both|BLV believe|BFR before|CLSD closed|BST best|GMT GMT|LOTW LoTW|EQSL eQSL|SOTA SOTA|POTA POTA
QRG frequency|QRK readability|QRU nothing more for you|QSA signal strength|QSP relay|QTC message|QTR time|QRPP very low power
SXQO also|TASSY Tasmania`
    .split(/[|\n]/)
    .map((line) => {
      const space = line.indexOf(' ')
      return [line.slice(0, space), line.slice(space + 1)]
    }),
)

/** Explained when sent, but too short to tell where a word ends. */
const SHORT: Record<string, string> = {
  LP: 'long path',
  SP: 'short path',
  OT: 'old timer',
  RX: 'receiver',
  TX: 'transmitter',
  B4: 'before',
}

const UNITS: Record<string, string> = { W: 'watts', C: '°C', F: '°F' }
const PLACE_WORDS: Record<string, string> = { KM: 'km', OF: 'of', N: 'north', S: 'south', E: 'east', W: 'west' }

export const ABBREVIATIONS = new Set([
  ...Object.keys(UNITS),
  ...Object.keys(WORDS),
  ...PHRASES.flatMap(([p]) => p.split(' ')),
])

/** Common English words, which would shout in capitals, and names, which keep their first capital. */
const title = (text: string) => text.replace(/[A-Z]+/g, (w) => w[0] + w.slice(1).toLowerCase())

/** Ends with the same mark as was sent. */
function ended(written: string, sent: string): string {
  const mark = /[?.,]$/.exec(sent)?.[0] ?? ''
  return written.endsWith(mark) ? written : written + mark
}

export interface Piece extends Copy {
  label: Word['label']
}

/** Written out, a word is as sure as its least sure letter. */
const spread = (text: string, sure: string) => ([...sure].toSorted()[0] ?? '9').repeat(text.length)

/** Sent twice alike, so the surer reading of each letter counts. */
const surest = (a: string, b: string) =>
  a.length === b.length ? [...a].map((x, i) => (x > b[i] ? x : b[i])).join('') : a

/** Writes abbreviations out in full. Callsigns, reports and anything with a digit stay as sent. */
export function plain(sent: Word[]): Piece[] {
  const words = sent.map((w) => (w.meant ? { ...w, ...w.meant } : w))
  const out: Piece[] = []
  let i = 0
  // Without a number before them, these are not units.
  const isUnit = (at: number) => /\d$/.test(words[at - 1]?.text ?? '')
  while (i < words.length) {
    const { text, sure, label } = words[i]
    // Said twice to be sure it is heard.
    const sent = label === 'report' && /^\d/.test(text) ? text.replaceAll('N', '9') : text
    if (
      label !== 'other' &&
      out.at(-1)?.label === label &&
      (words[i - 1]?.text === text || out.at(-1)?.text === sent)
    ) {
      const last = out[out.length - 1]
      last.sure = surest(last.sure, sure)
      i++
      continue
    }
    if (label === 'name' || label === 'place') {
      const place = PLACE_WORDS[text]
      out.push(place ? { text: place, sure: spread(place, sure), label } : { text: title(text), sure, label })
    } else if (label === 'report') out.push({ text: sent, sure, label })
    else if (label !== 'other') out.push({ text, sure, label })
    else {
      const phrase = PHRASES.find(([sent]) =>
        sent.split(' ').every((w, k) => {
          const word = words[i + k]
          return (
            word?.label === 'other' && word.text.replace(k === sent.split(' ').length - 1 ? /[?.,]$/ : '', '') === w
          )
        }),
      )
      if (phrase) {
        const count = phrase[0].split(' ').length
        const written = ended(phrase[1], words[i + count - 1].text)
        const sent = words.slice(i, i + count).map((w) => w.sure)
        out.push({ text: written, sure: spread(written, sent.join('')), label })
        i += count
        continue
      }
      const base = text.length > 1 ? text.replace(/[?.,]$/, '') : text
      const unit = UNITS[base]
      const written = unit
        ? isUnit(i)
          ? unit
          : base
        : Object.hasOwn(WORDS, base)
          ? WORDS[base]
          : Object.hasOwn(SHORT, base)
            ? SHORT[base]
            : /\d/.test(base)
              ? base
              : base.toLowerCase()
      // Calling CQ several times is still one call.
      const last = out.at(-1)
      if (last?.text === written && Object.hasOwn(WORDS, base)) last.sure = surest(last.sure, spread(written, sure))
      else {
        const all = base === text ? written : ended(written, text)
        const same = all.toLowerCase() === text.toLowerCase()
        out.push({ text: all, sure: same ? sure : spread(all, sure), label })
      }
    }
    i++
  }
  // A break between subjects reads as the end of a sentence.
  const kept = out.filter((p, k) => !/^[.,]$/.test(p.text) || (k > 0 && !/[.,?]$/.test(out[k - 1].text)))
  return kept.map((p, k) => {
    const text = p.text === 'i' ? 'I' : p.text
    return { ...p, text: k === 0 || /[.?]$/.test(kept[k - 1].text) ? text[0].toUpperCase() + text.slice(1) : text }
  })
}

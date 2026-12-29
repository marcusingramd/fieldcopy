import type { Word } from './conversation'

/** Several words that mean something together, longest first. */
const PHRASES: [string, string][] = [
  ['TNX FER QSO', 'thanks for the contact'],
  ['HPE CUAGN', 'hope to see you again'],
  ['HPE CU AGN', 'hope to see you again'],
  ['UR RST IS', 'your signal report is'],
  ['UR RST', 'your signal report is'],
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
W watts|MTRS metres|FT feet|WRK work|WRKG working|GG going|NW now|THRU through|BCNU see you|CUZ because|INFO information|HNY happy new year|BTU back to you`
    .split(/[|\n]/)
    .map((line) => {
      const space = line.indexOf(' ')
      return [line.slice(0, space), line.slice(space + 1)]
    }),
)

export const ABBREVIATIONS = new Set([...Object.keys(WORDS), ...PHRASES.flatMap(([p]) => p.split(' '))])

/** Common English words, which would shout in capitals, and names, which keep their first capital. */
const title = (text: string) => text.replace(/[A-Z]+/g, (w) => w[0] + w.slice(1).toLowerCase())

export interface Piece {
  text: string
  label: Word['label']
}

/** Writes abbreviations out in full. Callsigns, reports and anything with a digit stay as sent. */
export function plain(words: Word[]): Piece[] {
  const out: Piece[] = []
  let i = 0
  while (i < words.length) {
    const { text, label } = words[i]
    // Said twice to be sure it is heard.
    if (label !== 'other' && out.at(-1)?.label === label && words[i - 1]?.text === text) {
      i++
      continue
    }
    if (label === 'name' || label === 'place') out.push({ text: title(text), label })
    else if (label === 'report') out.push({ text: text.replaceAll('N', '9'), label })
    else if (label !== 'other') out.push({ text, label })
    else {
      const phrase = PHRASES.find(([sent]) =>
        sent.split(' ').every((w, k) => {
          const word = words[i + k]
          return word?.label === 'other' && word.text.replace(/\?$/, '') === w
        }),
      )
      if (phrase) {
        const count = phrase[0].split(' ').length
        const asked = words[i + count - 1].text.endsWith('?') && !phrase[1].endsWith('?')
        out.push({ text: phrase[1] + (asked ? '?' : ''), label })
        i += count
        continue
      }
      const asked = text.endsWith('?') && text.length > 1
      const base = asked ? text.slice(0, -1) : text
      const written = Object.hasOwn(WORDS, base) ? WORDS[base] : /\d/.test(base) ? base : base.toLowerCase()
      // Calling CQ several times is still one call.
      if (!(out.at(-1)?.text === written && Object.hasOwn(WORDS, base)))
        out.push({ text: written + (asked && !written.endsWith('?') ? '?' : ''), label })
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

import type { Copy } from './copy'
import type { Word } from './conversation'
import abbreviations from './words/abbreviations.txt?raw'
import phrases from './words/phrases.txt?raw'

/** Several words that mean something together, longest first. */
const PHRASES = phrases
  .trim()
  .split('\n')
  .map((line) => line.split(' | ') as [string, string])

const WORDS: Record<string, string> = Object.fromEntries(
  abbreviations
    .trim()
    .split('\n')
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

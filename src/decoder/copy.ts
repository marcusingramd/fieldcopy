/** Decoded text, with how sure the model is of each character. */
export interface Copy {
  text: string
  /** A digit for each character of the text, from 0 to 9 for 100%. */
  sure: string
}

export const NO_COPY: Copy = { text: '', sure: '' }

export const digit = (sure: number) => String(Math.min(9, Math.floor(sure * 10)))

/** Puts one after the other, with a single space where both have one. */
export function join(a: Copy, b: Copy, most = Infinity): Copy {
  let { text, sure } = a
  for (let i = 0; i < b.text.length; i++) {
    if (b.text[i] === ' ' && text.endsWith(' ')) continue
    text += b.text[i]
    sure += b.sure[i]
  }
  return { text: text.slice(-most), sure: sure.slice(-most) }
}

/** The end of the text, starting with a whole word. */
export function latest(copy: Copy, most: number): Copy {
  const { text, sure } = copy
  if (text.length <= most) return copy
  const from = text.indexOf(' ', text.length - most) + 1 || text.length - most
  return { text: text.slice(from), sure: sure.slice(from) }
}

export type Doubt = 'none' | 'some' | 'much'

/**
 * The model is seldom unsure, so 80% is low for it. In weak signals about a third of the letters below 90% are wrong,
 * and half of those below 60%.
 */
const doubt = (tenths: number): Doubt => (tenths < 6 ? 'much' : tenths < 9 ? 'some' : 'none')

/** The text in parts that are equally sure. */
export function parts({ text, sure }: Copy): { text: string; doubt: Doubt }[] {
  const found: { text: string; doubt: Doubt }[] = []
  for (let i = 0; i < text.length; i++) {
    const level = text[i] === ' ' ? 'none' : doubt(Number(sure[i]))
    const last = found.at(-1)
    if (last?.doubt === level) last.text += text[i]
    else found.push({ text: text[i], doubt: level })
  }
  return found
}

import { Activities, CONTACTS, FALLING, KEYING, SPEED, WORDS } from '../components/Activities'
import { speedText } from '../lib/points'
import { useData } from '../lib/store'

/** Each score by name, as in "Words 212, callsigns 589". */
const list = (scores: unknown[]) => {
  const text = scores.join(', ').toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function PracticePage() {
  const { points, speed } = useData().progress
  const copy = [points.words && `Words ${points.words}`, points.callsigns && `Callsigns ${points.callsigns}`].filter(
    Boolean,
  )
  const keyed = [
    points.keyedCharacters && `Characters ${points.keyedCharacters}`,
    points.keyedWords && `Words ${points.keyedWords}`,
  ].filter(Boolean)
  const contacts = [
    points.contact && `One contact ${points.contact}`,
    points.contest && `Contest ${points.contest}`,
    points.pileup && `Pile-up ${points.pileup}`,
  ].filter(Boolean)
  return (
    <Activities
      items={[
        { ...FALLING, detail: points.falling ? `Best ${points.falling}` : undefined },
        { ...WORDS, detail: list(copy) },
        { ...SPEED, detail: speed.wpm ? `Best ${speedText(speed)}` : undefined },
        { ...KEYING, detail: list(keyed) },
        { ...CONTACTS, detail: list(contacts) },
      ]}
    />
  )
}

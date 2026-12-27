import { Activities, FALLING, KEYING, WORDS } from '../components/Activities'
import { useData } from '../lib/store'
import { ROUND } from '../lib/words'

export function Games() {
  const { best } = useData().progress
  const copy = [
    best.words && `Best ${best.words}/${ROUND}`,
    best.callsigns && `Callsigns ${best.callsigns}/${ROUND}`,
  ].filter(Boolean)
  const keyed = [
    best.keyedCharacters && `Characters ${best.keyedCharacters}%`,
    best.keyedWords && `Words ${best.keyedWords}%`,
  ].filter(Boolean)
  return (
    <Activities
      items={[
        { ...FALLING, detail: best.falling ? `Best ${best.falling}` : undefined },
        { ...WORDS, detail: copy.join(', ') },
        { ...KEYING, detail: keyed.join(', ') },
      ]}
    />
  )
}

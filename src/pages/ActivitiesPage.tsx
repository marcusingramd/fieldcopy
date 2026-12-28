import { Activities, DECODER, FALLING, KEYING, PROSIGNS, SPEED, WORDS } from '../components/Activities'
import { ALL_CODES, isLearned } from '../lib/codes'
import { useData } from '../lib/store'
import { ROUND } from '../lib/words'

export function ActivitiesPage() {
  const { progress } = useData()
  const { best } = progress
  const learned = ALL_CODES.filter((c) => isLearned(progress, c.id)).length
  const falling = [best.falling && `Best ${best.falling}`, best.fallingWords && `Words ${best.fallingWords}`].filter(
    Boolean,
  )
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
        { ...FALLING, detail: falling.join(', ') },
        { ...WORDS, detail: copy.join(', ') },
        { ...SPEED, detail: best.speed ? `Best ${best.speed} WPM` : undefined },
        { ...PROSIGNS, detail: learned ? `${learned} of ${ALL_CODES.length} learned` : undefined },
        { ...KEYING, detail: keyed.join(', ') },
        DECODER,
      ]}
    />
  )
}

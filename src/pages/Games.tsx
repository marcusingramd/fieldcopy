import { Activities, FALLING, WORDS } from '../components/Activities'
import { useData } from '../lib/store'
import { ROUND } from '../lib/words'

export function Games() {
  const { best } = useData().progress
  const copy = [
    best.words && `Best ${best.words}/${ROUND}`,
    best.callsigns && `Callsigns ${best.callsigns}/${ROUND}`,
  ].filter(Boolean)
  return (
    <Activities
      items={[
        { ...FALLING, detail: best.falling ? `Best ${best.falling}` : undefined },
        { ...WORDS, detail: copy.join(', ') },
      ]}
    />
  )
}

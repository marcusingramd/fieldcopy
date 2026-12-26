import { Activities, FALLING } from '../components/Activities'
import { useData } from '../lib/store'

export function Games() {
  const { best } = useData().progress
  return <Activities items={[{ ...FALLING, detail: best.falling ? `Best ${best.falling}` : undefined }]} />
}

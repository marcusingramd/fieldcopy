import { markBackedUp, today } from '../lib/device'
import { platform } from '#platform'
import { getData, importData } from '../lib/store'
import { getLog, loadLog, restoreLog } from './log'

/** Saves progress, settings and the log in one file. */
export async function backup() {
  await loadLog()
  const { contacts, activations } = getLog()
  const content = JSON.stringify({ ...getData(), log: { contacts, activations } }, null, 2)
  if (await platform.saveFile(content, `fieldcopy-${today()}.json`, 'application/json')) markBackedUp()
}

export async function restore(json: string) {
  importData(json)
  await restoreLog((JSON.parse(json) as { log?: unknown }).log)
}

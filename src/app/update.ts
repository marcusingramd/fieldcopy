import { invoke } from '@tauri-apps/api/core'
import { appState, setApp } from './device'

const RELEASES = 'https://api.github.com/repos/marcusingramd/fieldcopy/releases?per_page=20'
/** Versions of the app are tagged so, as the site is in the same place. */
const TAG = /^app-v(\d+\.\d+\.\d+)$/
const DAY = 24 * 60 * 60 * 1000

interface Release {
  tag_name: string
  draft: boolean
  html_url: string
  assets: { name: string; browser_download_url: string }[]
}

export interface Device {
  version: string
  os: string
  arch: string
}

export const device = () => invoke<Device>('device')

/** Whether version a is newer than b. */
export function isNewer(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  const i = x.findIndex((n, i) => n !== (y[i] ?? 0))
  return i >= 0 && x[i] > (y[i] ?? 0)
}

/** How the file for a device ends. */
function ending({ os, arch }: Device) {
  if (os === 'android') return '.apk'
  const arm = arch === 'aarch64'
  return os === 'windows' ? (arm ? '_arm64-setup.exe' : '_x64-setup.exe') : arm ? '_arm64.deb' : '_amd64.deb'
}

/** Looks for a new version. Fails without a connection. */
export async function checkForUpdate() {
  const own = await device()
  const response = await fetch(RELEASES, { headers: { accept: 'application/vnd.github+json' } })
  if (!response.ok) throw new Error(String(response.status))
  const versions = ((await response.json()) as Release[])
    .filter((r) => !r.draft && TAG.test(r.tag_name))
    .map((r) => ({ release: r, version: TAG.exec(r.tag_name)![1] }))
    .sort((a, b) => (isNewer(a.version, b.version) ? -1 : 1))
  const [newest] = versions
  const update = newest && isNewer(newest.version, own.version) ? newest : null
  const file = update?.release.assets.find((a) => a.name.endsWith(ending(own)))
  setApp({
    checkedAt: Date.now(),
    update: update && { version: update.version, url: file?.browser_download_url ?? update.release.html_url },
  })
  return !!update
}

/** Looks once a day, when the app opens. */
export async function checkDaily() {
  const { checkedAt, update } = appState()
  // Installed since.
  if (update && !isNewer(update.version, (await device()).version)) setApp({ update: null })
  if (Date.now() - checkedAt > DAY) await checkForUpdate()
}

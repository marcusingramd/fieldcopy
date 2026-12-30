// Adds the licenses of the native parts to those of the app, which come from public/licenses.txt.
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const target = process.env.TAURI_ENV_TARGET_TRIPLE
const args = ['metadata', '--format-version', '1', '--manifest-path', 'src-tauri/Cargo.toml']
if (target) args.push('--filter-platform', target)
const { packages, resolve } = JSON.parse(
  execFileSync('cargo', args, { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] }),
)
const used = new Set(resolve.nodes.map((n) => n.id))

/** Which packages have each text, as many have the same. */
const texts = new Map()
for (const p of packages.filter((p) => p.source && used.has(p.id)).sort((a, b) => a.name.localeCompare(b.name))) {
  const folder = dirname(p.manifest_path)
  const found = readdirSync(folder).filter(
    (f) => /^(licen[sc]e|copying|copyright|notice|unlicense)/i.test(f) && /^[^.]*(\.(md|txt))?$|-/i.test(f),
  )
  const all = found.map((f) => join(folder, f)).filter((f) => existsSync(f))
  const own = all.flatMap((f) => {
    try {
      return readFileSync(f, 'utf8').replace(/\r/g, '').trim() || []
    } catch {
      return []
    }
  })
  if (!own.length) own.push(`Licensed under ${p.license ?? 'the terms at ' + p.repository}.`)
  const name = `${p.name} ${p.version}${p.repository ? ` (${p.repository})` : ''}`
  // The same text is often wrapped differently.
  for (const text of new Set(own)) {
    const key = text.replace(/\s+/g, ' ')
    const known = texts.get(key)
    if (known) known.names.push(name)
    else texts.set(key, { text, names: [name] })
  }
}
const line = '='.repeat(80)
appendFileSync(
  'dist-app/licenses.txt',
  [...texts.values()].map(({ text, names }) => `\n\n${line}\n${names.join('\n')}\n${line}\n\n${text}`).join('') + '\n',
)
console.log(`Licenses of ${used.size} native parts`)

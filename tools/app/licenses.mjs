// Adds the licenses of the native parts to those of the app, which come from public/licenses.txt. For Android, it is
// called with the file to write and one with the libraries, a line each.
import { execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const [out = 'dist-app/licenses.txt', libraries] = process.argv.slice(2)
const target = libraries ? 'aarch64-linux-android' : process.env.TAURI_ENV_TARGET_TRIPLE
const manifest = libraries ? 'android/core/Cargo.toml' : 'src-tauri/Cargo.toml'
const args = ['metadata', '--format-version', '1', '--manifest-path', manifest]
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
if (libraries) {
  copyFileSync('public/licenses.txt', out)
  const apache = readFileSync('tools/app/apache.txt', 'utf8').trim()
  const mit = readFileSync('public/licenses.txt', 'utf8').match(
    /Permission is hereby[^]*?OTHER DEALINGS IN THE\s+SOFTWARE\./,
  )[0]
  const kinds = [
    [/^(com\.google\.mlkit:genai-schema|com\.google\.android\.gms):?/, 'https://developer.android.com/studio/terms'],
    [/^com\.google\.mlkit:/, 'ML Kit Terms of Service: https://developers.google.com/ml-kit/terms'],
    [/^org\.checkerframework:/, `MIT License\n\nCopyright 2004-present by the Checker Framework developers\n\n${mit}`],
    [
      /^(androidx\.|com\.google\.(android\.datatransport|code\.findbugs|errorprone|firebase|guava|j2objc):|javax\.inject:|org\.jetbrains[.:]|org\.jspecify:)/,
      apache,
    ],
  ]
  for (const name of readFileSync(libraries, 'utf8').split('\n').filter(Boolean)) {
    const text = kinds.find(([names]) => names.test(name))?.[1]
    if (!text) throw new Error(`Add the license of ${name} here`)
    const known = texts.get(text)
    if (known) known.names.push(name)
    else texts.set(text, { text, names: [name] })
  }
}
const line = '='.repeat(80)
appendFileSync(
  out,
  [...texts.values()].map(({ text, names }) => `\n\n${line}\n${names.join('\n')}\n${line}\n\n${text}`).join('') + '\n',
)
console.log(`Licenses of ${used.size} native parts`)

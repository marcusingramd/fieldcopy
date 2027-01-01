// Adds the licenses of the native parts to those of the app, which come from public/licenses.txt. For Android, it is
// called with the file to write and one with the libraries, a line each. For Windows, the second is the project.assets.json
// that NuGet made.
import { execFileSync } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const [out = 'dist-app/licenses.txt', libraries] = process.argv.slice(2)
const windows = libraries?.endsWith('.json')
const target = windows
  ? 'x86_64-pc-windows-msvc'
  : libraries
    ? 'aarch64-linux-android'
    : process.env.TAURI_ENV_TARGET_TRIPLE
const manifest = windows ? 'windows/core/Cargo.toml' : libraries ? 'android/core/Cargo.toml' : 'src-tauri/Cargo.toml'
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
    add(name, text)
  }
}
/** Adds a text for a package. */
function add(name, text) {
  const key = text.replace(/\s+/g, ' ')
  const known = texts.get(key)
  if (known) known.names.push(name)
  else texts.set(key, { text, names: [name] })
}
if (libraries) copyFileSync('public/licenses.txt', out)
if (windows) {
  const { libraries: packages, packageFolders, project } = JSON.parse(readFileSync(libraries, 'utf8'))
  const folders = Object.keys(packageFolders)
  const loaded = Object.values(project.frameworks).flatMap((x) => x.downloadDependencies ?? [])
  const all = [
    ...Object.values(packages)
      .filter((x) => x.type === 'package')
      .map((x) => x.path)
      .filter(Boolean),
    // .NET itself.
    ...loaded
      .filter((x) =>
        /^microsoft\.(netcore|windowsdesktop)\.app\.runtime\.|^microsoft\.windows\.sdk\.net\.ref$/i.test(x.name),
      )
      .map((x) => `${x.name.toLowerCase()}/${x.version.match(/[\d.]+\d/)[0]}`),
  ].filter((x) => !/buildtools/i.test(x))
  for (const path of [...new Set(all)].sort()) {
    const folder = folders.map((x) => join(x, path)).find((x) => existsSync(x))
    if (!folder) continue
    const files = readdirSync(folder)
    const spec = readFileSync(
      join(
        folder,
        files.find((x) => x.endsWith('.nuspec')),
      ),
      'utf8',
    )
    const find = (name) => spec.match(new RegExp(`<${name}[^>]*>([^<]+)</`))?.[1].trim()
    const name = `${find('id')} ${find('version')}`
    const own = files.filter((x) => /^(licen[sc]e|notice|third-?party)/i.test(x) && /^[^.]*(\.(md|txt))?$/i.test(x))
    for (const x of own)
      add(
        name,
        readFileSync(join(folder, x), 'utf8')
          .replace(/^\uFEFF|\r/g, '')
          .trim(),
      )
    if (own.length) continue
    const kind = spec.match(/<license type="expression">([^<]+)</)?.[1]
    if (kind === 'MIT') add(name, `MIT License\n\n${find('copyright') ?? find('authors')}\n\n${mitText()}`)
    else if (kind === 'Apache-2.0') add(name, readFileSync('tools/app/apache.txt', 'utf8').trim())
    else add(name, `Licensed under the terms at ${find('licenseUrl') ?? find('projectUrl')}`)
  }
}
function mitText() {
  return readFileSync('public/licenses.txt', 'utf8').match(
    /Permission is hereby[^]*?OTHER DEALINGS IN THE\s+SOFTWARE\./,
  )[0]
}
if (libraries && !windows) {
  const apache = readFileSync('tools/app/apache.txt', 'utf8').trim()
  const mit = mitText()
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
    add(name, text)
  }
}
const line = '='.repeat(80)
appendFileSync(
  out,
  [...texts.values()].map(({ text, names }) => `\n\n${line}\n${names.join('\n')}\n${line}\n\n${text}`).join('') + '\n',
)
console.log(`Licenses of ${used.size} native parts`)

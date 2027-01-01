/** A ZIP file without compression, which is enough to keep several files in one. */

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
/** Names are in UTF-8. */
const FLAGS = 0x0800
/** The first day that the format has, as the files have times of their own in their names. */
const DAY = 0x21

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1
  return n
})

async function checksum(blob: Blob) {
  let sum = ~0
  const reader = blob.stream().getReader()
  for (let next = await reader.read(); !next.done; next = await reader.read())
    for (const byte of next.value) sum = (sum >>> 8) ^ TABLE[(sum ^ byte) & 255]
  return ~sum >>> 0
}

/** Numbers of two or four bytes. */
function record(...fields: [size: 2 | 4, value: number][]) {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)))
  let at = 0
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += size
  }
  return view
}

export async function writeZip(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const parts: BlobPart[] = []
  const list: BlobPart[] = []
  let at = 0
  let listed = 0
  for (const { name, blob } of files) {
    const title = new TextEncoder().encode(name)
    const sum = await checksum(blob)
    const about: [2 | 4, number][] = [
      [2, 20],
      [2, FLAGS],
      [2, 0],
      [2, 0],
      [2, DAY],
      [4, sum],
      [4, blob.size],
      [4, blob.size],
      [2, title.length],
      [2, 0],
    ]
    parts.push(record([4, LOCAL], ...about), title, blob)
    list.push(record([4, CENTRAL], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), title)
    at += 30 + title.length + blob.size
    listed += 46 + title.length
  }
  if (at + listed > 0xffffffff) throw new Error('Too large')
  const count = files.length
  const end = record([4, END], [2, 0], [2, 0], [2, count], [2, count], [4, listed], [4, at], [2, 0])
  return new Blob([...parts, ...list, end], { type: 'application/zip' })
}

/** The files in it by name. Throws if it is not a ZIP file. */
export async function readZip(file: Blob): Promise<Map<string, Blob>> {
  const view = async (from: number, size: number) => new DataView(await file.slice(from, from + size).arrayBuffer())
  // A comment of up to 64 KB can follow.
  const start = Math.max(0, file.size - 22 - 0xffff)
  const last = await view(start, file.size - start)
  let end = last.byteLength - 22
  while (end >= 0 && last.getUint32(end, true) !== END) end--
  if (end < 0) throw new Error('Not a ZIP file')
  const list = await view(last.getUint32(end + 16, true), last.getUint32(end + 12, true))
  const files = new Map<string, Blob>()
  for (let at = 0; at + 46 <= list.byteLength && list.getUint32(at, true) === CENTRAL;) {
    const method = list.getUint16(at + 10, true)
    const size = list.getUint32(at + 20, true)
    const title = list.getUint16(at + 28, true)
    const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, title))
    const from = list.getUint32(at + 42, true)
    at += 46 + title + list.getUint16(at + 30, true) + list.getUint16(at + 32, true)
    const head = await view(from, 30)
    const content = from + 30 + head.getUint16(26, true) + head.getUint16(28, true)
    const blob = file.slice(content, content + size)
    if (method === 0) files.set(name, blob)
    else if (method === 8)
      files.set(name, await new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob())
  }
  return files
}

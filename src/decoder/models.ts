import type { DecoderMode } from '../lib/store'
import fullUrl from './deepcw-full.onnx?url'
import narrowUrl from './deepcw-narrow.onnx?url'
import readerUrl from './reader.onnx?url'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

export interface ModelFile {
  url: string
  /** Unpacked size, which is what progress is measured in. */
  bytes: number
  /** Size sent over the network. */
  megabytes: number
}

const file = (url: string, bytes: number, megabytes: number): ModelFile => ({
  url: new URL(url, import.meta.url).href,
  bytes,
  megabytes,
})

const RUNTIME = file(wasmUrl, 12_361_745, 3.2)

export const MODELS: Record<
  DecoderMode,
  { name: string; model: string; text: string; parameters: string; files: ModelFile[] }
> = {
  fast: {
    name: 'Fast',
    model: 'DeepCW small',
    text: 'Shows each letter as soon as it ends. Works on most devices.',
    parameters: '200 thousand',
    files: [file(narrowUrl, 1_185_741, 0.8), RUNTIME],
  },
  conversation: {
    name: 'Conversation',
    model: 'DeepCW small and Fieldcopy reader',
    text: 'Works out which station is sending and shows the contact as a chat, with times in UTC, callsigns, names and reports.',
    parameters: '1 million',
    files: [file(narrowUrl, 1_185_741, 0.8), file(readerUrl, 3_744_876, 3.1), RUNTIME],
  },
  accurate: {
    name: 'Accurate',
    model: 'DeepCW full',
    text: 'Makes fewer mistakes with echo, noise and uneven sending. Letters take about 7 seconds to become final. Best on a fast device.',
    parameters: '3.6 million',
    files: [file(fullUrl, 15_054_698, 13.2), RUNTIME],
  },
}

/** Megabytes a mode still has to download. Files used before are kept for offline use. */
export async function toDownload(mode: DecoderMode): Promise<number> {
  const sizes = await Promise.all(
    MODELS[mode].files.map(async ({ url, megabytes }) =>
      'caches' in window && (await caches.match(url).catch(() => null)) ? 0 : megabytes,
    ),
  )
  return Math.round(sizes.reduce((a, b) => a + b, 0))
}

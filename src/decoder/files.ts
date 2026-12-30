import type { DecoderMode } from '../lib/store'
import fullUrl from './deepcw-full.onnx?url'
import lettersUrl from './letters.onnx?url'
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

/** ONNX Runtime, which every mode needs. */
const RUNTIME = file(wasmUrl, 12_361_745, 3.2)
const SMALL = file(lettersUrl, 840_258, 0.8)

/** What the site downloads for each mode. The runtime is last. */
export const FILES: Record<DecoderMode, ModelFile[]> = {
  fast: [SMALL, RUNTIME],
  conversation: [SMALL, file(readerUrl, 3_744_876, 3.1), RUNTIME],
  accurate: [file(fullUrl, 15_054_698, 13.2), RUNTIME],
}

import type { DecoderMode, DecoderSettings } from '../lib/store'
import type { FromWorker, ToWorker } from '../decoder/worker'

/** What the site and the app do in their own ways. `#platform` is the one that is being built. */
export interface Platform {
  /** Whether this is the installed app rather than the site. */
  app: boolean
  /** Whether sound from elsewhere on this device can be decoded, and what to call that. */
  shared: false | { name: string; start: string; text: string; silent: string }
  /** Where things are kept, this browser or this app. */
  place: string
  /** Whether a link can save a file. Otherwise saveFile has to. */
  links: boolean
  /** How a microphone is allowed, when it was blocked. */
  allow: string
  createDecoder: () => DecoderLink
  /** Megabytes that a mode still has to download. */
  toDownload: (mode: DecoderMode) => Promise<number>
  /** Modes that this device can't keep up with, as far as known. */
  slowModes?: () => DecoderMode[]
  /** Keeps the text of what is decoded from now on, if that is wanted. */
  keepHistory?: () => { add: (text: string) => void; save: () => void } | null
  /** Opens the sound to decode. Called during the click that starts it. */
  openSound: (settings: DecoderSettings, on: SoundEvents) => Promise<Sound>
  listInputs: () => Promise<Input[]>
  /** Saves a file, or shares it where files cannot be saved. False if it was cancelled. */
  saveFile: (content: string | Blob, name: string, type: string) => Promise<boolean>
}

/** A decoder that runs apart from the page. */
export interface DecoderLink {
  postMessage: (message: ToWorker) => void
  onmessage: ((event: { data: FromWorker }) => void) | null
  onerror: ((event: never) => void) | null
  terminate: () => void
}

export interface Input {
  id: string
  name: string
}

export interface SoundEvents {
  /** At the decoder's sample rate. */
  samples: (samples: Float32Array) => void
  /** Listening ended by itself. */
  ended: (problem?: SoundProblem) => void
}

export interface Sound {
  /** Samples a second at which it comes in. */
  rate: number
  view: SoundView
  /** Whether the decoder has to be given the sound. The app's hears it by itself. */
  feed: boolean
  /** Whether a recording is being made, so that none of the sound may be left out. */
  record?: (recording: boolean) => void
  close: () => void
}

/** The part of an AnalyserNode that is used. */
export interface SoundView {
  readonly fftSize: number
  readonly frequencyBinCount: number
  readonly context: { readonly sampleRate: number }
  getFloatFrequencyData: (levels: Float32Array<ArrayBuffer>) => void
  /** The loudness of each pitch at every moment since the last time, where that is known. */
  columns?: () => Float32Array[]
  getFloatTimeDomainData: (sound: Float32Array<ArrayBuffer>) => void
}

export type SoundProblem = 'denied' | 'missing' | 'unsupported' | 'noSound' | 'cancelled'

/** Why the sound could not be opened. */
export class SoundError extends Error {
  constructor(readonly problem: SoundProblem) {
    super(problem)
  }
}

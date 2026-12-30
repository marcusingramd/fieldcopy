import { invoke } from '@tauri-apps/api/core'
import { useSyncExternalStore } from 'react'
import type { DecoderMode } from '../lib/store'

/** Settings of the app that the site doesn't have. */
interface AppState {
  /** Whether decoded text is kept, or null until it has been asked. */
  history: boolean | null
  /** Modes that this device can't keep up with, or null until they have been tried. */
  slow: DecoderMode[] | null
  /** Whether it opens in full screen, on computers. */
  fullScreen: boolean
  /** When a new version was last looked for. */
  checkedAt: number
  /** The newest version found, unless it was put off. */
  update: Update | null
  /** The version not to mention again. */
  passed: string
}

export interface Update {
  version: string
  /** The file for this device, or else the page of the version. */
  url: string
}

const KEY = 'fieldcopy-app'

function load(): AppState {
  const initial: AppState = { history: null, slow: null, fullScreen: false, checkedAt: 0, update: null, passed: '' }
  try {
    return { ...initial, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return initial
  }
}

let state = load()
const listeners = new Set<() => void>()

export const appState = () => state

export function setApp(patch: Partial<AppState>) {
  state = { ...state, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // Storage full: keep going in memory.
  }
  listeners.forEach((l) => l())
}

export const useApp = () =>
  useSyncExternalStore((l) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }, appState)

/** Fills the screen or not, or the other way around from now. */
export const fillScreen = (on?: boolean) => void invoke('full_screen', { on })

/** Finds out once which modes are too slow here. */
export async function tryModes() {
  if (state.slow) return
  setApp({ slow: await invoke<DecoderMode[]>('slow_modes') })
}

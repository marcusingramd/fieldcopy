import { useSyncExternalStore } from 'react'
import { getData } from './store'

/** State about this browser only. Never part of a backup. */
interface Device {
  installDismissed: boolean
  /** Total answers at the last backup. */
  backedUpAt: number
  remindAfter: number
  /** The part of Practice opened last. */
  practice: 'learn' | 'practice' | null
  /** Whether a decoder mode has been chosen, so it is not asked again. */
  decoderChosen: boolean
}

interface InstallEvent extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const KEY = 'morse-trainer-device'
const WEEK = 7 * 24 * 60 * 60 * 1000
const REMIND_ANSWERS = 100

function load(): Device {
  const initial = { installDismissed: false, backedUpAt: 0, remindAfter: 0, practice: null, decoderChosen: false }
  try {
    return { ...initial, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return initial
  }
}

let device = load()
let installEvent: InstallEvent | null = null
let snapshot: { device: Device; installEvent: InstallEvent | null } = { device, installEvent }
const listeners = new Set<() => void>()

function notify() {
  snapshot = { device, installEvent }
  listeners.forEach((l) => l())
}

function update(patch: Partial<Device>) {
  // Another tab may have changed it.
  device = { ...load(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(device))
  } catch {
    // Storage blocked: keep going in memory.
  }
  notify()
}

window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return
  device = load()
  notify()
})
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installEvent = e as InstallEvent
  notify()
})
window.addEventListener('appinstalled', () => {
  installEvent = null
  dismissInstall()
})

const isIOS =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
const isStandalone =
  window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const isFramed = window.self !== window.top
/** Whether there is an app to download for this device. Chromebooks can only install from the browser. */
const hasDownload = /Windows|Android|Linux/.test(navigator.userAgent) && !isStandalone && !isFramed

function answers() {
  const { chars, codes } = getData().progress
  return [...Object.values(chars), ...Object.values(codes)].reduce((sum, c) => sum + c.seen, 0)
}

export function useDevice() {
  const { device, installEvent } = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => snapshot,
  )
  const install = installEvent ? 'prompt' : isIOS && !isStandalone && !isFramed ? 'ios' : null
  return {
    practice: device.practice,
    decoderChosen: device.decoderChosen,
    install: install as 'prompt' | 'ios' | null,
    hasDownload,
    showInstall: (install !== null || hasDownload) && !device.installDismissed,
    showBackup: answers() - device.backedUpAt >= REMIND_ANSWERS && Date.now() >= device.remindAfter,
  }
}

export async function promptInstall() {
  const event = installEvent
  if (!event) return
  // The browser allows each event to be used once.
  installEvent = null
  notify()
  await event.prompt()
}

export const openedPractice = (practice: 'learn' | 'practice') => update({ practice })
export const choseDecoder = () => update({ decoderChosen: true })
export const dismissInstall = () => update({ installDismissed: true })
export const snoozeBackup = () => update({ remindAfter: Date.now() + WEEK })
export const markBackedUp = () => update({ backedUpAt: answers(), remindAfter: Date.now() + WEEK })

/** Saves a file. iOS home screen apps cannot download, so iOS uses the share sheet. False if it was cancelled there. */
export async function saveFile(content: string | Blob, name: string, type: string): Promise<boolean> {
  const file = new File([content], name, { type })
  if (isIOS && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
    } catch {
      return false
    }
  } else {
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url
    a.download = file.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return true
}

/** The date here, for the name of a file. */
export const today = () => {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

/** Asks the browser not to evict saved data. Skipped in Firefox, which shows a permission prompt. */
export function keepStorage() {
  if (!navigator.userAgent.includes('Firefox')) void navigator.storage?.persist?.().catch(() => {})
}

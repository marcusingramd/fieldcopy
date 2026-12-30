import { setCapturing } from '../lib/audio'
import { FILES } from '../decoder/files'
import { RATE } from '../decoder/signal'
import type { DecoderSettings } from '../lib/store'
import { SoundError, type DecoderLink, type Platform } from './types'

const { userAgent, mediaDevices } = navigator
const isIOS = /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
/** Phones cannot share sound between apps or tabs. */
const canShare = !!mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/.test(userAgent)

// Browsers clean up speech by default, which removes steady tones.
const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }

function capture(shared: boolean, input: string): Promise<MediaStream> {
  if (!shared)
    return mediaDevices.getUserMedia({ audio: { ...RAW, channelCount: 1, ...(input && { deviceId: input }) } })
  // Sharing sound without a picture is not possible, so the picture is kept tiny and never used.
  const options = {
    video: { width: 16, height: 16, frameRate: 1 },
    audio: { ...RAW, suppressLocalAudioPlayback: false },
    systemAudio: 'include',
    selfBrowserSurface: 'exclude',
  }
  return mediaDevices.getDisplayMedia(options)
}

/** Converts blocks to the decoder's sample rate. The signal is already low-pass filtered. */
function resampler(from: number) {
  const ratio = from / RATE
  let position = 0
  let last = 0
  return (block: Float32Array): Float32Array => {
    const out: number[] = []
    // Position -1 is the last sample of the block before.
    while (position < block.length - 1) {
      const i = Math.floor(position)
      const a = i < 0 ? last : block[i]
      out.push(a + (block[i + 1] - a) * (position - i))
      position += ratio
    }
    position -= block.length
    last = block[block.length - 1]
    return Float32Array.from(out)
  }
}

const openSound: Platform['openSound'] = async ({ source, input }: DecoderSettings, on) => {
  if (!mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw new SoundError('unsupported')
  const shared = source === 'shared' && canShare
  setCapturing(!shared)
  // Made during the click, or iOS leaves it suspended.
  const context = new AudioContext()
  let stream: MediaStream | undefined
  let awake: WakeLockSentinel | undefined
  let open = true
  const keepAwake = async () => {
    awake = await navigator.wakeLock?.request('screen').catch(() => undefined)
    if (!open) void awake?.release()
  }
  // Phones pause the sound for calls, and let the screen sleep again once the app has been in the background.
  const onVisible = () => {
    if (document.hidden) return
    void context.resume().catch(() => {})
    if (awake?.released !== false) void keepAwake()
  }
  const close = () => {
    if (!open) return
    open = false
    document.removeEventListener('visibilitychange', onVisible)
    stream?.getTracks().forEach((t) => t.stop())
    void context.close()
    void awake?.release()
    setCapturing(false)
  }
  try {
    void context.resume()
    stream = await capture(shared, input)
    const [track] = stream.getAudioTracks()
    if (!track) throw new SoundError('noSound')
    track.onended = () => open && on.ended()
    await context.audioWorklet.addModule('./capture.js')
    const microphone = context.createMediaStreamSource(stream)
    const view = context.createAnalyser()
    view.fftSize = 2048
    view.smoothingTimeConstant = 0
    microphone.connect(view)
    const low = context.createBiquadFilter()
    const lower = context.createBiquadFilter()
    low.frequency.value = lower.frequency.value = 3200
    const tap = new AudioWorkletNode(context, 'capture', { numberOfOutputs: 0 })
    microphone.connect(low).connect(lower).connect(tap)
    const resample = resampler(context.sampleRate)
    tap.port.onmessage = ({ data }: MessageEvent<Float32Array>) => open && on.samples(resample(data))
    document.addEventListener('visibilitychange', onVisible)
    void keepAwake()
    return { rate: context.sampleRate, view, feed: true, close }
  } catch (e) {
    close()
    if (e instanceof SoundError) throw e
    const name = e instanceof DOMException ? e.name : ''
    // Closing the browser's sharing window is a change of mind, not a problem.
    if (shared && name === 'NotAllowedError') throw new SoundError('cancelled')
    throw new SoundError(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'unsupported')
  }
}

export const platform: Platform = {
  app: false,
  shared: canShare && {
    name: 'Browser tab',
    start: 'Choose a tab',
    text: 'Decode sound from another tab, such as an online radio. Choose the tab when asked and make sure its audio is shared.',
    silent: 'Check that the tab is playing and not muted.',
  },
  place: 'this browser',
  links: true,
  allow: "Allow it for this site in your browser's settings.",
  createDecoder: () => new Worker(new URL('../decoder/worker.ts', import.meta.url), { type: 'module' }) as DecoderLink,
  async toDownload(mode) {
    const sizes = await Promise.all(
      FILES[mode].map(async ({ url, megabytes }) =>
        // Files used before are kept for offline use.
        'caches' in window && (await caches.match(url).catch(() => null)) ? 0 : megabytes,
      ),
    )
    return Math.round(sizes.reduce((a, b) => a + b, 0))
  },
  openSound,
  // Names are only available once the microphone has been allowed.
  async listInputs() {
    const devices = (await mediaDevices?.enumerateDevices()) ?? []
    return devices
      .filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.label)
      .map((d) => ({ id: d.deviceId, name: d.label }))
  },
  async saveFile(content, name, type) {
    const file = new File([content], name, { type })
    // iOS home screen apps cannot download, so iOS uses the share sheet.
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
  },
}

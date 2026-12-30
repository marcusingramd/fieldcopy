import { useCallback, useEffect, useRef, useState } from 'react'
import { setCapturing } from '../lib/audio'
import type { DecoderMode, DecoderSettings } from '../lib/store'
import { keepStorage } from '../lib/device'
import { updateReady } from '../lib/update'
import { NO_COPY, join } from './copy'
import { NOTHING, getKept, keep, loadKept } from './kept'
import {
  MAX_SECONDS,
  Recorder,
  dropRecording,
  keepRecording,
  loadRecordings,
  recoverRecordings,
  type Recording,
} from './recording'
import { RATE } from './signal'
import type { DecoderStats, Engine, FromWorker, ToWorker } from './worker'

/** `none` until a model has been loaded. */
export type Status = 'none' | 'loading' | 'idle' | 'listening'
export type Problem = 'denied' | 'missing' | 'unsupported' | 'load' | 'failed' | 'noSound'

/** Phones cannot share sound between apps or tabs. */
export const canShare = !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/.test(navigator.userAgent)

// Browsers clean up speech by default, which removes steady tones.
const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }

function capture({ source, input }: DecoderSettings): Promise<MediaStream> {
  if (source === 'microphone' || !canShare) {
    return navigator.mediaDevices.getUserMedia({
      audio: { ...RAW, channelCount: 1, ...(input && { deviceId: input }) },
    })
  }
  // Sharing sound without a picture is not possible, so the picture is kept tiny and never used.
  const options = {
    video: { width: 16, height: 16, frameRate: 1 },
    audio: { ...RAW, suppressLocalAudioPlayback: false },
    systemAudio: 'include',
    selfBrowserSurface: 'exclude',
  }
  return navigator.mediaDevices.getDisplayMedia(options)
}

/** More than a day of steady sending. */
const MAX_TEXT = 200_000
const SPACE = { text: ' ', sure: '9' }
/** Long enough for the last words after stopping. */
const CLOSE_AFTER = 3000

interface Session {
  stream?: MediaStream
  context?: AudioContext
  /** Keeps the screen on. */
  awake?: WakeLockSentinel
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

export function useDecoder(settings: DecoderSettings) {
  const [status, setStatus] = useState<Status>('none')
  /** Share of the download that is done, 0–1. */
  const [progress, setProgress] = useState(0)
  const [slow, setSlow] = useState(false)
  const [engine, setEngine] = useState<Engine | null>(null)
  /** Kept after stopping, until the next start. */
  const [stats, setStats] = useState<DecoderStats | null>(null)
  const [inputRate, setInputRate] = useState<number | null>(null)
  const worker = useRef<Worker | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [copy, setCopy] = useState(() => getKept().copy)
  const [pending, setPending] = useState(NO_COPY)
  const [conversation, setConversation] = useState(() => getKept().conversation)
  const [hz, setHz] = useState<number | null>(null)
  const [wpm, setWpm] = useState<number | null>(null)
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)
  const session = useRef<Session | null>(null)
  const [recordings, setRecordings] = useState<Recording[]>([])
  /** Seconds recorded, or null when not recording. */
  const [recorded, setRecorded] = useState<number | null>(null)
  const recorder = useRef<Recorder | null>(null)
  const talk = useRef(conversation)
  useEffect(
    () =>
      void loadKept().then((kept) => {
        setCopy((c) => (c.text ? c : kept.copy))
        if (!talk.current.messages.length) setConversation((talk.current = kept.conversation))
      }),
    [],
  )
  // The first time, what was kept has not been loaded yet.
  useEffect(() => {
    if (copy.text !== getKept().copy.text) void loadKept().then(() => copy.text && keep({ copy }))
  }, [copy])

  /** Whether a recording could not be stored, so it is lost when the page closes. */
  const [unsaved, setUnsaved] = useState(false)
  useEffect(() => {
    recoverRecordings()
      .catch(() => {})
      .then(loadRecordings)
      .then(
        (stored) =>
          setRecordings((all) => [...all, ...stored.reverse().filter((r) => !all.some((x) => x.id === r.id))]),
        () => {},
      )
  }, [])

  /** Ends the recording, if there is one, and keeps it until it is deleted. */
  const stopRecording = useCallback(() => {
    const r = recorder.current
    recorder.current = null
    setRecorded(null)
    if (!r?.seconds) return void r?.clear()
    const recording = r.finish(talk.current)
    setRecordings((all) => [recording, ...all])
    keepStorage()
    keepRecording(recording).then(
      () => r.clear(),
      () => setUnsaved(true),
    )
  }, [])
  const record = () => {
    recorder.current = new Recorder(latest.current)
    setRecorded(0)
  }
  const deleteRecording = (id: number) => {
    setRecordings((all) => all.filter((r) => r.id !== id))
    dropRecording(id).catch(() => {})
  }

  const stop = useCallback(() => {
    const s = session.current
    if (!s) return
    session.current = null
    stopRecording()
    worker.current?.postMessage({ type: 'end' } satisfies ToWorker)
    s.stream?.getTracks().forEach((t) => t.stop())
    void s.context?.close()
    void s.awake?.release()
    setCapturing(false)
    setStatus('idle')
    setAnalyser(null)
    setHz(null)
    setWpm(null)
    // Keep what was still being worked out.
    setPending((rest) => {
      // What comes after the next start is not part of the same word.
      setCopy((c) => {
        const all = join(c, rest)
        return all.text.trim() ? join(all, SPACE) : NO_COPY
      })
      return NO_COPY
    })
  }, [stopRecording])

  /** Goes back to choosing a model. */
  const unload = useCallback(() => {
    stop()
    const w = worker.current
    worker.current = null
    if (w) setTimeout(() => w.terminate(), CLOSE_AFTER)
    setStats(null)
    setStatus('none')
  }, [stop])

  useEffect(() => unload, [unload])

  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([])
  // Names are only available once the microphone has been allowed.
  const listInputs = useCallback(async () => {
    const devices = (await navigator.mediaDevices?.enumerateDevices()) ?? []
    setInputs(devices.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.label))
  }, [])
  useEffect(() => void listInputs(), [listInputs])

  const latest = useRef(settings)
  useEffect(() => {
    latest.current = settings
    worker.current?.postMessage({ type: 'settings', settings } satisfies ToWorker)
  }, [settings])

  const load = useCallback(
    (mode: DecoderMode) => {
      if (worker.current) return
      // The files of this version are gone once there is a new one.
      if (updateReady()) return location.reload()
      const w = (worker.current = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
      const send = (message: ToWorker) => w.postMessage(message)
      let ready = false
      const fail = () => {
        if (worker.current !== w) return
        unload()
        setProblem(ready ? 'failed' : 'load')
      }
      setProblem(null)
      setProgress(0)
      setSlow(false)
      setStatus('loading')
      w.onerror = fail
      w.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        // The last words can arrive after this decoder was closed.
        if (data.type === 'conversation' && !worker.current) talk.current = data.conversation
        if (data.type === 'memory') return keep({ memory: data.memory, conversation: talk.current })
        if (worker.current !== w) return
        if (data.type === 'progress') setProgress(data.progress)
        else if (data.type === 'failed') fail()
        else if (data.type === 'ready') {
          ready = true
          const { memory } = getKept()
          if (memory && mode === 'conversation') send({ type: 'restore', memory })
          setSlow(data.slow)
          setEngine(data.engine)
          setStatus('idle')
        } else if (data.type === 'conversation')
          // The last words arrive after stopping.
          setConversation((talk.current = data.conversation))
        else if (!session.current) return
        else if (data.type === 'stats') setStats(data.stats)
        else {
          recorder.current?.note(data.copy.text, data.pending.text, data.hz, data.wpm, data.ago)
          if (data.copy.text) setCopy((c) => join(c, data.copy, MAX_TEXT))
          setPending(data.pending)
          setHz(data.hz)
          setWpm(data.wpm)
        }
      }
      send({ type: 'settings', settings: latest.current })
      send({ type: 'load', mode })
    },
    [unload],
  )

  const start = useCallback(async () => {
    if (session.current || !worker.current) return
    setProblem(null)
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) return setProblem('unsupported')
    const s: Session = {}
    session.current = s
    const active = () => session.current === s
    const fail = (p: Problem) => {
      if (!active()) return
      stop()
      setProblem(p)
    }
    const shared = latest.current.source === 'shared' && canShare
    try {
      setCapturing(!shared)
      // Made during the click, or iOS leaves it suspended.
      const context = (s.context = new AudioContext())
      void context.resume()
      const stream = await capture(latest.current)
      if (!active()) return stream.getTracks().forEach((t) => t.stop())
      s.stream = stream
      const [track] = stream.getAudioTracks()
      if (!track) return fail('noSound')
      track.onended = () => active() && stop()
      void listInputs()
      await context.audioWorklet.addModule('./capture.js')
      if (!active()) return
      const source = context.createMediaStreamSource(stream)
      const view = context.createAnalyser()
      view.fftSize = 2048
      view.smoothingTimeConstant = 0
      source.connect(view)
      const low = context.createBiquadFilter()
      const lower = context.createBiquadFilter()
      low.frequency.value = lower.frequency.value = 3200
      const tap = new AudioWorkletNode(context, 'capture', { numberOfOutputs: 0 })
      source.connect(low).connect(lower).connect(tap)
      setInputRate(context.sampleRate)
      setStats(null)
      const resample = resampler(context.sampleRate)
      tap.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (!active()) return
        const samples = resample(data)
        const r = recorder.current
        if (r) {
          r.add(samples)
          setRecorded(Math.floor(r.seconds))
          if (r.seconds >= MAX_SECONDS) stopRecording()
        }
        worker.current?.postMessage({ type: 'audio', samples } satisfies ToWorker)
      }
      setAnalyser(view)
      setStatus('listening')
      s.awake = await navigator.wakeLock?.request('screen').catch(() => undefined)
      if (!active()) void s.awake?.release()
    } catch (e) {
      const name = e instanceof DOMException ? e.name : ''
      // Closing the browser's sharing window is a change of mind, not a problem.
      if (shared && name === 'NotAllowedError') return active() && stop()
      fail(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'unsupported')
    }
  }, [stop, listInputs, stopRecording])

  // Phones pause the sound for calls, and let the screen sleep again once the app has been in the background.
  useEffect(() => {
    const onVisible = async () => {
      const s = session.current
      if (document.hidden || !s?.context) return
      void s.context.resume().catch(() => {})
      if (s.awake?.released === false) return
      s.awake = await navigator.wakeLock?.request('screen').catch(() => undefined)
      if (session.current !== s) void s.awake?.release()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const clear = () => {
    keep({ copy: NO_COPY, conversation: NOTHING, memory: null })
    setCopy(NO_COPY)
    setPending(NO_COPY)
    setConversation((talk.current = NOTHING))
    setStats(null)
    worker.current?.postMessage({ type: 'reset' } satisfies ToWorker)
  }

  return {
    load,
    unload,
    progress,
    slow,
    engine,
    stats,
    inputRate,
    inputs,
    status,
    problem,
    copy,
    pending,
    conversation,
    hz,
    wpm,
    analyser,
    start,
    stop,
    clear,
    record,
    stopRecording,
    recorded,
    recordings,
    deleteRecording,
    unsaved,
  }
}

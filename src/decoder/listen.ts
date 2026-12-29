import { useCallback, useEffect, useRef, useState } from 'react'
import { setCapturing } from '../lib/audio'
import type { DecoderMode, DecoderSettings } from '../lib/store'
import type { Conversation } from './conversation'
import { keepStorage } from '../lib/device'
import { MAX_SECONDS, Recorder, dropRecording, keepRecording, loadRecordings, type Recording } from './recording'
import { RATE } from './signal'
import type { DecoderStats, Engine, FromWorker, ToWorker } from './worker'

/** `none` until a model has been loaded. */
export type Status = 'none' | 'loading' | 'idle' | 'listening'
export type Problem = 'denied' | 'missing' | 'unsupported' | 'load' | 'noSound'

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

const NOTHING: Conversation = { stations: [], messages: [] }
const MAX_TEXT = 5000

interface Session {
  stream?: MediaStream
  context?: AudioContext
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
  const [text, setText] = useState('')
  const [pending, setPending] = useState('')
  const [conversation, setConversation] = useState(NOTHING)
  const [hz, setHz] = useState<number | null>(null)
  const [wpm, setWpm] = useState<number | null>(null)
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)
  const session = useRef<Session | null>(null)
  const [recordings, setRecordings] = useState<Recording[]>([])
  /** Seconds recorded, or null when not recording. */
  const [recorded, setRecorded] = useState<number | null>(null)
  const recorder = useRef<Recorder | null>(null)
  const talk = useRef(NOTHING)

  /** Whether a recording could not be stored, so it is lost when the page closes. */
  const [unsaved, setUnsaved] = useState(false)
  useEffect(() => {
    loadRecordings().then(
      (stored) => setRecordings((all) => [...all, ...stored.reverse().filter((r) => !all.some((x) => x.id === r.id))]),
      () => {},
    )
  }, [])

  /** Ends the recording, if there is one, and keeps it until it is deleted. */
  const stopRecording = useCallback(() => {
    const r = recorder.current
    recorder.current = null
    setRecorded(null)
    if (!r?.seconds) return
    const recording = r.finish(talk.current)
    setRecordings((all) => [recording, ...all])
    keepStorage()
    keepRecording(recording).catch(() => setUnsaved(true))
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
    setCapturing(false)
    setStatus('idle')
    setAnalyser(null)
    setHz(null)
    setWpm(null)
    // Keep what was still being worked out.
    setPending((rest) => {
      if (rest) setText((t) => t + rest)
      return ''
    })
  }, [stopRecording])

  /** Goes back to choosing a model. */
  const unload = useCallback(() => {
    stop()
    worker.current?.terminate()
    worker.current = null
    setStats(null)
    setConversation((talk.current = NOTHING))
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
      const w = (worker.current = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
      const send = (message: ToWorker) => w.postMessage(message)
      const fail = () => {
        if (worker.current !== w) return
        unload()
        setProblem('load')
      }
      setProblem(null)
      setProgress(0)
      setSlow(false)
      setStatus('loading')
      w.onerror = fail
      w.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (worker.current !== w) return
        if (data.type === 'progress') setProgress(data.progress)
        else if (data.type === 'failed') fail()
        else if (data.type === 'ready') {
          setSlow(data.slow)
          setEngine(data.engine)
          setStatus('idle')
        } else if (data.type === 'conversation')
          // The last words arrive after stopping.
          setConversation((talk.current = data.conversation))
        else if (!session.current) return
        else if (data.type === 'stats') setStats(data.stats)
        else {
          recorder.current?.note(data.text, data.pending, data.hz, data.wpm)
          if (data.text) setText((t) => (t + data.text).replace(/ {2,}/g, ' ').slice(-MAX_TEXT))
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
    } catch (e) {
      const name = e instanceof DOMException ? e.name : ''
      // Closing the browser's sharing window is a change of mind, not a problem.
      if (shared && name === 'NotAllowedError') return active() && stop()
      fail(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'unsupported')
    }
  }, [stop, listInputs, stopRecording])

  const clear = () => {
    setText('')
    setPending('')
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
    text,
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

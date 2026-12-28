import { useCallback, useEffect, useRef, useState } from 'react'
import { setCapturing } from '../lib/audio'
import type { DecoderSettings } from '../lib/store'
import { RATE } from './signal'
import type { FromWorker, ToWorker } from './worker'

export type Status = 'idle' | 'loading' | 'listening'
export type Problem = 'denied' | 'missing' | 'unsupported' | 'load'

const MAX_TEXT = 5000

interface Session {
  worker: Worker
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
  const [status, setStatus] = useState<Status>('idle')
  const [problem, setProblem] = useState<Problem | null>(null)
  const [text, setText] = useState('')
  const [pending, setPending] = useState('')
  const [hz, setHz] = useState<number | null>(null)
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)
  const session = useRef<Session | null>(null)

  const stop = useCallback(() => {
    const s = session.current
    if (!s) return
    session.current = null
    s.worker.terminate()
    s.stream?.getTracks().forEach((t) => t.stop())
    void s.context?.close()
    setCapturing(false)
    setStatus('idle')
    setAnalyser(null)
    setHz(null)
    // Keep what was still being worked out.
    setPending((rest) => {
      if (rest) setText((t) => t + rest)
      return ''
    })
  }, [])

  useEffect(() => stop, [stop])

  const latest = useRef(settings)
  useEffect(() => {
    latest.current = settings
    session.current?.worker.postMessage({ type: 'settings', settings } satisfies ToWorker)
  }, [settings])

  const start = useCallback(async () => {
    if (session.current) return
    setProblem(null)
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) return setProblem('unsupported')
    const s: Session = { worker: new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) }
    session.current = s
    s.worker.postMessage({ type: 'settings', settings: latest.current } satisfies ToWorker)
    const active = () => session.current === s
    const fail = (p: Problem) => {
      if (!active()) return
      stop()
      setProblem(p)
    }
    setStatus('loading')
    const ready = new Promise<void>((resolve) => {
      s.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (!active()) return
        if (data.type === 'ready') resolve()
        else if (data.type === 'failed') fail('load')
        else {
          if (data.text) setText((t) => (t + data.text).replace(/ {2,}/g, ' ').slice(-MAX_TEXT))
          setPending(data.pending)
          setHz(data.hz)
        }
      }
      s.worker.onerror = () => fail('load')
    })
    try {
      setCapturing(true)
      // Made during the click, or iOS leaves it suspended.
      const context = (s.context = new AudioContext())
      void context.resume()
      // Browsers clean up speech by default, which removes steady tones.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      })
      if (!active()) return stream.getTracks().forEach((t) => t.stop())
      s.stream = stream
      stream.getAudioTracks()[0].onended = () => active() && stop()
      await context.audioWorklet.addModule('./capture.js')
      if (!active()) return
      const source = context.createMediaStreamSource(stream)
      const view = context.createAnalyser()
      view.fftSize = 2048
      view.smoothingTimeConstant = 0
      source.connect(view)
      const low = context.createBiquadFilter()
      const lower = context.createBiquadFilter()
      low.frequency.value = lower.frequency.value = 2200
      const capture = new AudioWorkletNode(context, 'capture', { numberOfOutputs: 0 })
      source.connect(low).connect(lower).connect(capture)
      const resample = resampler(context.sampleRate)
      capture.port.onmessage = ({ data }: MessageEvent<Float32Array>) =>
        active() && s.worker.postMessage({ type: 'audio', samples: resample(data) } satisfies ToWorker)
      setAnalyser(view)
      // Sound heard while the model loads is kept and decoded once it is ready.
      await ready
      if (active()) setStatus('listening')
    } catch (e) {
      const name = e instanceof DOMException ? e.name : ''
      fail(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'unsupported')
    }
  }, [stop])

  const clear = () => {
    setText('')
    setPending('')
    session.current?.worker.postMessage({ type: 'reset' } satisfies ToWorker)
  }

  return { status, problem, text, pending, hz, analyser, start, stop, clear }
}

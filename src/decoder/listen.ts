import { useCallback, useEffect, useRef, useState } from 'react'
import { platform } from '#platform'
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
import { SoundError, type DecoderLink, type Input, type Sound, type SoundView } from '../platform/types'
import type { DecoderStats, Engine, ToWorker } from './worker'

/** `none` until a model has been loaded. */
export type Status = 'none' | 'loading' | 'idle' | 'listening'
export type Problem = 'denied' | 'missing' | 'unsupported' | 'load' | 'failed' | 'noSound'

/** More than a day of steady sending. */
const MAX_TEXT = 200_000
const SPACE = { text: ' ', sure: '9' }
/** Long enough for the last words after stopping. */
const CLOSE_AFTER = 3000

interface Session {
  sound?: Sound
  history: ReturnType<NonNullable<typeof platform.keepHistory>>
  /** Text that is not final yet. */
  rest: string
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
  const worker = useRef<DecoderLink | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [copy, setCopy] = useState(() => getKept().copy)
  const [pending, setPending] = useState(NO_COPY)
  const [conversation, setConversation] = useState(() => getKept().conversation)
  const [hz, setHz] = useState<number | null>(null)
  const [wpm, setWpm] = useState<number | null>(null)
  const [analyser, setAnalyser] = useState<SoundView | null>(null)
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
    session.current?.sound?.record?.(false)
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
    session.current?.sound?.record?.(true)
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
    s.sound?.close()
    s.history?.add(s.rest)
    s.history?.save()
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

  const [inputs, setInputs] = useState<Input[]>([])
  const listInputs = useCallback(() => platform.listInputs().then(setInputs, () => {}), [])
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
      const w = (worker.current = platform.createDecoder())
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
      w.onmessage = ({ data }) => {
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
          session.current.history?.add(data.copy.text)
          session.current.rest = data.pending.text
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
    const s: Session = { history: platform.keepHistory?.() ?? null, rest: '' }
    session.current = s
    const active = () => session.current === s
    try {
      const sound = await platform.openSound(latest.current, {
        samples(samples) {
          if (!active()) return
          const r = recorder.current
          if (r) {
            r.add(samples)
            setRecorded(Math.floor(r.seconds))
            if (r.seconds >= MAX_SECONDS) stopRecording()
          }
          if (s.sound?.feed) worker.current?.postMessage({ type: 'audio', samples })
        },
        ended(problem) {
          if (!active()) return
          stop()
          if (problem && problem !== 'cancelled') setProblem(problem)
        },
      })
      if (!active()) return sound.close()
      s.sound = sound
      void listInputs()
      setInputRate(sound.rate)
      setStats(null)
      setAnalyser(sound.view)
      setStatus('listening')
    } catch (e) {
      if (!active()) return
      stop()
      const problem = e instanceof SoundError ? e.problem : 'unsupported'
      if (problem !== 'cancelled') setProblem(problem)
    }
  }, [stop, listInputs, stopRecording])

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

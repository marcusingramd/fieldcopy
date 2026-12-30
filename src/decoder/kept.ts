import { openDatabase } from '../lib/database'
import { NO_COPY, type Copy } from './copy'
import type { Conversation } from './conversation'
import type { Memory } from './memory'

/** What was decoded, so it is still there after leaving the page or closing the app. */
export interface Kept {
  copy: Copy
  conversation: Conversation
  /** What a new decoder needs to go on with the conversation. */
  memory: Memory | null
}

const ID = 'copy'
const STORE = 'copy'
/** Older text belongs to another session. */
const KEPT_FOR = 12 * 60 * 60 * 1000
const SAVE_AFTER = 2000

export const access = openDatabase('fieldcopy-decoder', {
  [STORE]: { keyPath: 'id' },
  parts: { autoIncrement: true },
})

/** Earlier versions kept the text alone. */
const whole = ({ text, sure = '' }: Partial<Copy> & { text: string }): Copy => ({
  text,
  sure: sure.padEnd(text.length, '9'),
})

export const NOTHING: Conversation = { stations: [], messages: [] }
let kept: Kept = { copy: NO_COPY, conversation: NOTHING, memory: null }
let changed = false
let timer: ReturnType<typeof setTimeout> | undefined

const loaded: Promise<unknown> = access<(Omit<Kept, 'copy'> & Copy & { at: number }) | undefined>(
  STORE,
  'readonly',
  (s) => s.get(ID),
).then(
  (stored) => {
    if (!changed && stored && Date.now() - stored.at < KEPT_FOR) {
      const { text, sure, conversation, memory } = stored
      for (const m of conversation.messages) m.words = m.words.map((w) => ({ ...w, ...whole(w) }))
      kept = { copy: whole({ text, sure }), conversation, memory }
    }
  },
  () => {},
)

export const getKept = () => kept
export const loadKept = () => loaded.then(getKept)

function save() {
  clearTimeout(timer)
  timer = undefined
  const { copy, conversation, memory } = kept
  access(STORE, 'readwrite', (s) => s.put({ id: ID, at: Date.now(), ...copy, conversation, memory })).catch(() => {})
}

export function keep(patch: Partial<Kept>) {
  kept = { ...kept, ...patch }
  changed = true
  timer ??= setTimeout(save, SAVE_AFTER)
}

/** Forgets the text, without saving what was about to be. */
export function dropKept() {
  clearTimeout(timer)
  timer = undefined
  kept = { copy: NO_COPY, conversation: NOTHING, memory: null }
  changed = true
}

window.addEventListener('pagehide', () => timer !== undefined && save())

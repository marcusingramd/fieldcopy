import type { DecoderMode } from '../lib/store'

export const MODELS: Record<
  DecoderMode,
  { name: string; model: string; text: string; parameters: string; bytes: number }
> = {
  fast: {
    name: 'Fast',
    model: 'DeepCW small',
    text: 'Shows each letter as soon as it ends. Works on most devices.',
    parameters: '200 thousand',
    bytes: 840_258,
  },
  conversation: {
    name: 'Conversation',
    model: 'DeepCW small and Fieldcopy reader',
    text: 'Works out which station is sending and shows the contact as a chat, with times in UTC, callsigns, names and reports.',
    parameters: '1 million',
    bytes: 840_258 + 3_744_876,
  },
  accurate: {
    name: 'Accurate',
    model: 'DeepCW full',
    text: 'Listens for longer before it decides, so letters take about 7 seconds to become final. Fast reads weak signals better.',
    parameters: '3.6 million',
    bytes: 15_054_698,
  },
}

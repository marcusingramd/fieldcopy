//! What the page has not fetched yet. The page asks for it, as Android stops the page while it is out of sight, and
//! the decoding goes on without it.

use std::collections::VecDeque;
use std::sync::Mutex;

use fieldcopy_decoder::{Message, RATE};
use serde::Serialize;

/// Sound kept for the picture of it.
const SHOWN: usize = RATE / 2;
/// The longest recording that the page makes, and a little more.
const RECORDED: usize = 61 * 60 * RATE;

#[derive(Serialize)]
struct Entry {
    /// Samples in this batch that were heard before it.
    at: usize,
    message: Message,
}

#[derive(Default)]
struct Waiting {
    entries: Vec<Entry>,
    sound: VecDeque<i16>,
    recording: bool,
    /// Why listening ended, if it did by itself.
    ended: Option<&'static str>,
}

#[derive(Default)]
pub struct Outbox(Mutex<Waiting>);

#[derive(Serialize)]
struct Batch {
    entries: Vec<Entry>,
    ended: Option<&'static str>,
}

impl Outbox {
    fn waiting(&self) -> std::sync::MutexGuard<'_, Waiting> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn clear(&self) {
        *self.waiting() = Waiting::default();
    }

    pub fn hear(&self, samples: &[f32]) {
        let mut waiting = self.waiting();
        waiting.sound.extend(samples.iter().map(|x| (x.clamp(-1.0, 1.0) * 32767.0) as i16));
        let most = if waiting.recording { RECORDED } else { SHOWN };
        let extra = waiting.sound.len().saturating_sub(most);
        waiting.sound.drain(..extra);
        for entry in &mut waiting.entries {
            entry.at = entry.at.saturating_sub(extra);
        }
    }

    pub fn add(&self, messages: Vec<Message>) {
        let mut waiting = self.waiting();
        let at = waiting.sound.len();
        for message in messages {
            match &message {
                // Only the latest matter.
                Message::Stats { .. } => waiting.entries.retain(|e| !matches!(e.message, Message::Stats { .. })),
                // A recording notes when each was read.
                Message::Result { copy, .. } if !waiting.recording => {
                    let before = waiting.entries.iter().position(|e| matches!(e.message, Message::Result { .. }));
                    if let Some(i) = before
                        && let Message::Result { copy: mut all, .. } = waiting.entries.remove(i).message
                        && let Message::Result { pending, hz, wpm, ago, .. } = message.clone()
                    {
                        all.append(copy);
                        waiting
                            .entries
                            .push(Entry { at, message: Message::Result { copy: all, pending, hz, wpm, ago } });
                        continue;
                    }
                }
                _ => {}
            }
            waiting.entries.push(Entry { at, message });
        }
    }

    pub fn end(&self, why: &'static str) {
        self.waiting().ended = Some(why);
    }

    /// Keeps all sound from now on, or only what is shown.
    pub fn record(&self, on: bool) {
        let mut waiting = self.waiting();
        waiting.recording = on;
        if on {
            waiting.sound.clear();
            waiting.entries.iter_mut().for_each(|e| e.at = 0);
        }
    }

    /// The length of the text, the messages as JSON, and then the sound in 16 bits.
    pub fn take(&self) -> Vec<u8> {
        let mut waiting = self.waiting();
        let batch = Batch { entries: std::mem::take(&mut waiting.entries), ended: waiting.ended.take() };
        let sound = std::mem::take(&mut waiting.sound);
        drop(waiting);
        let mut text = serde_json::to_vec(&batch).unwrap_or_default();
        // The sound has to start at an even position.
        if text.len() % 2 == 1 {
            text.push(b' ');
        }
        let mut out = Vec::with_capacity(4 + text.len() + sound.len() * 2);
        out.extend((text.len() as u32).to_le_bytes());
        out.extend(text);
        out.extend(sound.iter().flat_map(|x| x.to_le_bytes()));
        out
    }
}

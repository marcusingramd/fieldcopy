use serde::{Deserialize, Serialize};

use super::converse::{Conversation, converse};
use super::reading::{FEATURES, LABELS, LENGTH, Reading, VOICE, features};
use super::spacing::respace;
use crate::engine::Error;
use crate::{Letter, Reader};

/// Keeps memory and the time per reading in check over many hours.
const MAX_LETTERS: usize = 12000;
/// Later letters can change how earlier ones are read, but not those this far back.
const SETTLED: usize = 48;

/// Every letter of a conversation, and what the reader makes of each.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Memory {
    pub letters: Vec<Letter>,
    pub readings: Vec<Reading>,
}

impl Memory {
    /// Reads the latest letters and sorts them all into who said what.
    pub fn sort(&mut self, reader: &Reader) -> Result<Conversation, Error> {
        self.sort_with(MAX_LETTERS, |ids, signal| Ok(reader.read(ids, signal)?))
    }

    fn sort_with(
        &mut self,
        most: usize,
        run: impl Fn(&[i64], &[f32]) -> Result<Vec<f32>, Error>,
    ) -> Result<Conversation, Error> {
        if self.letters.len() > most {
            // New letters have no reading yet, so both are cut at the same place and not to the same length.
            let cut = self.letters.len() - most / 2;
            self.letters.drain(..cut);
            self.readings.drain(..cut.min(self.readings.len()));
        }
        let spaced = respace(&self.letters, &self.readings);
        // An added space belongs to the word before it. One that was left out until now has not been read.
        let before = |i: usize| spaced.from[i].or_else(|| spaced.from[i.checked_sub(1)?]);
        let mut own: Vec<Reading> = (0..spaced.from.len())
            .map(|i| before(i).and_then(|at| self.readings.get(at)).cloned().unwrap_or_default())
            .collect();
        let fresh = read(&spaced.letters, &mut own, run)?;
        self.readings.resize_with(self.letters.len(), Reading::default);
        for (at, reading) in spaced.from.iter().zip(&own) {
            if let Some(at) = at {
                self.readings[*at] = reading.clone();
            }
        }
        Ok(converse(&spaced, &own, fresh))
    }
}

/// Reads the latest letters and updates what is known of them. Returns the first letter that was read again.
fn read(
    letters: &[Letter],
    readings: &mut [Reading],
    run: impl Fn(&[i64], &[f32]) -> Result<Vec<f32>, Error>,
) -> Result<usize, Error> {
    let from = letters.len().saturating_sub(LENGTH);
    let (ids, signal) = features(&letters[from..]);
    debug_assert_eq!(signal.len(), LENGTH * FEATURES);
    let output = run(&ids, &signal)?;
    let (starts, rest) = output.split_at_checked(LENGTH).ok_or("the reader gave too little")?;
    let (labels, voices) = rest.split_at_checked(LENGTH * LABELS.len()).ok_or("the reader gave too little")?;
    // The first letters lack what came before them, so their earlier reading is better.
    let first = if from > 0 { SETTLED } else { 0 };
    for i in first..letters.len() - from {
        let row = &labels[i * LABELS.len()..][..LABELS.len()];
        let best = (1..row.len()).fold(0, |best, c| if row[c] > row[best] { c } else { best });
        let voice = voices[i * VOICE..].first_chunk().ok_or("the reader gave too little")?;
        readings[from + i] = Reading { start: starts[i], label: LABELS[best], voice: *voice };
    }
    Ok(from + first)
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = "CQ CQ DE K1ABC K1ABC K K1ABC DE W2XYZ GM UR RST 599 NAME BOB QTH BOSTON K ";

    #[test]
    fn goes_on_after_old_letters_are_dropped() {
        let mut memory = Memory::default();
        // Starts where the pause is long.
        let run = |_: &[i64], signal: &[f32]| {
            let mut out = vec![0.0; LENGTH * (1 + LABELS.len() + VOICE)];
            for i in 0..LENGTH {
                out[i] = if signal[i * FEATURES] > 1.0 { 0.95 } else { 0.01 };
                out[LENGTH + i * LABELS.len()] = 1.0;
            }
            Ok(out)
        };
        let mut conversation = Conversation::default();
        for (i, char) in TEXT.chars().cycle().take(2200).enumerate() {
            let gap = if i % TEXT.len() == 0 { 4.0 } else { 0.2 };
            let hz = (char != ' ').then_some(600.0);
            memory.letters.push(Letter {
                char,
                utc: i as f64 * 200.0,
                gap,
                hz,
                level: Some(20.0),
                dit: Some(0.06),
                sure: None,
            });
            if i % 7 == 0 || i == 2199 {
                conversation = memory.sort_with(700, run).unwrap();
            }
        }
        assert!(memory.letters.len() <= 700);
        assert_eq!(memory.letters.len(), memory.readings.len());
        assert!(conversation.messages.iter().map(|m| m.words.len()).sum::<usize>() > 80);
    }
}

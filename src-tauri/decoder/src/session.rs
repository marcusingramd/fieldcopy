//! What an app needs around the decoder: it keeps sound until there is time for it, and draws it.

use std::sync::{Mutex, MutexGuard};

use crate::picture::Picture;
use crate::{Decoder, Details, Error, Files, Message, Mode, RATE, Resampler, Settings};

/// Sound that waits to be decoded at most, in case decoding falls far behind.
const WAITING: usize = 120 * RATE;

struct Heard {
    resampler: Resampler,
    rate: u32,
    waiting: Vec<f32>,
    picture: Picture,
}

/// A decoder with the sound that waits for it. Sound arrives on one thread and is decoded on another, so that a slow
/// reading never holds up the microphone.
pub struct Session {
    decoder: Mutex<Decoder>,
    heard: Mutex<Heard>,
}

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(|e| e.into_inner())
}

impl Session {
    pub fn new(mode: Mode, files: &Files) -> Result<Self, Error> {
        let decoder = Decoder::new(mode, files)?;
        let heard = Heard { resampler: Resampler::new(48_000), rate: 48_000, waiting: vec![], picture: Picture::new() };
        Ok(Session { decoder: Mutex::new(decoder), heard: Mutex::new(heard) })
    }

    /// Returns the sound as the decoder gets it, for recordings.
    pub fn hear(&self, samples: impl Iterator<Item = f32>, rate: u32) -> Vec<f32> {
        let mut heard = lock(&self.heard);
        if rate != heard.rate {
            heard.rate = rate;
            heard.resampler = Resampler::new(rate);
        }
        let sound = heard.resampler.convert(samples);
        heard.picture.add(&sound);
        heard.waiting.extend(&sound);
        let extra = heard.waiting.len().saturating_sub(WAITING);
        heard.waiting.drain(..extra);
        sound
    }

    pub fn tick(&self, now: f64) -> Result<Vec<Message>, Error> {
        let sound = std::mem::take(&mut lock(&self.heard).waiting);
        let mut decoder = lock(&self.decoder);
        decoder.push(&sound);
        decoder.tick(now)
    }

    pub fn end(&self, now: f64) -> Vec<Message> {
        let mut decoder = lock(&self.decoder);
        let mut heard = lock(&self.heard);
        decoder.push(&std::mem::take(&mut heard.waiting));
        heard.picture = Picture::new();
        decoder.end(now)
    }
    pub fn details(&self) -> Details {
        lock(&self.decoder).details.clone()
    }

    pub fn set(&self, settings: Settings) -> Vec<Message> {
        lock(&self.decoder).set(settings)
    }

    /// Takes the latest columns of the picture since the last time, at most `most`, each with `ROWS` values.
    pub fn picture(&self, most: usize) -> Vec<f32> {
        lock(&self.heard).picture.take(most)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::picture::{LOWEST, ROWS, STEP};

    const SMALL: &[u8] = include_bytes!("../../../src/decoder/letters.onnx");

    #[test]
    fn shows_a_tone_where_it_is() {
        let session = Session::new(Mode::Fast, &Files { small: SMALL, full: &[] }).unwrap();
        let tone = |i: usize| (2.0 * std::f64::consts::PI * 600.0 * i as f64 / 48_000.0).sin() as f32 * 0.3;
        session.hear((0..48_000).map(tone), 48_000);
        let columns = session.picture(1000);
        assert!((55..=60).contains(&(columns.len() / ROWS)));
        let last = &columns[columns.len() - ROWS..];
        let loudest = (1..ROWS).max_by(|&a, &b| last[a].total_cmp(&last[b])).unwrap();
        let hz = LOWEST + (loudest - 1) as f64 * STEP;
        assert!((hz - 600.0).abs() <= STEP, "{hz} Hz");
        assert!((last[0] - -13.5).abs() < 0.5, "{} dB", last[0]);
        assert!(session.tick(0.0).is_ok());
    }
}

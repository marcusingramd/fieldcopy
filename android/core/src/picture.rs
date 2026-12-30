//! The sound over time, as a column for each 60th of a second.

use std::f32::consts::PI;
use std::sync::Arc;

use fieldcopy_decoder::RATE;
use realfft::{RealFftPlanner, RealToComplex, num_complex::Complex32};

const SIZE: usize = 512;
const COLUMN: usize = RATE / 60;
/// Kept while nobody looks.
const KEPT: usize = 240;
/// Hertz from one row to the next.
pub const STEP: f64 = RATE as f64 / SIZE as f64;
const FIRST: usize = 10;
pub const LOWEST: f64 = FIRST as f64 * STEP;
/// The loudness of the whole sound, and then of each pitch that is decoded, all in decibels.
pub const ROWS: usize = 1 + 140;

pub struct Picture {
    fft: Arc<dyn RealToComplex<f32>>,
    window: Vec<f32>,
    sound: Vec<f32>,
    columns: Vec<f32>,
}

impl Picture {
    pub fn new() -> Self {
        let turn = |i: usize| 2.0 * PI * i as f32 / SIZE as f32;
        Picture {
            fft: RealFftPlanner::new().plan_fft_forward(SIZE),
            window: (0..SIZE).map(|i| 0.42 - 0.5 * turn(i).cos() + 0.08 * (2.0 * turn(i)).cos()).collect(),
            sound: vec![0.0; SIZE],
            columns: vec![],
        }
    }

    pub fn add(&mut self, sound: &[f32]) {
        self.sound.extend_from_slice(sound);
        let mut at = 0;
        while at + COLUMN + SIZE <= self.sound.len() {
            at += COLUMN;
            let part = &self.sound[at..at + SIZE];
            let power = part.iter().map(|x| x * x).sum::<f32>() / SIZE as f32;
            self.columns.push(10.0 * (power + 1e-12).log10());
            let mut input: Vec<f32> = part.iter().zip(&self.window).map(|(x, w)| x * w).collect();
            let mut output = vec![Complex32::default(); SIZE / 2 + 1];
            // Only fails for wrong lengths.
            let _ = self.fft.process(&mut input, &mut output);
            let rows = output[FIRST..FIRST + ROWS - 1].iter();
            self.columns.extend(rows.map(|x| 20.0 * (x.norm() / SIZE as f32 + 1e-12).log10()));
        }
        self.sound.drain(..at);
        let extra = self.columns.len().saturating_sub(KEPT * ROWS);
        self.columns.drain(..extra);
    }

    /// The latest columns, at most as many as asked for.
    pub fn take(&mut self, most: usize) -> Vec<f32> {
        let all = std::mem::take(&mut self.columns);
        all[all.len().saturating_sub(most * ROWS)..].to_vec()
    }
}

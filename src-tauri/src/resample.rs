//! Brings sound from a device to the decoder's sample rate.

use std::f64::consts::PI;

use fieldcopy_decoder::RATE;

/// Pitches above this are not needed, and would come back as others at the lower rate.
const HIGHEST: f64 = 3200.0;

/// A low-pass filter that is the same as the browser's, which the site uses.
struct LowPass {
    a: [f64; 2],
    b: [f64; 3],
    x: [f64; 2],
    y: [f64; 2],
}

impl LowPass {
    fn new(rate: f64) -> Self {
        let turn = 2.0 * PI * (HIGHEST / rate).min(0.49);
        // Browsers give the resonance in decibels, and it is 1 unless changed.
        let alpha = turn.sin() / (2.0 * 10f64.powf(1.0 / 20.0));
        let whole = 1.0 + alpha;
        let b = (1.0 - turn.cos()) / 2.0 / whole;
        LowPass { a: [-2.0 * turn.cos() / whole, (1.0 - alpha) / whole], b: [b, 2.0 * b, b], x: [0.0; 2], y: [0.0; 2] }
    }

    fn next(&mut self, x: f64) -> f64 {
        let Self { a, b, x: before, y } = self;
        let out = b[0] * x + b[1] * before[0] + b[2] * before[1] - a[0] * y[0] - a[1] * y[1];
        *before = [x, before[0]];
        *y = [out, y[0]];
        out
    }
}

pub struct Resampler {
    filters: [LowPass; 2],
    /// Samples of the device for one of the decoder.
    ratio: f64,
    /// Where the next one is, counted from the sample before the latest.
    position: f64,
    last: f64,
}

impl Resampler {
    pub fn new(rate: u32) -> Self {
        let rate = rate as f64;
        Resampler {
            filters: [LowPass::new(rate), LowPass::new(rate)],
            ratio: rate / RATE as f64,
            position: 1.0,
            last: 0.0,
        }
    }

    pub fn convert(&mut self, samples: impl IntoIterator<Item = f32>) -> Vec<f32> {
        let mut out = Vec::new();
        for sample in samples {
            let next = self.filters.iter_mut().fold(sample as f64, |x, filter| filter.next(x));
            while self.position <= 1.0 {
                out.push((self.last + (next - self.last) * self.position) as f32);
                self.position += self.ratio;
            }
            self.position -= 1.0;
            self.last = next;
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// How loud a pitch is after converting it, against before.
    fn passed(hz: f64, rate: u32) -> f64 {
        let sound = (0..rate).map(|i| (2.0 * PI * hz * i as f64 / rate as f64).sin() as f32);
        let out = Resampler::new(rate).convert(sound);
        assert!((out.len() as i64 - RATE as i64).abs() <= 1, "{} samples", out.len());
        let loud = out[RATE / 2..].iter().map(|&x| (x as f64).powi(2)).sum::<f64>() / (RATE / 2) as f64;
        (loud * 2.0).sqrt()
    }

    #[test]
    fn keeps_morse_and_drops_what_is_too_high() {
        for rate in [44_100, 48_000, 96_000] {
            assert!((passed(600.0, rate) - 1.0).abs() < 0.05);
            assert!(passed(9000.0, rate) < 0.03);
        }
    }
}

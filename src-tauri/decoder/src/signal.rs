//! Signal processing that matches what the models were trained on. A port of src/decoder/signal.ts, which has to give
//! the same results.

use std::f64::consts::PI;
use std::sync::Arc;

use realfft::{RealFftPlanner, RealToComplex};

pub const RATE: usize = 9600;
const WINDOW: usize = 768;
const HOP: usize = 144;
pub const BIN_HZ: f64 = RATE as f64 / WINDOW as f64;
const BINS: usize = 3;
/// The full model reads a wide band, so the tone is moved to its middle and the rest left empty, apart from a few bins.
const WIDE_BINS: usize = 65;
const KEPT_BINS: usize = 9;
/// Seconds per output step of the model.
pub const STEP: f64 = (HOP * 2) as f64 / RATE as f64;

const MIN_HZ: f64 = 200.0;
const MAX_HZ: f64 = 2800.0;
const DETECT_HOP: usize = 384;

/// Cosine and sine for each bin, windowed.
struct Bin {
    cos: Vec<f32>,
    sin: Vec<f32>,
}

/// One Hann-windowed DFT bin each, for where only a few are needed, and an FFT for all of them.
pub struct Filters {
    bins: Vec<Bin>,
    window: Vec<f32>,
    fft: Arc<dyn RealToComplex<f32>>,
}

/// Enough for the bins around the highest pitch.
const FILTERS: usize = (MAX_HZ / BIN_HZ) as usize + 16;

impl Default for Filters {
    fn default() -> Self {
        let bin = |index: usize| {
            let at = |i: usize, f: fn(f64) -> f64| {
                let hann = 0.5 - 0.5 * (2.0 * PI * i as f64 / WINDOW as f64).cos();
                (hann * f(2.0 * PI * index as f64 * i as f64 / WINDOW as f64)) as f32
            };
            Bin {
                cos: (0..WINDOW).map(|i| at(i, f64::cos)).collect(),
                sin: (0..WINDOW).map(|i| at(i, f64::sin)).collect(),
            }
        };
        let bins: Vec<Bin> = (0..FILTERS).map(bin).collect();
        // The cosine of the bin at 0 Hz is the window alone.
        let window = bins[0].cos.clone();
        Filters { bins, window, fft: RealFftPlanner::new().plan_fft_forward(WINDOW) }
    }
}

/// Added up in lanes, so that it is done several at a time.
const LANES: usize = 16;

fn power(audio: &[f32], bin: &Bin) -> f64 {
    let mut re = [0f32; LANES];
    let mut im = [0f32; LANES];
    let parts = audio[..WINDOW]
        .chunks_exact(LANES)
        .zip(bin.cos.chunks_exact(LANES).zip(bin.sin.chunks_exact(LANES)));
    for (x, (cos, sin)) in parts {
        for i in 0..LANES {
            re[i] += x[i] * cos[i];
            im[i] += x[i] * sin[i];
        }
    }
    let sum = |lanes: [f32; LANES]| lanes.iter().map(|&x| x as f64).sum::<f64>();
    sum(re).powi(2) + sum(im).powi(2)
}

pub fn sort(values: &mut [f32]) {
    values.sort_unstable_by(f32::total_cmp);
}

pub fn quantile(sorted: &[f32], q: f64) -> f64 {
    sorted.get((q * sorted.len().saturating_sub(1) as f64) as usize).copied().unwrap_or(0.0) as f64
}

fn quantile_of(values: &[f32], q: f64) -> f64 {
    let mut sorted = values.to_vec();
    sort(&mut sorted);
    quantile(&sorted, q)
}

/// Decibels a tone must stand above the background. Noise alone reaches about 7, so the highest settings let some in.
fn above_noise(sensitivity: f64) -> f64 {
    20.5 - 1.5 * sensitivity
}
/// Noise that starts or stops is equally loud at every pitch. A tone is not. Less strict once a pitch is chosen.
fn above_others(sensitivity: f64, fixed: bool) -> f64 {
    13.0 - sensitivity - if fixed { 4.0 } else { 0.0 }
}
/// How far the average of a weak tone must stand out, in standard deviations of the noise.
fn stands_out(sensitivity: f64) -> f64 {
    9.5 - 0.5 * sensitivity
}
/// Bins either side that show the average of the noise around a weak tone.
const AROUND_WEAK: usize = 12;
/// The least spread that noise has, for this many frames.
const SPREAD: f64 = 0.08;
const SPREAD_FRAMES: f64 = 300.0;
/// One crash of noise counts for no more than this.
const MOST_LOUD: f64 = 100.0;
/// Bins this far below the noise are outside what the receiver lets through.
const LET_THROUGH: f64 = 0.3;
/// Morse goes on and off within each second, so its power varies as much as noise does. A carrier's hardly varies.
const VARIES: f64 = 0.7;
const SECOND_FRAMES: usize = 25;
/// Bins either side to search when the pitch is fixed.
const NEAR: i64 = 2;
/// Bins near the tone but clear of it. A voice has harmonics here, and Morse has nothing.
const AROUND: std::ops::RangeInclusive<i64> = 5..=12;

fn decibels(a: f64, b: f64) -> f64 {
    10.0 * (a.max(1e-9) / b.max(1e-9)).log10()
}

#[derive(Clone, Copy)]
pub struct Tone {
    /// None if there is only noise.
    pub hz: Option<f64>,
    /// Decibels the strongest tone stands above the background, and how many it needs.
    pub above: f64,
    pub needed: f64,
}

/// Bins either side that show how loud the noise is around a pitch. Receivers let through more at some than others.
const AROUND_NOISE: usize = 8;
/// The least noise there can be next to the loudest sound, or the edges of a tone would count in clean sound.
const LEAST_NOISE: f64 = 1e-5;
/// A pitch that never falls this far below its loudest is a hum or a carrier, as Morse has pauses. 4 decibels.
const STEADY: f64 = 0.398_107_170_553_497_2;
/// How long to listen before deciding that, which is about 3 seconds.
const STEADY_FRAMES: usize = 75;

fn around(values: &[f32], at: usize, by: usize) -> &[f32] {
    &values[at.saturating_sub(by)..(at + by + 1).min(values.len())]
}

/// The middle of each value's neighbours.
fn smooth(values: &[f32]) -> Vec<f32> {
    (0..values.len()).map(|i| quantile_of(around(values, i, AROUND_NOISE), 0.5) as f32).collect()
}

/// The power of every pitch over time, in rows of `frames` for each bin from `first`. With it, how loud the noise is
/// at each pitch, and near the loudest the pitch gets, since the key is up for most of a slow message.
pub struct Bins {
    pub all: Vec<f32>,
    pub count: usize,
    pub frames: usize,
    pub first: usize,
    begin: usize,
    middle: Vec<f32>,
    steady: Vec<bool>,
    pub noise: Vec<f32>,
    peaks: Vec<f32>,
    least: f64,
}

pub fn tone_bins(audio: &[f32], filters: &Filters) -> Bins {
    let first = (MIN_HZ / BIN_HZ).ceil() as usize;
    let count = (MAX_HZ / BIN_HZ) as usize - first + 1;
    let frames = (audio.len() - WINDOW) / DETECT_HOP + 1;
    let mut all = vec![0f32; count * frames];
    let mut part = filters.fft.make_input_vec();
    let mut spectrum = filters.fft.make_output_vec();
    let mut scratch = filters.fft.make_scratch_vec();
    for f in 0..frames {
        for (to, (x, w)) in part.iter_mut().zip(audio[f * DETECT_HOP..].iter().zip(&filters.window)) {
            *to = x * w;
        }
        filters.fft.process_with_scratch(&mut part, &mut spectrum, &mut scratch).expect("the lengths fit");
        for (b, x) in spectrum[first..first + count].iter().enumerate() {
            all[b * frames + f] = x.norm_sqr();
        }
    }
    // Before enough has been heard the start is empty, which says nothing about the noise.
    let mut begin = 0;
    while begin < frames - 1 && all[begin] == 0.0 && all[(count - 1) * frames + begin] == 0.0 {
        begin += 1;
    }
    let mut middle = vec![0f32; count];
    let mut peaks = vec![0f32; count];
    let mut steady = vec![false; count];
    for b in 0..count {
        let mut sorted = all[b * frames + begin..(b + 1) * frames].to_vec();
        sort(&mut sorted);
        middle[b] = quantile(&sorted, 0.5) as f32;
        peaks[b] = quantile(&sorted, 0.98) as f32;
        steady[b] = frames - begin > STEADY_FRAMES && quantile(&sorted, 0.1) > peaks[b] as f64 * STEADY;
    }
    let loudest = peaks.iter().copied().fold(0f32, f32::max) as f64;
    let least = quantile_of(&middle, 0.5).max(loudest * LEAST_NOISE).max(1e-12);
    let noise = smooth(&middle)
        .into_iter()
        .enumerate()
        .map(|(b, x)| if steady[b] { peaks[b].max(x) } else { (x as f64).max(least) as f32 })
        .collect();
    Bins { all, count, frames, first, begin, middle, steady, noise, peaks, least }
}

/// How far each pitch stands out on average, which shows a tone too weak to stand out at any one moment. It is 0 for
/// carriers and for pitches that the receiver leaves out.
fn weak_tones(bins: &Bins) -> Vec<f32> {
    let &Bins { ref all, count, frames, begin, ref middle, least, ref steady, .. } = bins;
    let mut out = vec![0f32; count];
    let heard = frames - begin;
    if heard < SECOND_FRAMES {
        return out;
    }
    let usual = smooth(middle);
    let usable: Vec<bool> = (0..count).map(|b| usual[b] as f64 > least * LET_THROUGH && !steady[b]).collect();
    let average: Vec<f32> = (0..count)
        .map(|b| {
            let noise = (usual[b] as f64).max(least * LET_THROUGH);
            let row = &all[b * frames + begin..(b + 1) * frames];
            (row.iter().map(|&x| MOST_LOUD.min(x as f64 / noise)).sum::<f64>() / heard as f64) as f32
        })
        .collect();
    let apart: Vec<f32> = (0..count)
        .map(|b| {
            let from = b.saturating_sub(AROUND_WEAK);
            let near: Vec<f32> =
                (from..(b + AROUND_WEAK + 1).min(count)).filter(|&i| usable[i]).map(|i| average[i]).collect();
            if near.is_empty() { 0.0 } else { (average[b] as f64 - quantile_of(&near, 0.5)) as f32 }
        })
        .collect();
    let spread: Vec<f32> = (0..count).filter(|&b| usable[b]).map(|b| apart[b].abs()).collect();
    if spread.is_empty() {
        return out;
    }
    let deviation = (1.4826 * quantile_of(&spread, 0.5)).max(SPREAD * (SPREAD_FRAMES / heard as f64).sqrt());
    for b in 0..count {
        if !usable[b] || apart[b] <= 0.0 {
            continue;
        }
        let mut varied = 0.0;
        let mut squared = 0.0;
        for second in all[b * frames + begin..(b + 1) * frames].chunks_exact(SECOND_FRAMES) {
            let sum: f64 = second.iter().map(|&x| x as f64).sum();
            let squares: f64 = second.iter().map(|&x| (x as f64).powi(2)).sum();
            let mean = sum / SECOND_FRAMES as f64;
            varied += squares / SECOND_FRAMES as f64 - mean * mean;
            squared += mean * mean;
        }
        if varied >= VARIES * squared {
            out[b] = (apart[b] as f64 / deviation) as f32;
        }
    }
    out
}

/// The first of the bins for which `value` is highest.
fn highest(from: usize, to: usize, value: impl Fn(usize) -> f64) -> usize {
    (from + 1..=to).fold(from, |best, b| if value(b) > value(best) { b } else { best })
}

/// The strongest tone, near `fixed` if given.
pub fn find_tone(bins: &Bins, sensitivity: f64, fixed: Option<f64>) -> Tone {
    let Bins { count, first, noise, peaks, .. } = bins;
    let needed = above_noise(sensitivity);
    let last = *count as i64 - 1;
    let (from, to) = match fixed {
        Some(hz) => {
            let target = (hz / BIN_HZ).round() as i64 - *first as i64;
            ((target - NEAR).clamp(0, last) as usize, (target + NEAR).clamp(0, last) as usize)
        }
        None => (0, last as usize),
    };
    // Loudness decides, but only of what stands out from the noise around it.
    let strength = |b: usize| {
        let (peak, noise) = (peaks[b] as f64, noise[b] as f64);
        if decibels(peak, noise) >= needed { peak } else { peak / noise * 1e-12 }
    };
    let best = highest(from, to, strength);
    let others = quantile_of(peaks, 0.5).max(quantile_of(around(peaks, best, AROUND_NOISE), 0.5));
    let above = decibels(peaks[best] as f64, noise[best] as f64);
    let pitch = |b: usize| Some((first + b) as f64 * BIN_HZ);
    if above >= needed && decibels(peaks[best] as f64, others) >= above_others(sensitivity, fixed.is_some()) {
        return Tone { hz: pitch(best), above, needed };
    }
    let weak = weak_tones(bins);
    let clearest = highest(from, to, |b| weak[b] as f64);
    let hz = if weak[clearest] as f64 >= stands_out(sensitivity) { pitch(clearest) } else { None };
    Tone { hz, above, needed }
}

/// The model's input, with its time steps and pitches: the bins around the tone, scaled by the noise level.
/// `center` is the bin to follow at each moment, in seconds, and `reduction` how much of the sound at nearby pitches
/// to take away.
pub fn spectrogram(
    audio: &[f32],
    center: impl Fn(f64) -> usize,
    reduction: f64,
    wide: bool,
    filters: &Filters,
) -> (Vec<f32>, [usize; 2]) {
    let pad = WINDOW / 2;
    let mut padded = vec![0f32; audio.len() + WINDOW];
    padded[pad..pad + audio.len()].copy_from_slice(audio);
    for i in 0..pad {
        padded[i] = audio[pad - i];
        padded[pad + audio.len() + i] = audio[audio.len() - 2 - i];
    }
    let frames = audio.len() / HOP + 1;
    let bins = if wide { KEPT_BINS } else { BINS };
    let mut data = vec![0f32; frames * bins];
    let level = |f: usize, bin: i64| power(&padded[f * HOP..], &filters.bins[bin as usize]).sqrt();
    for (f, row) in data.chunks_exact_mut(bins).enumerate() {
        let middle = center((f * HOP) as f64 / RATE as f64) as i64;
        for (b, x) in row.iter_mut().enumerate() {
            *x = level(f, middle + b as i64 - (bins as i64 - 1) / 2) as f32;
        }
        if reduction > 0.0 {
            let loudest = AROUND.flat_map(|o| [-o, o]).map(|o| level(f, middle + o)).fold(0.0, f64::max);
            for x in row {
                *x = (*x as f64 - loudest * reduction).max(0.0) as f32;
            }
        }
    }
    let mut sorted = data.clone();
    sort(&mut sorted);
    let noise = (quantile(&sorted, 0.9) / (-2.0 * 0.1f64.ln()).sqrt())
        .max(sorted[sorted.len() - 1] as f64 * 1e-3)
        .max(1e-5);
    for x in &mut data {
        *x = (*x as f64 / noise).ln_1p() as f32;
    }
    if !wide {
        return (data, [frames, bins]);
    }
    let mut full = vec![0f32; frames * WIDE_BINS];
    let edge = (WIDE_BINS - bins) / 2;
    for (from, to) in data.chunks_exact(bins).zip(full.chunks_exact_mut(WIDE_BINS)) {
        to[edge..edge + bins].copy_from_slice(from);
    }
    (full, [frames, WIDE_BINS])
}

/// Steps of the noise over time, in frames of tone_bins, which is about half a second.
const BLOCK: usize = 12;
const BLOCK_SECONDS: f64 = (BLOCK * DETECT_HOP) as f64 / RATE as f64;
/// Bins either side of the tone that it can spill into.
const SPILL: i64 = 4;
/// Pitches where the receiver lets this much less through than elsewhere say nothing about the noise. 25 decibels.
const PASSED: f64 = 0.003_162_277_660_168_379_5;

/// How loud the noise is over time, in decibels. Receivers turn themselves up when a strong station stops, so two
/// stations can sound equally loud. What differs is how far they stand above the noise.
pub struct Noise(Vec<f64>);

impl Noise {
    pub fn new(bins: &Bins, bin_at: impl Fn(f64) -> usize) -> Self {
        let &Bins { ref all, frames, first, ref noise, least, .. } = bins;
        let loudest = noise.iter().copied().fold(0f32, f32::max) as f64;
        let floor = (least * 1.1).max(loudest * PASSED);
        let passed: Vec<usize> = (0..noise.len()).filter(|&b| noise[b] as f64 > floor).collect();
        let block = |k: usize| {
            let tone = bin_at((k as f64 + 0.5) * BLOCK_SECONDS) as i64 - first as i64;
            let (from, to) = (k * BLOCK, frames.min((k + 1) * BLOCK));
            let levels: Vec<f32> = passed
                .iter()
                .filter(|&&b| (b as i64 - tone).abs() > SPILL)
                .map(|b| quantile_of(&all[b * frames + from..b * frames + to], 0.25) as f32)
                .collect();
            10.0 * quantile_of(&levels, 0.5).max(least).log10()
        };
        Noise((0..frames.div_ceil(BLOCK).max(1)).map(block).collect())
    }

    pub fn at(&self, seconds: f64) -> f64 {
        let blocks = &self.0;
        let at = (seconds / BLOCK_SECONDS - 0.5).clamp(0.0, blocks.len() as f64 - 1.0);
        let k = at as usize;
        let next = blocks.get(k + 1).unwrap_or(&blocks[k]);
        blocks[k] + (next - blocks[k]) * (at - k as f64)
    }
}

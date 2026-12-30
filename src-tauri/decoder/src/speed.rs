//! Finds how fast the Morse is sent. A port of src/decoder/speed.ts, which has to give the same results.

use std::f64::consts::PI;

use crate::signal::{RATE, sort};

/// Short enough to follow 40 WPM, where a dit is 30 ms.
const WINDOW: usize = 240;
const HOP: usize = 48;
const FRAME: f64 = HOP as f64 / RATE as f64;
/// The level is judged against the loudest sound this near, so fading does not matter. 1.5 seconds.
const NEARBY: usize = 300;
const QUIETEST: f64 = 0.25;
/// Shorter tones and gaps are noise.
const SHORTEST: f64 = 0.015;
const MIN_WPM: f64 = 5.0;
const MAX_WPM: f64 = 60.0;
const ENOUGH: usize = 5;
/// Between the standard 3 and 7 dits, as a multiple of the gap between letters.
const WORD_GAP: f64 = 5.0 / 3.0;

fn sorted(values: impl IntoIterator<Item = f64>) -> Vec<f64> {
    let mut values: Vec<f64> = values.into_iter().collect();
    values.sort_unstable_by(f64::total_cmp);
    values
}

pub fn median(values: impl IntoIterator<Item = f64>) -> f64 {
    let values = sorted(values);
    values[values.len() / 2]
}

/// Loudness of one pitch over time.
fn envelope(audio: &[f32], hz: f64) -> Vec<f32> {
    let wave = |f: fn(f64) -> f64| -> Vec<f32> {
        (0..WINDOW)
            .map(|i| {
                let hann = 0.5 - 0.5 * (2.0 * PI * i as f64 / WINDOW as f64).cos();
                (hann * f(2.0 * PI * hz * i as f64 / RATE as f64)) as f32
            })
            .collect()
    };
    let (cos, sin) = (wave(f64::cos), wave(f64::sin));
    (0..(audio.len() - WINDOW) / HOP + 1)
        .map(|f| {
            let part = &audio[f * HOP..f * HOP + WINDOW];
            let sum = |wave: &[f32]| part.iter().zip(wave).map(|(&x, &w)| x as f64 * w as f64).sum::<f64>();
            sum(&cos).hypot(sum(&sin)) as f32
        })
        .collect()
}

fn peak(levels: &[f32]) -> f64 {
    levels.iter().copied().fold(0f32, f32::max) as f64
}

/// Recent sound used to notice the end of a letter.
const TAIL: usize = 3 * RATE;
/// A gap this many dits long ends a letter.
pub const LETTER_ENDS: f64 = 2.0;

pub struct Last {
    /// Seconds since the last tone ended.
    pub quiet: f64,
    /// Seconds since the letter it belongs to began.
    pub age: f64,
}

pub fn last_letter(audio: &[f32], hz: f64, dit: f64) -> Last {
    let levels = envelope(&audio[audio.len() - TAIL..], hz);
    let peak = peak(&levels);
    let mut end = None;
    let mut start = 0;
    for (f, &x) in levels.iter().enumerate().rev() {
        if x as f64 > peak * 0.4 {
            end = end.or(Some(f));
            start = f;
        } else if end.is_some() && (start - f) as f64 * FRAME > LETTER_ENDS * dit {
            break;
        }
    }
    let after = levels.len() as i64 - 1 - end.map_or(-1, |f| f as i64);
    Last { quiet: after as f64 * FRAME, age: (levels.len() - start) as f64 * FRAME }
}

#[derive(Clone, Copy)]
struct Run {
    on: bool,
    start: f64,
    length: f64,
}

/// The tones and gaps in turn, in seconds, beginning and ending with a tone.
fn runs(levels: &[f32]) -> Vec<Run> {
    let mut in_order = levels.to_vec();
    sort(&mut in_order);
    let loud = in_order[(levels.len() as f64 * 0.98) as usize] as f64;
    let loudest: Vec<f64> = levels.chunks(NEARBY).map(peak).collect();
    let mut result: Vec<Run> = Vec::new();
    let mut on = false;
    for (f, &x) in levels.iter().enumerate() {
        let b = f / NEARBY;
        let near = loudest[b.saturating_sub(1)..(b + 2).min(loudest.len())].iter().copied().fold(loud * QUIETEST, f64::max);
        // Two thresholds, so noise at the edge of a tone does not split it.
        on = x as f64 > near.min(loud) * if on { 0.4 } else { 0.55 };
        match result.last_mut() {
            Some(last) if last.on == on => last.length += FRAME,
            _ => result.push(Run { on, start: f as f64 * FRAME, length: FRAME }),
        }
    }
    let mut merged: Vec<Run> = Vec::new();
    // The first and last may be cut off by the window.
    for &run in result.get(1..result.len() - 1).unwrap_or_default() {
        match merged.last_mut() {
            None if !run.on => {}
            Some(last) if run.on == last.on || run.length < SHORTEST => last.length += run.length,
            _ => merged.push(run),
        }
    }
    if merged.len() % 2 == 0 {
        merged.pop();
    }
    merged
}

/// Where dits end and dahs begin in sorted lengths, or 0 if they are all alike.
fn find_split(sorted: &[f64]) -> usize {
    let logs: Vec<f64> = sorted.iter().map(|x| x.ln()).collect();
    let mean = |values: &[f64]| values.iter().sum::<f64>() / values.len() as f64;
    let mut split = 0;
    let mut best = 0.0;
    for i in 1..logs.len() {
        let apart = mean(&logs[i..]) - mean(&logs[..i]);
        let score = (i * (logs.len() - i)) as f64 * apart * apart;
        if apart > 1.8f64.ln() && score > best {
            best = score;
            split = i;
        }
    }
    split
}

/// Whether most lengths are close to one of the expected ones. Other sounds are not.
fn is_clear(lengths: &[f64], expected: &[f64]) -> bool {
    let close = lengths.iter().filter(|&&x| expected.iter().any(|e| x > e / 1.4 && x < e * 1.4)).count();
    close as f64 >= lengths.len() as f64 * 0.75
}

pub struct Pace {
    /// Speed of the characters in words per minute.
    pub wpm: f64,
    /// The middle of each gap long enough to be between words, in seconds.
    pub word_gaps: Vec<f64>,
}

/// How fast the characters are sent and where words end, or None if it is not clear.
/// Echo makes tones longer and gaps shorter by the same amount, so adding the two gives the true length.
pub fn find_pace(audio: &[f32], hz: f64) -> Option<Pace> {
    // A station that has only just begun leaves too little.
    if audio.len() < WINDOW {
        return None;
    }
    let found = runs(&envelope(audio, hz));
    let tones = sorted(found.iter().filter(|r| r.on).map(|r| r.length));
    let gaps = sorted(found.iter().filter(|r| !r.on).map(|r| r.length));
    if tones.len() < ENOUGH {
        return None;
    }
    let split = find_split(&tones);
    let shortest = median(gaps[..gaps.len().div_ceil(2)].iter().copied());
    let dit = if split > 0 {
        let short = median(tones[..split].iter().copied());
        let long = median(tones[split..].iter().copied());
        if !is_clear(&tones, &[short, long]) {
            return None;
        }
        let inner: Vec<f64> = gaps.iter().copied().filter(|&g| g < (short + long) / 2.0).collect();
        if inner.is_empty() || long / short > 6.0 {
            return None;
        }
        (short + long + 2.0 * median(inner)) / 6.0
    } else {
        // All dits or all dahs.
        let tone = median(tones.iter().copied());
        if !is_clear(&tones, &[tone]) {
            return None;
        }
        (tone + shortest) / if tone < shortest * 1.8 { 2.0 } else { 4.0 }
    };
    let wpm = 1.2 / dit;
    if !(MIN_WPM..=MAX_WPM).contains(&wpm) {
        return None;
    }
    // Letters are 3 dits apart and words 7, or more with Farnsworth spacing, so compare with the shorter ones.
    let outer: Vec<f64> = gaps.iter().copied().filter(|&g| g > 2.0 * dit).collect();
    let letter_gap = (3.0 * dit).max(outer.get(outer.len() / 4).copied().unwrap_or(0.0));
    let word_gaps = found
        .iter()
        .filter(|r| !r.on && r.length > letter_gap * WORD_GAP)
        .map(|r| r.start + r.length / 2.0)
        .collect();
    Some(Pace { wpm, word_gaps })
}

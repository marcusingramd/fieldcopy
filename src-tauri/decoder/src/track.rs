//! Follows the signal being sent and measures its tones. A port of src/decoder/track.ts, which has to give the same
//! results.

use std::f64::consts::PI;

use crate::signal::{BIN_HZ, Bins, RATE, sort};

/// Steps of the track, in samples.
const HOP: usize = 384;
const HOP_SECONDS: f64 = HOP as f64 / RATE as f64;
/// Decibels above the noise a pitch needs to count, and the most it can count for.
const FLOOR: f64 = 9.0;
const CEILING: f64 = 25.0;
/// How much better another pitch must be, in decibels times steps, before the track moves there.
const MOVE: f64 = 130.0;

pub struct Track {
    /// The bin followed at each step.
    bins: Vec<usize>,
    /// When it last moves to another pitch, in seconds from the start of the sound.
    pub moved: Option<f64>,
}

impl Track {
    /// Follows whichever signal is being sent, as stations taking turns are rarely at quite the same pitch.
    /// `near` keeps it within some Hz of a pitch.
    pub fn new(sound: &Bins, near: Option<(f64, f64)>) -> Self {
        let &Bins { ref all, count, frames, first, ref noise, .. } = sound;
        let bin = |hz: f64| ((hz / BIN_HZ).round() as i64 - first as i64).clamp(0, count as i64 - 1) as usize;
        let (from, to) = near.map_or((0, count - 1), |(hz, within)| (bin(hz - within), bin(hz + within)));
        let mut score = vec![0f32; count];
        let mut back = vec![0u16; count * frames];
        let mut best = from;
        for f in 0..frames {
            let top = score[best] as f64 - MOVE;
            let mut next = from;
            for b in from..=to {
                let stay = score[b] as f64 >= top;
                back[b * frames + f] = if stay { b } else { best } as u16;
                let level = 10.0 * ((all[b * frames + f] as f64).max(1e-12) / noise[b] as f64).log10();
                score[b] = ((score[b] as f64).max(top) + (level.min(CEILING) - FLOOR).max(0.0)) as f32;
                if score[b] > score[next] {
                    next = b;
                }
            }
            best = next;
        }
        let mut bins = vec![0; frames];
        let mut moved = None;
        let mut b = best;
        for f in (0..frames).rev() {
            bins[f] = first + b;
            let before = back[b * frames + f] as usize;
            if before != b && f > 0 && moved.is_none() {
                moved = Some(f as f64 * HOP_SECONDS);
            }
            b = before;
        }
        Track { bins, moved }
    }

    /// The bin at a moment, in seconds from the start of the sound.
    pub fn at(&self, seconds: f64) -> usize {
        self.bins[((seconds / HOP_SECONDS).round().max(0.0) as usize).min(self.bins.len() - 1)]
    }
}

const WINDOW: usize = 240;
const STEP: usize = 48;
const STEP_SECONDS: f64 = STEP as f64 / RATE as f64;
const HALF_WINDOW: f64 = WINDOW as f64 / 2.0 / RATE as f64;

#[derive(Clone, Copy)]
pub struct Mark {
    pub start: f64,
    pub end: f64,
}

/// The separate tones of the followed signal.
pub struct Tones<'a> {
    track: &'a Track,
    level: Vec<f32>,
    re: Vec<f32>,
    im: Vec<f32>,
    /// When each tone starts and ends, in seconds.
    pub marks: Vec<Mark>,
}

impl<'a> Tones<'a> {
    pub fn new(audio: &[f32], track: &'a Track) -> Self {
        let length = (audio.len() - WINDOW) / STEP + 1;
        let (mut level, mut re, mut im) = (vec![0f32; length], vec![0f32; length], vec![0f32; length]);
        let window: Vec<f32> =
            (0..WINDOW).map(|i| (0.5 - 0.5 * (2.0 * PI * i as f64 / WINDOW as f64).cos()) as f32).collect();
        // One period of the bin spacing, since every bin is a multiple of it.
        const PERIOD: usize = (RATE as f64 / BIN_HZ) as usize;
        let wave: Vec<f32> = (0..PERIOD).map(|i| (2.0 * PI * i as f64 / PERIOD as f64).cos() as f32).collect();
        for f in 0..length {
            let start = f * STEP;
            let bin = track.at(start as f64 / RATE as f64);
            let (mut a, mut b) = (0f64, 0f64);
            for i in 0..WINDOW {
                let phase = bin * (start + i) % PERIOD;
                let x = audio[start + i] as f64 * window[i] as f64;
                a += x * wave[phase] as f64;
                b -= x * wave[(phase + PERIOD - PERIOD / 4) % PERIOD] as f64;
            }
            re[f] = a as f32;
            im[f] = b as f32;
            level[f] = a.hypot(b) as f32;
        }
        // Fading and different stations change the level, so it is judged against the loudest sound nearby.
        let block = (0.6 / STEP_SECONDS).round() as usize;
        let loudest: Vec<f64> =
            level.chunks(block).map(|c| c.iter().copied().fold(0f32, f32::max) as f64).collect();
        let mut sorted = level.clone();
        sort(&mut sorted);
        let floor = sorted[(length as f64 * 0.3) as usize] as f64 * 3.0;
        let mut marks: Vec<Mark> = Vec::new();
        let mut on = false;
        for (f, &x) in level.iter().enumerate() {
            let b = f / block;
            let beside = |i: Option<usize>| i.and_then(|i| loudest.get(i)).copied().unwrap_or(0.0) * 0.7;
            let near = (floor / 0.45).max(loudest[b]).max(beside(b.checked_sub(1))).max(beside(Some(b + 1)));
            let now = x as f64 > near * if on { 0.4 } else { 0.55 };
            // The window spreads each edge evenly, so its middle marks the time.
            let time = f as f64 * STEP_SECONDS + HALF_WINDOW;
            if now && !on {
                marks.push(Mark { start: time, end: time });
            } else if !now && on {
                marks.last_mut().unwrap().end = time;
            }
            on = now;
        }
        if on {
            marks.last_mut().unwrap().end = length as f64 * STEP_SECONDS;
        }
        marks.retain(|m| m.end - m.start >= 0.012);
        Tones { track, level, re, im, marks }
    }

    /// Pitch and loudness of the sound between two moments, counting only tones.
    fn measure(&self, from: f64, to: f64) -> (f64, f64) {
        let step = |time: f64| ((time - HALF_WINDOW) / STEP_SECONDS).round() as i64;
        let first = (step(from) + 1).max(0);
        let last = (step(to) - 1).min(self.level.len() as i64 - 1);
        let (mut a, mut b, mut sum, mut count) = (0f64, 0f64, 0f64, 0);
        for f in first..=last {
            let f = f as usize;
            sum += self.level[f] as f64;
            count += 1;
            if f as i64 == first {
                continue;
            }
            // How far the tone turns against the bin shows how far its pitch is from it.
            let (re, im) = (self.re[f] as f64, self.im[f] as f64);
            let (re0, im0) = (self.re[f - 1] as f64, self.im[f - 1] as f64);
            a += re * re0 + im * im0;
            b += im * re0 - re * im0;
        }
        let offset = b.atan2(a) / (2.0 * PI * STEP_SECONDS);
        let hz = self.track.at((from + to) / 2.0) as f64 * BIN_HZ + offset;
        (hz, 20.0 * (sum / count.max(1) as f64).max(1e-6).log10())
    }

    fn measured(&self, start: f64, end: f64, dit: f64) -> Measured {
        let (hz, level) = self.measure(start, end);
        Measured { hz, level, dit, start, end }
    }
}

#[derive(Clone, Copy)]
pub struct Measured {
    pub hz: f64,
    /// Decibels.
    pub level: f64,
    /// Length of a dit in seconds.
    pub dit: f64,
    pub start: f64,
    pub end: f64,
}

/// The same as MORSE in src/lib/morse.ts, for the characters that the models know.
fn code(char: char) -> Option<&'static str> {
    Some(match char {
        'A' => ".-",
        'B' => "-...",
        'C' => "-.-.",
        'D' => "-..",
        'E' => ".",
        'F' => "..-.",
        'G' => "--.",
        'H' => "....",
        'I' => "..",
        'J' => ".---",
        'K' => "-.-",
        'L' => ".-..",
        'M' => "--",
        'N' => "-.",
        'O' => "---",
        'P' => ".--.",
        'Q' => "--.-",
        'R' => ".-.",
        'S' => "...",
        'T' => "-",
        'U' => "..-",
        'V' => "...-",
        'W' => ".--",
        'X' => "-..-",
        'Y' => "-.--",
        'Z' => "--..",
        '0' => "-----",
        '1' => ".----",
        '2' => "..---",
        '3' => "...--",
        '4' => "....-",
        '5' => ".....",
        '6' => "-....",
        '7' => "--...",
        '8' => "---..",
        '9' => "----.",
        '.' => ".-.-.-",
        ',' => "--..--",
        '?' => "..--..",
        '/' => "-..-.",
        _ => return None,
    })
}

/// Finds the tones that make up a letter read at about `time`, or None if they do not fit it.
pub fn measure_letter(char: char, time: f64, tones: &Tones) -> Option<Measured> {
    let code = code(char)?.as_bytes();
    let marks = &tones.marks;
    let units = code.iter().map(|&x| if x == b'-' { 4 } else { 2 }).sum::<i32>() - 1;
    let mut best = None;
    let mut error = 0.35;
    for last in code.len() - 1..marks.len() {
        let first = last + 1 - code.len();
        if (marks[last].end - time).abs() > 0.6 {
            continue;
        }
        let (start, end) = (marks[first].start, marks[last].end);
        let dit = (end - start) / units as f64;
        if !(0.02..=0.3).contains(&dit) {
            continue;
        }
        let mut off = 0f64;
        for (i, &x) in code.iter().enumerate() {
            let m = marks[first + i];
            let long = (m.end - m.start) / dit;
            off = off.max((long / if x == b'-' { 3.0 } else { 1.0 }).log2().abs() / 3.0);
            if i > 0 && m.start - marks[first + i - 1].end > dit * 2.2 {
                off = 1.0;
            }
        }
        // The nearer in time the better.
        off += (end - time).abs() * 0.4;
        if off >= error {
            continue;
        }
        error = off;
        best = Some(tones.measured(start, end, dit));
    }
    best
}

/// How far a tone or gap may be from its proper length, in doublings.
const LOOSE: f64 = 0.6;

/// Finds the break between sentences that a letter read at about `time` belongs to. The model knows neither -...- nor
/// -....- and reads them as other letters.
pub fn find_break(time: f64, tones: &Tones) -> Option<Measured> {
    let near = |length: f64, dits: f64| (length / dits).log2().abs() < LOOSE;
    let marks = &tones.marks;
    for count in [6, 5] {
        for (first, own) in marks.windows(count).enumerate() {
            let (start, end) = (own[0].start, own[count - 1].end);
            let dit = (end - start) / (2 * count + 3) as f64;
            if !(0.02..=0.3).contains(&dit) {
                continue;
            }
            // A letter can be read late, but not after the next one has begun.
            let next = marks.get(first + count).map_or(f64::INFINITY, |m| m.start);
            let latest = (end + dit * 2.0).max((end + dit * 6.0).min(next - dit / 2.0));
            if time < start + dit * 2.0 || time > latest {
                continue;
            }
            let shaped = own.iter().enumerate().all(|(i, m)| {
                near((m.end - m.start) / dit, if i > 0 && i < count - 1 { 1.0 } else { 3.0 })
                    && (i == 0 || near((m.start - own[i - 1].end) / dit, 1.0))
            });
            let before = if first > 0 { start - marks[first - 1].end } else { 10.0 };
            if shaped && before > dit * 2.0 && next - end > dit * 2.0 {
                return Some(tones.measured(start, end, dit));
            }
        }
    }
    None
}

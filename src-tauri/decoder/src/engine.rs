//! Listens to sound as it arrives and says what was sent. A port of src/decoder/worker.ts, which has to give the same
//! results.

use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::models::{CLASSES, Letters, VOCABULARY};
use crate::signal::{BIN_HZ, Filters, Noise, RATE, STEP, Tone, find_tone, spectrogram, tone_bins};
use crate::speed::{LETTER_ENDS, find_pace, last_letter, median};
use crate::track::{Measured, Tones, Track, find_break, measure_letter};

pub type Error = Box<dyn std::error::Error + Send + Sync>;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Fast,
    Conversation,
    Accurate,
}

/// The longest silence or fade a signal can have before it counts as over.
const RECENT_SECONDS: f64 = 12.0;

struct Timing {
    /// Seconds of sound read at a time.
    window: f64,
    /// Characters this close to the end may still change: at least, at most, and in dits.
    settle: (f64, f64, f64),
    /// Unsure characters wait this long for more context.
    wait: f64,
    /// Sound older than this is not read again, because characters get cut off as they leave the window.
    oldest: f64,
    /// Seconds between readings.
    every: f64,
    /// Dits that must follow a letter before its reading can outlast later ones.
    context: f64,
}

impl Mode {
    fn timing(self) -> Timing {
        let fast = Timing { window: 12.0, settle: (1.0, 2.5, 12.0), wait: 5.0, oldest: 8.0, every: 0.5, context: 4.0 };
        match self {
            Mode::Fast => fast,
            // Waits a little longer than fast, for the time it takes to tell one station's pitch from another's.
            Mode::Conversation => Timing { settle: (2.0, 3.0, 20.0), every: 0.7, ..fast },
            Mode::Accurate => Timing {
                window: 24.0,
                settle: (6.0, 6.0, 0.0),
                wait: 10.0,
                oldest: 16.0,
                every: 1.0,
                context: f64::INFINITY,
            },
        }
    }
}

const SLOW_SECONDS: f64 = 1.5;
/// Until the speed is known.
const EVERY_AT_FIRST: f64 = 0.2;
/// The share of the time that may be spent decoding, for slow devices.
const LOAD: f64 = 0.6;
/// Dits after a tone at which to decode again, so a letter shows as soon as it ends.
const CHECKS: [f64; 2] = [2.0, 3.5];
const SURE: f64 = 0.65;
/// Speed readings to take the middle of, so an odd one does not show.
const STEADY: usize = 5;
/// The same character can move a little between runs.
const SHIFT_SECONDS: f64 = 0.12;
/// A run that took longer was held up, as when a computer sleeps, and says nothing about its speed.
const MOST_SECONDS: f64 = 3.0;
const LETTERS_SHOWN: usize = 12;
const RUNS_COUNTED: usize = 10;

#[derive(Clone, Debug, Deserialize)]
pub struct Settings {
    pub sensitivity: f64,
    pub noise: Reduction,
    pub hz: Option<f64>,
    pub within: f64,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Reduction {
    Off,
    Light,
    Strong,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { sensitivity: 5.0, noise: Reduction::Off, hz: None, within: 300.0 }
    }
}

impl Settings {
    fn reduction(&self) -> f64 {
        match self.noise {
            Reduction::Off => 0.0,
            Reduction::Light => 0.6,
            Reduction::Strong => 1.0,
        }
    }
    /// Below the middle setting, letters the model is unsure of are left out.
    fn min_sure(&self) -> f64 {
        (5.0 - self.sensitivity).max(0.0) * 0.2
    }
}

/// Decoded text, with a digit for how sure each character is.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Copy {
    pub text: String,
    pub sure: String,
}

impl Copy {
    pub(crate) fn add(&mut self, char: char, sure: f64) {
        self.text.push(char);
        self.sure.push(char::from(b'0' + (sure * 10.0).min(9.0) as u8));
    }
    pub fn append(&mut self, other: &Copy) {
        self.text += &other.text;
        self.sure += &other.sure;
    }
}

/// A letter for the conversation, as Letter in src/decoder/reader.ts.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Letter {
    pub char: char,
    pub utc: f64,
    pub gap: f64,
    pub hz: Option<f64>,
    pub level: Option<f64>,
    pub dit: Option<f64>,
    pub sure: Option<f64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Shown {
    pub char: char,
    pub sure: f64,
}

/// As DecoderStats in src/decoder/worker.ts.
#[derive(Clone, Debug, Serialize)]
pub struct Stats {
    pub hz: Option<f64>,
    pub wpm: Option<f64>,
    pub above: f64,
    pub needed: f64,
    pub level: f64,
    pub took: f64,
    pub rate: f64,
    pub settle: f64,
    pub letters: Vec<Shown>,
}

/// About the model.
#[derive(Clone, Debug, Serialize)]
pub struct Details {
    pub started: f64,
    pub window: f64,
    pub input: [usize; 2],
    /// Seconds a reading takes.
    pub took: f64,
    /// Whether this device can barely keep up.
    pub slow: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Message {
    /// `copy` is final, and `ago` is how many seconds of sound came after it. `pending` may still change.
    Result {
        copy: Copy,
        pending: Copy,
        hz: Option<f64>,
        wpm: Option<f64>,
        ago: f64,
    },
    /// Final letters for the conversation. A space takes the gap of the letter after it.
    Letters {
        letters: Vec<Letter>,
    },
    Stats {
        stats: Stats,
    },
}

/// The models, as ONNX files.
pub struct Files<'a> {
    pub small: &'a [u8],
    pub full: &'a [u8],
}

#[derive(Clone, Copy, PartialEq)]
struct Character {
    char: char,
    time: f64,
    /// The model's confidence, 0–1.
    sure: f64,
    /// Seconds of sound heard after it.
    after: f64,
}

pub struct Decoder {
    mode: Mode,
    model: Letters,
    filters: Filters,
    settings: Settings,
    pub details: Details,
    /// Off in tests, so that they do not depend on how fast the computer is.
    pub timed: bool,
    audio: Vec<f32>,
    /// Samples heard in total.
    heard: usize,
    decoded_at: usize,
    /// Time up to which characters are final.
    settled: f64,
    /// Characters shown but not final.
    waiting: Copy,
    /// The last run's readings, timed from the start of listening.
    earlier: Vec<Character>,
    /// The latest speed readings, one per run.
    speeds: Vec<f64>,
    /// The pitch of the last run.
    pitch: Option<f64>,
    /// Seconds the last run took.
    took: f64,
    /// The last final character, to tell whether a word ended after it.
    last: Option<Character>,
    /// The latest final characters.
    finals: Vec<Character>,
    /// When the latest runs began, in seconds of sound.
    runs: Vec<f64>,
    tone: Option<Tone>,
    /// When the last letter that could be measured ended, in seconds of sound.
    last_end: Option<f64>,
    /// When the last break between sentences ended, in seconds of sound.
    break_end: f64,
}

fn seconds(samples: usize) -> f64 {
    samples as f64 / RATE as f64
}

/// Best class per step, with repeats merged.
fn characters(scores: &[f32]) -> Vec<Character> {
    let mut result: Vec<Character> = Vec::new();
    let blank = CLASSES - 1;
    let mut previous = blank;
    for (t, step) in scores.chunks_exact(CLASSES).enumerate() {
        let best = (1..CLASSES).fold(0, |best, c| if step[c] > step[best] { c } else { best });
        if best != blank {
            let sure = 1.0 / step.iter().map(|&x| (x as f64 - step[best] as f64).exp()).sum::<f64>();
            if best != previous {
                let char = char::from(VOCABULARY[best]);
                result.push(Character { char, time: t as f64 * STEP, sure, after: 0.0 });
            } else if let Some(last) = result.last_mut() {
                last.sure = last.sure.max(sure);
            }
        }
        previous = best;
    }
    result
}

fn keep_last<T>(values: &mut Vec<T>, most: usize) {
    values.drain(..values.len().saturating_sub(most));
}

impl Decoder {
    pub fn new(mode: Mode, files: &Files) -> Result<Self, Error> {
        let starting = Instant::now();
        let filters = Filters::default();
        let window = mode.timing().window;
        let audio = vec![0f32; (window * RATE as f64) as usize];
        let wide = mode == Mode::Accurate;
        let try_out = |filters: &Filters| spectrogram(&audio, |_| 48, 0.0, wide, filters);
        let (data, dims) = try_out(&filters);
        let model = Letters::new(if wide { files.full } else { files.small }, dims)?;
        // The first run is slower, and shows how fast this device is.
        model.read(&data)?;
        let began = Instant::now();
        let bins = tone_bins(&audio, &filters);
        find_tone(&bins, 5.0, None);
        model.read(&try_out(&filters).0)?;
        let took = began.elapsed().as_secs_f64();
        let details =
            Details { started: starting.elapsed().as_secs_f64(), window, input: dims, took, slow: took > SLOW_SECONDS };
        Ok(Decoder {
            mode,
            model,
            filters,
            settings: Settings::default(),
            details,
            timed: true,
            audio,
            heard: 0,
            decoded_at: 0,
            settled: 0.0,
            waiting: Copy::default(),
            earlier: Vec::new(),
            speeds: Vec::new(),
            pitch: None,
            took,
            last: None,
            finals: Vec::new(),
            runs: Vec::new(),
            tone: None,
            last_end: None,
            break_end: -1.0,
        })
    }

    pub fn set(&mut self, settings: Settings) -> Vec<Message> {
        // Readings at another pitch belong to another signal.
        let moved = settings.hz != self.settings.hz;
        self.settings = settings;
        if !moved {
            return Vec::new();
        }
        self.earlier.clear();
        self.speeds.clear();
        self.waiting = Copy::default();
        self.last = None;
        if self.heard == 0 {
            return Vec::new();
        }
        let copy = Copy { text: " ".into(), sure: "9".into() };
        vec![Message::Result { copy, pending: Copy::default(), hz: None, wpm: None, ago: 0.0 }]
    }

    /// Takes in sound at 9600 samples a second.
    pub fn push(&mut self, samples: &[f32]) {
        let length = self.audio.len();
        let new = &samples[samples.len().saturating_sub(length)..];
        self.audio.copy_within(new.len().., 0);
        self.audio[length - new.len()..].copy_from_slice(new);
        self.heard += samples.len();
    }

    /// Reads the sound if it is time to. `now` is in milliseconds since 1970.
    pub fn tick(&mut self, now: f64) -> Result<Vec<Message>, Error> {
        let since = seconds(self.heard - self.decoded_at);
        let every = if self.speeds.len() < 2 { EVERY_AT_FIRST } else { self.mode.timing().every };
        let due = since >= every || (self.mode == Mode::Fast && self.letter_ended(since));
        if !due || (self.timed && since < self.took / LOAD) {
            return Ok(Vec::new());
        }
        self.decoded_at = self.heard;
        self.runs.push(seconds(self.heard));
        keep_last(&mut self.runs, RUNS_COUNTED);
        let began = Instant::now();
        let mut messages = Vec::new();
        let result = self.run(now, &mut messages);
        self.took = began.elapsed().as_secs_f64().min(MOST_SECONDS);
        result?;
        messages.push(Message::Stats { stats: self.stats() });
        Ok(messages)
    }

    /// Listening has stopped. Gives the letters that were not final yet.
    pub fn end(&mut self, now: f64) -> Vec<Message> {
        let mut messages = Vec::new();
        if self.mode == Mode::Conversation && self.pitch.is_some() {
            let left: Vec<Character> = self.earlier.iter().copied().filter(|c| c.time > self.settled).collect();
            let bins = tone_bins(&self.audio, &self.filters);
            let track = Track::new(&bins, self.near());
            let noise = Noise::new(&bins, |s| track.at(s));
            let audio = std::mem::take(&mut self.audio);
            let start = seconds(self.heard) - self.details.window;
            self.hear(
                &left,
                start,
                &Tones::new(&audio, &track),
                &noise,
                now - seconds(self.heard) * 1000.0,
                &mut messages,
            );
            self.audio = audio;
        }
        self.pitch = None;
        self.last_end = None;
        self.break_end = -1.0;
        self.audio.fill(0.0);
        self.heard = 0;
        self.decoded_at = 0;
        self.settled = 0.0;
        self.waiting = Copy::default();
        self.earlier.clear();
        self.speeds.clear();
        self.last = None;
        self.finals.clear();
        self.runs.clear();
        messages
    }

    /// Stations are heard at slightly different pitches, so a chosen one covers those around it.
    fn near(&self) -> Option<(f64, f64)> {
        self.settings.hz.map(|hz| (hz, self.settings.within))
    }

    /// Needs two readings before it shows anything.
    fn steady_speed(&self) -> Option<f64> {
        (self.speeds.len() >= 2).then(|| median(self.speeds.iter().copied()).round())
    }

    /// Whether a letter has ended, or its reading is worth another look, since the last run.
    fn letter_ended(&self, since: f64) -> bool {
        let (Some(wpm), Some(pitch)) = (self.steady_speed(), self.pitch) else {
            return false;
        };
        let dit = 1.2 / wpm;
        let last = last_letter(&self.audio, pitch, dit);
        // The next letter may already have begun.
        (last.quiet < LETTER_ENDS * dit && since > last.age + dit)
            || CHECKS.iter().any(|dits| last.quiet >= dits * dit && last.quiet - since < dits * dit)
    }

    fn settle_seconds(&self) -> f64 {
        let (min, max, dits) = self.mode.timing().settle;
        self.steady_speed().map_or(max, |wpm| (dits * 1.2 / wpm).max(min).min(max))
    }

    fn stats(&self) -> Stats {
        let recent = &self.audio[self.audio.len() - RATE / 2..];
        let loudness = (recent.iter().map(|&x| (x as f64).powi(2)).sum::<f64>() / recent.len() as f64).sqrt();
        let pending = self.earlier.iter().filter(|c| self.pitch.is_some() && c.time > self.settled);
        let mut letters: Vec<Shown> = self
            .finals
            .iter()
            .chain(pending)
            .filter(|c| c.char != ' ')
            .map(|c| Shown { char: c.char, sure: c.sure })
            .collect();
        keep_last(&mut letters, LETTERS_SHOWN);
        let rate = match self.runs[..] {
            [first, .., last] => (self.runs.len() - 1) as f64 / (last - first),
            _ => 0.0,
        };
        Stats {
            hz: self.pitch,
            wpm: self.steady_speed(),
            above: self.tone.map_or(0.0, |t| t.above),
            needed: self.tone.map_or(0.0, |t| t.needed),
            level: 20.0 * loudness.max(1e-5).log10(),
            took: self.took * 1000.0,
            rate,
            settle: self.settle_seconds(),
            letters,
        }
    }

    fn finish(&mut self, letters: impl IntoIterator<Item = Character>) {
        self.finals.extend(letters);
        keep_last(&mut self.finals, LETTERS_SHOWN * 2);
    }

    fn run(&mut self, clock: f64, messages: &mut Vec<Message>) -> Result<(), Error> {
        let Timing { window, wait, oldest, context, .. } = self.mode.timing();
        let now = seconds(self.heard);
        let input = self.audio.clone();
        let recent = &input[input.len() - (RECENT_SECONDS * RATE as f64) as usize..];
        self.settled = self.settled.max(now - oldest);
        let epoch = clock - now * 1000.0;
        let sensitivity = self.settings.sensitivity;
        let bins = tone_bins(recent, &self.filters);
        // In a conversation the window is as long as the part searched for a tone, so one look serves both.
        let followed = (self.mode == Mode::Conversation).then(|| {
            let track = Track::new(&bins, self.near());
            let noise = Noise::new(&bins, |s| track.at(s));
            (track, noise)
        });
        let tone = match &followed {
            Some((track, _)) => {
                let at = track.at(window) as f64 * BIN_HZ;
                let tone = find_tone(&bins, sensitivity, self.settings.hz.map(|_| at));
                Tone { hz: tone.hz.map(|_| at), ..tone }
            }
            None => find_tone(&bins, sensitivity, self.settings.hz),
        };
        self.tone = Some(tone);
        self.pitch = tone.hz;
        let Some(hz) = tone.hz else {
            // The signal has ended, so nothing more will change what was left.
            let rest = std::mem::take(&mut self.waiting);
            let ago = now - self.earlier.last().map_or(now, |c| c.time);
            self.speeds.clear();
            let ended = !rest.text.is_empty();
            messages.push(Message::Result { copy: rest, pending: Copy::default(), hz: None, wpm: None, ago });
            if ended {
                let left: Vec<Character> = self.earlier.iter().copied().filter(|c| c.time > self.settled).collect();
                if let Some((track, noise)) = &followed {
                    let own: Vec<Character> = left.iter().copied().filter(|c| c.time <= now).collect();
                    self.hear(&own, now - window, &Tones::new(&input, track), noise, epoch, messages);
                }
                self.finish(left);
                self.settled = now;
            }
            return Ok(());
        };
        let fixed = (hz / BIN_HZ).round() as usize;
        let center = |s: f64| followed.as_ref().map_or(fixed, |(track, _)| track.at(s));
        let wide = self.mode == Mode::Accurate;
        let (data, _) = spectrogram(&input, center, self.settings.reduction(), wide, &self.filters);
        let output = self.model.read(&data)?;
        // Each station has its own speed, so only the one now sending counts.
        let moved = followed.as_ref().and_then(|(track, _)| track.moved).unwrap_or(0.0);
        let mut pace = find_pace(&recent[(moved * RATE as f64) as usize..], hz);
        if let Some(pace) = &mut pace {
            pace.word_gaps.iter_mut().for_each(|g| *g += moved);
            self.speeds.push(pace.wpm);
            keep_last(&mut self.speeds, STEADY);
        }
        let settle = self.settle_seconds();
        let start = now - window;
        let recent_start = now - RECENT_SECONDS;
        let mut copy = Copy::default();
        let mut pending = Copy::default();
        let mut settling: Vec<Character> = Vec::new();
        let mut holding = false;
        let mut readings: Vec<Character> = Vec::new();
        let wpm = self.steady_speed();
        let dit = wpm.map(|wpm| 1.2 / wpm);
        // A letter still being sent would show as a wrong one.
        let unfinished = dit
            .map(|dit| (dit, last_letter(recent, hz, dit)))
            .filter(|(dit, last)| last.quiet < LETTER_ENDS * dit * 0.9)
            .map_or(f64::INFINITY, |(_, last)| now - last.age);
        let mut previous = self.last;
        // Whether that one is final, so it was not read in this run.
        let mut from_before = true;
        let from = self.settled;
        for read in characters(&output) {
            let at = start + read.time;
            if at <= from + SHIFT_SECONDS {
                continue;
            }
            // The letters of a prosign come almost at once, so they become final together.
            let joined = !from_before && previous.is_some_and(|p| at - p.time <= SHIFT_SECONDS);
            // Keep the surest reading, since each one gets worse as the signal leaves the window.
            let near: Vec<&Character> = self.earlier.iter().filter(|c| (c.time - at).abs() <= SHIFT_SECONDS).collect();
            let before = near
                .iter()
                .find(|c| c.char == read.char)
                .or(if near.len() == 1 && !joined { near.first() } else { None })
                .filter(|b| b.sure > read.sure && b.after >= context * dit.unwrap_or(0.1));
            if at >= unfinished {
                break;
            }
            let (char, sure, after) = before.map_or((read.char, read.sure, now - at), |b| (b.char, b.sure, b.after));
            let found = Character { char, sure, time: at, after };
            readings.push(found);
            // The model sometimes misses the space between words, mostly in fast Morse.
            let gap = previous.is_some_and(|p| {
                let between = |g: &f64| recent_start + g > p.time && recent_start + g < at;
                p.char != ' ' && char != ' ' && pace.as_ref().is_some_and(|p| p.word_gaps.iter().any(between))
            });
            previous = Some(found);
            from_before = false;
            let show = |to: &mut Copy| {
                if gap {
                    to.add(' ', sure);
                }
                to.add(char, sure);
            };
            // Once one character has to wait, so do those after it.
            if !holding && (joined || now - at >= if sure >= SURE { settle } else { wait }) {
                if sure >= self.settings.min_sure() {
                    show(&mut copy);
                    if gap {
                        settling.push(Character { char: ' ', ..found });
                    }
                    settling.push(found);
                }
                self.settled = at;
                self.last = Some(found);
                from_before = true;
                self.finals.push(found);
            } else {
                holding = true;
                if sure >= self.settings.min_sure() {
                    show(&mut pending);
                }
            }
        }
        keep_last(&mut self.finals, LETTERS_SHOWN * 2);
        self.waiting = pending.clone();
        self.earlier = readings;
        messages.push(Message::Result { copy, pending, hz: Some(hz), wpm, ago: now - self.settled });
        if let Some((track, noise)) = &followed
            && !settling.is_empty()
        {
            self.hear(&settling, start, &Tones::new(&input, track), noise, epoch, messages);
        }
        Ok(())
    }

    /// Measures final letters for the conversation.
    fn hear(
        &mut self,
        letters: &[Character],
        start: f64,
        tones: &Tones,
        noise: &Noise,
        epoch: f64,
        messages: &mut Vec<Message>,
    ) {
        let mut all = Vec::new();
        let utc = |time: f64| epoch + time * 1000.0;
        let space = |all: &mut Vec<Letter>, time: f64| {
            all.push(Letter { char: ' ', utc: utc(time), gap: 0.2, hz: None, level: None, dit: None, sure: None })
        };
        let add = |all: &mut Vec<Letter>, char: char, time: f64, gap: f64, found: Option<Measured>, sure: f64| {
            all.push(Letter {
                char,
                utc: utc(time).round(),
                gap: gap.max(0.02),
                hz: found.map(|f| f.hz),
                level: found.map(|f| f.level - noise.at((f.start + f.end) / 2.0)),
                dit: found.map(|f| f.dit),
                sure: Some(sure),
            })
        };
        for &Character { char, time, sure, .. } in letters {
            if char == ' ' {
                space(&mut all, time);
                continue;
            }
            if let Some(pause) = find_break(time - start, tones) {
                let end = start + pause.end;
                // It can be read as several letters.
                if (end - self.break_end).abs() < pause.dit * 4.0 {
                    continue;
                }
                let gap = self.last_end.map_or(10.0, |last| start + pause.start - last);
                space(&mut all, time);
                add(&mut all, 'B', time, gap, Some(pause), 1.0);
                add(&mut all, 'T', time, pause.dit, Some(pause), 1.0);
                space(&mut all, time);
                self.break_end = end;
                self.last_end = Some(end);
                continue;
            }
            let found = measure_letter(char, time - start, tones);
            // Without its tones, a letter's own length is not known, so the gap is a guess.
            let gap = match (found, self.last_end) {
                (Some(_), None) => 10.0,
                (Some(f), Some(last)) => start + f.start - last,
                (None, last) => ((time - last.unwrap_or(-10.0)) * 0.5).min(10.0),
            };
            self.last_end = Some(found.map_or(time, |f| start + f.end));
            add(&mut all, char, time, gap, found, sure);
        }
        if !all.is_empty() {
            messages.push(Message::Letters { letters: all });
        }
    }
}

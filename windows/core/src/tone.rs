//! Plays Morse: tones at set times, and tones that follow a key.

use std::f64::consts::TAU;
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Error, ErrorKind, FromSample, SampleFormat, SizedSample, Stream, StreamConfig};
use serde::Deserialize;

/// How long a tone takes to rise and fall in seconds, so that it doesn't click.
const RAMP: f64 = 0.005;
/// Silence before the speaker closes, so that quick replays start at once.
const IDLE: Duration = Duration::from_secs(2);
/// The samples a second when there is no speaker.
const QUIET: f64 = 48_000.0;

#[derive(Clone, Copy, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Clean,
    Chirp,
    Drift,
    Hum,
    Buzzer,
    Spark,
}

/// As the filters of web browsers, so that the tones are those of the website.
struct Filter {
    b: [f64; 3],
    a: [f64; 2],
    x: [f64; 2],
    y: [f64; 2],
}

impl Filter {
    fn new(band: bool, hz: f64, q: f64, rate: f64) -> Self {
        let w = TAU * hz.min(rate * 0.45) / rate;
        let alpha = w.sin() / (2.0 * if band { q } else { 10f64.powf(q / 20.0) });
        let scale = 1.0 + alpha;
        let b = if band { [alpha, 0.0, -alpha] } else { [(1.0 - w.cos()) / 2.0, 1.0 - w.cos(), (1.0 - w.cos()) / 2.0] };
        Filter { b: b.map(|x| x / scale), a: [-2.0 * w.cos() / scale, (1.0 - alpha) / scale], x: [0.0; 2], y: [0.0; 2] }
    }

    fn next(&mut self, x: f64) -> f64 {
        let y = self.b[0] * x + self.b[1] * self.x[0] + self.b[2] * self.x[1]
            - self.a[0] * self.y[0]
            - self.a[1] * self.y[1];
        self.x = [x, self.x[0]];
        self.y = [y, self.y[0]];
        y
    }
}

#[derive(Clone, Copy, Deserialize, Debug)]
pub struct Span {
    from: f64,
    to: f64,
}

/// A keyed tone. With `spans` it is on at set times and ends by itself. Without them it follows a key until it is cut.
#[derive(Clone, Deserialize)]
pub struct Plan {
    kind: Kind,
    pitch: f64,
    level: f64,
    spans: Option<Vec<Span>>,
}

struct Voice {
    id: u64,
    plan: Plan,
    down: bool,
    /// On until this second, whether or not it is held down.
    until: f64,
    cut: bool,
    /// Seconds since it began.
    at: f64,
    span: usize,
    phase: f64,
    on_for: f64,
    /// Loudness now, and what is left of it while it is cut off, 0 to 1.
    gain: f64,
    left: f64,
    filters: Option<(f64, Filter, Filter)>,
    noise: u32,
}

fn saw(turns: f64) -> f64 {
    2.0 * (turns - (turns + 0.5).floor())
}

impl Voice {
    fn new(id: u64, plan: Plan) -> Self {
        Voice {
            id,
            plan,
            down: false,
            until: 0.0,
            cut: false,
            at: 0.0,
            span: 0,
            phase: 0.0,
            on_for: 0.0,
            gain: 0.0,
            left: 1.0,
            filters: None,
            noise: 1,
        }
    }

    fn ended(&self) -> bool {
        if self.cut { self.left <= 0.0 } else { self.plan.spans.as_ref().is_some_and(|x| self.span >= x.len()) }
    }

    fn hz(&self, now: f64) -> f64 {
        self.plan.pitch
            * match self.plan.kind {
                Kind::Chirp => 1.12f64.powf((1.0 - self.on_for / 0.07).max(0.0)),
                Kind::Drift => 1.0 + 0.025 * (TAU * 0.45 * now).sin() + 0.005 * (TAU * 5.3 * now).sin(),
                _ => 1.0,
            }
    }

    /// From -1 to 1.
    fn hiss(&mut self) -> f64 {
        self.noise ^= self.noise << 13;
        self.noise ^= self.noise >> 17;
        self.noise ^= self.noise << 5;
        self.noise as f64 / u32::MAX as f64 * 2.0 - 1.0
    }

    /// Harsh tones are turned down, because they sound louder than a pure one.
    fn wave(&mut self, now: f64, rate: f64) -> f64 {
        let (kind, pitch, phase) = (self.plan.kind, self.plan.pitch, self.phase);
        let pure = (TAU * phase).sin();
        match kind {
            Kind::Clean | Kind::Chirp | Kind::Drift => return pure,
            Kind::Hum => return pure * (0.6 + 0.4 * saw(100.0 * now)),
            Kind::Buzzer | Kind::Spark => {}
        }
        let noise = self.hiss();
        if self.filters.as_ref().is_none_or(|x| x.0 != rate) {
            let low = Filter::new(false, pitch * if kind == Kind::Spark { 5.0 } else { 4.0 }, 0.7, rate);
            self.filters = Some((rate, low, Filter::new(true, pitch * 3.0, 0.8, rate)));
        }
        let Some((_, low, high)) = &mut self.filters else { return 0.0 };
        if kind == Kind::Buzzer {
            return low.next(if phase < 0.5 { 1.0 } else { -1.0 }) * 0.4;
        }
        // The hiss crackles in time with the tone, as each spark fires.
        let saw = saw(phase);
        0.55 * (low.next(saw) + high.next(noise) * (0.3 + 0.5 * saw))
    }

    fn next(&mut self, rate: f64) -> f64 {
        let now = self.at;
        self.at += 1.0 / rate;
        let on = match &self.plan.spans {
            None => self.down || now < self.until - RAMP,
            // Falls before the end, so that the silence after it has its full length.
            Some(spans) => {
                let span = spans[self.span];
                if now >= span.to {
                    self.span += 1;
                }
                now >= span.from && now < span.to - RAMP
            }
        };
        let step = 1.0 / (RAMP * rate);
        self.gain = (self.gain + if on { step } else { -step }).clamp(0.0, 1.0);
        if self.cut {
            self.left -= step;
        }
        if on {
            self.on_for += 1.0 / rate;
        } else if self.gain == 0.0 {
            self.on_for = 0.0;
        }
        self.phase = (self.phase + self.hz(now) / rate).fract();
        if self.gain == 0.0 {
            return 0.0;
        }
        self.wave(now, rate) * self.gain * self.plan.level * self.left.max(0.0)
    }
}

#[derive(Default)]
struct Mixer {
    voices: Vec<Voice>,
    /// Whether a thread takes care of the speaker.
    running: bool,
    /// When there last was something to play.
    busy: Option<Instant>,
    ids: u64,
}

impl Mixer {
    fn next(&mut self, rate: f64) -> f64 {
        self.voices.iter_mut().filter(|x| !x.ended()).map(|x| x.next(rate)).sum()
    }

    /// To be called now and then, as `next` must be quick.
    fn tidy(&mut self) {
        if !self.voices.is_empty() {
            self.busy = Some(Instant::now());
        }
        self.voices.retain(|x| !x.ended());
    }
}

static MIXER: Mutex<Mixer> = Mutex::new(Mixer { voices: Vec::new(), running: false, busy: None, ids: 0 });

fn mixer() -> MutexGuard<'static, Mixer> {
    MIXER.lock().unwrap_or_else(|e| e.into_inner())
}

fn build<T>(device: &cpal::Device, config: StreamConfig, lost: Arc<dyn Fn() + Send + Sync>) -> Result<Stream, Error>
where
    T: SizedSample + FromSample<f32>,
{
    let channels = config.channels as usize;
    let rate = config.sample_rate as f64;
    device.build_output_stream::<T, _, _>(
        config,
        move |data, _| {
            let mut mixer = mixer();
            for frame in data.chunks_exact_mut(channels) {
                frame.fill(T::from_sample_(mixer.next(rate) as f32));
            }
        },
        move |e| {
            if matches!(e.kind(), ErrorKind::DeviceNotAvailable | ErrorKind::StreamInvalidated) {
                lost();
            }
        },
        None,
    )
}

fn open(lost: Arc<dyn Fn() + Send + Sync>) -> Option<Stream> {
    let device = cpal::default_host().default_output_device()?;
    let config = device.default_output_config().ok()?;
    let (format, config) = (config.sample_format(), config.config());
    let stream = match format {
        SampleFormat::I16 => build::<i16>(&device, config, lost),
        SampleFormat::I24 => build::<cpal::I24>(&device, config, lost),
        SampleFormat::I32 => build::<i32>(&device, config, lost),
        SampleFormat::F32 => build::<f32>(&device, config, lost),
        SampleFormat::F64 => build::<f64>(&device, config, lost),
        _ => return None,
    };
    let stream = stream.ok()?;
    stream.play().ok()?;
    Some(stream)
}

/// Keeps the speaker open for as long as there is something to play.
fn run() {
    let (send, lost) = channel();
    let send = Mutex::new(send);
    let tell: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
        let _ = send.lock().unwrap_or_else(|e| e.into_inner()).send(());
    });
    let mut stream = open(tell.clone());
    let (mut began, mut played) = (Instant::now(), 0u64);
    loop {
        // Another speaker may have been chosen or connected.
        if lost.recv_timeout(Duration::from_millis(5)) != Err(RecvTimeoutError::Timeout) {
            drop(stream.take());
            stream = open(tell.clone());
            (began, played) = (Instant::now(), 0);
        }
        let mut mixer = mixer();
        if stream.is_none() {
            // Without a speaker, whatever waits for the end still goes on.
            let due = (began.elapsed().as_secs_f64() * QUIET) as u64;
            for _ in played..due {
                mixer.next(QUIET);
            }
            played = due;
        }
        mixer.tidy();
        if mixer.voices.is_empty() && mixer.busy.is_none_or(|x| x.elapsed() > IDLE) {
            mixer.running = false;
            return;
        }
    }
}

/// Starts them together, and returns the number of the first. The others count up from it.
pub fn play(plans: Vec<Plan>) -> u64 {
    let mut mixer = mixer();
    let first = mixer.ids + 1;
    for plan in plans {
        mixer.ids += 1;
        let id = mixer.ids;
        mixer.voices.push(Voice::new(id, plan));
    }
    mixer.busy = Some(Instant::now());
    if !mixer.running {
        mixer.running = true;
        thread::spawn(run);
    }
    first
}

fn with(id: u64, change: impl FnOnce(&mut Voice)) {
    if let Some(voice) = mixer().voices.iter_mut().find(|x| x.id == id) {
        change(voice);
    }
}

pub fn down(id: u64, on: bool) {
    with(id, |x| x.down = on);
}

/// Sounds for a set time, which is exact however late the next one is asked for.
pub fn pulse(id: u64, seconds: f64) {
    with(id, |x| x.until = x.at + seconds);
}

/// Fades out at once.
pub fn cut(id: u64) {
    with(id, |x| x.cut = true);
}

pub fn playing(id: u64) -> bool {
    mixer().voices.iter().any(|x| x.id == id && !x.ended())
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f64 = 48_000.0;

    fn sound(voice: &mut Voice, seconds: f64) -> Vec<f64> {
        (0..(seconds * RATE) as usize).map(|_| if voice.ended() { 0.0 } else { voice.next(RATE) }).collect()
    }

    #[test]
    fn tones_sound_when_they_should() {
        for kind in [Kind::Clean, Kind::Chirp, Kind::Drift, Kind::Hum, Kind::Buzzer, Kind::Spark] {
            let spans = Some(vec![Span { from: 0.1, to: 0.3 }]);
            let mut voice = Voice::new(1, Plan { kind, pitch: 600.0, level: 0.4, spans });
            let out = sound(&mut voice, 0.4);
            assert!(voice.ended());
            assert!(out[..4799].iter().chain(&out[14400..]).all(|&x| x == 0.0), "{kind:?}");
            let loud = out[6000..13000].iter().fold(0f64, |a, x| a.max(x.abs()));
            assert!((0.1..0.6).contains(&loud), "{kind:?} {loud}");
            // It starts softly, without a click.
            assert!(out[4801].abs() < 0.01, "{kind:?}");
        }
    }

    #[test]
    fn a_held_tone_ends_when_it_is_cut() {
        let mut voice = Voice::new(1, Plan { kind: Kind::Clean, pitch: 600.0, level: 0.4, spans: None });
        voice.down = true;
        assert!(sound(&mut voice, 0.01).iter().any(|x| x.abs() > 0.1));
        voice.cut = true;
        sound(&mut voice, 0.01);
        assert!(voice.ended());
    }

    /// Also where there is no speaker.
    #[test]
    fn playing_ends_by_itself() {
        let plan = |to| Plan { kind: Kind::Clean, pitch: 600.0, level: 0.0, spans: Some(vec![Span { from: 0.0, to }]) };
        let first = play(vec![plan(0.1), plan(0.3)]);
        assert!(playing(first) && playing(first + 1));
        thread::sleep(Duration::from_millis(900));
        assert!(!playing(first) && !playing(first + 1));
    }
}

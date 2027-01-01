//! Opens microphones, sound cards, what the computer plays, and recordings for trying things out.

use std::str::FromStr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, DeviceId, Error, ErrorKind, FromSample, SampleFormat, SizedSample, Stream, StreamConfig};
use fieldcopy_decoder::Session;
use serde::Serialize;

/// The input that is what the computer plays.
pub const SHARED: &str = "shared";
/// Comes before the path of a WAV file.
const FILE: &str = "file:";
/// Without sound for this long, there is silence.
const GAP: Duration = Duration::from_millis(150);

#[derive(Serialize)]
pub struct Input {
    id: String,
    name: String,
}

/// Where sound goes.
pub struct Ear {
    session: Arc<Session>,
    lost: AtomicBool,
    /// When sound last came, and at what rate.
    last: Mutex<(Instant, u32)>,
    /// What came since it was last taken, as the decoder gets it, while it is recorded.
    kept: Mutex<Option<Vec<i16>>>,
}

impl Ear {
    pub fn new(session: Arc<Session>) -> Self {
        Ear {
            session,
            lost: AtomicBool::new(false),
            last: Mutex::new((Instant::now(), 48_000)),
            kept: Mutex::new(None),
        }
    }

    pub fn reset(&self) {
        self.lost.store(false, Ordering::Relaxed);
        self.last.lock().unwrap_or_else(|e| e.into_inner()).0 = Instant::now();
    }

    pub fn lost(&self) -> bool {
        self.lost.load(Ordering::Relaxed)
    }

    fn hear(&self, samples: impl Iterator<Item = f32>, rate: u32) {
        *self.last.lock().unwrap_or_else(|e| e.into_inner()) = (Instant::now(), rate);
        let sound = self.session.hear(samples, rate);
        if let Some(kept) = self.kept.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            kept.extend(sound.iter().map(|x| (x * 32768.0).round() as i16));
        }
    }

    pub fn keep(&self, on: bool) {
        *self.kept.lock().unwrap_or_else(|e| e.into_inner()) = on.then(Vec::new);
    }

    /// Takes what was kept, at most so many samples.
    pub fn take(&self, most: usize) -> Vec<i16> {
        let mut kept = self.kept.lock().unwrap_or_else(|e| e.into_inner());
        kept.as_mut().map_or(vec![], |kept| kept.drain(..most.min(kept.len())).collect())
    }

    /// Makes up for silence that never arrived.
    pub fn fill(&self) {
        let (at, rate) = *self.last.lock().unwrap_or_else(|e| e.into_inner());
        if at.elapsed() >= GAP {
            self.hear((0..(at.elapsed().as_secs_f64() * rate as f64) as usize).map(|_| 0.0), rate);
        }
    }
}

pub fn inputs() -> Vec<Input> {
    let devices = cpal::default_host().input_devices().into_iter().flatten();
    let input = |device: Device| {
        Some(Input { id: device.id().ok()?.to_string(), name: device.description().ok()?.to_string() })
    };
    devices.filter_map(input).collect()
}

fn find(input: &str) -> Option<Device> {
    let host = cpal::default_host();
    // Windows gives what an output plays when it is opened as an input.
    if input == SHARED {
        return host.default_output_device();
    }
    let chosen = DeviceId::from_str(input).ok().and_then(|id| host.device_by_id(&id));
    // Falls back if the chosen one is not connected.
    chosen.or_else(|| host.default_input_device())
}

fn build<T>(device: &Device, config: StreamConfig, ear: Arc<Ear>) -> Result<Stream, Error>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let channels = config.channels as usize;
    let rate = config.sample_rate;
    let ended = ear.clone();
    device.build_input_stream::<T, _, _>(
        config,
        move |data, _| {
            let mixed = data
                .chunks_exact(channels)
                .map(|frame| frame.iter().map(|&x| f32::from_sample_(x)).sum::<f32>() / channels as f32);
            ear.hear(mixed, rate);
        },
        move |e| {
            // Other errors pass by themselves.
            if matches!(e.kind(), ErrorKind::DeviceNotAvailable | ErrorKind::StreamInvalidated) {
                ended.lost.store(true, Ordering::Relaxed);
            }
        },
        None,
    )
}

fn start(input: &str, ear: Arc<Ear>) -> Result<Stream, &'static str> {
    let shared = input == SHARED;
    let device = find(input).ok_or(if shared { "noSound" } else { "missing" })?;
    let why = |e: Error| match e.kind() {
        ErrorKind::PermissionDenied => "denied",
        ErrorKind::DeviceNotAvailable => "missing",
        _ => "unsupported",
    };
    let config = if shared { device.default_output_config() } else { device.default_input_config() };
    let config = config.map_err(why)?;
    let (format, config) = (config.sample_format(), config.config());
    let stream = match format {
        SampleFormat::I16 => build::<i16>(&device, config, ear),
        SampleFormat::U8 => build::<u8>(&device, config, ear),
        SampleFormat::I24 => build::<cpal::I24>(&device, config, ear),
        SampleFormat::I32 => build::<i32>(&device, config, ear),
        SampleFormat::F32 => build::<f32>(&device, config, ear),
        SampleFormat::F64 => build::<f64>(&device, config, ear),
        _ => return Err("unsupported"),
    }
    .map_err(why)?;
    stream.play().map_err(why)?;
    Ok(stream)
}

/// The samples of a WAV file with one channel of 16 bits, and their rate.
fn read(path: &str) -> Option<(Vec<f32>, u32)> {
    let file = std::fs::read(path).ok()?;
    let rate = u32::from_le_bytes(file.get(24..28)?.try_into().ok()?);
    let sound = file.get(44..)?.chunks_exact(2).map(|x| i16::from_le_bytes([x[0], x[1]]) as f32 / 32768.0);
    Some((sound.collect(), rate))
}

/// Opens an input on a thread of its own, as not every system lets sound move to another. Dropping what it returns
/// closes it.
pub fn open(input: &str, ear: Arc<Ear>) -> Result<Sender<()>, &'static str> {
    let (close, closed) = channel::<()>();
    if let Some(path) = input.strip_prefix(FILE) {
        let (sound, rate) = read(path).ok_or("unsupported")?;
        thread::spawn(move || {
            let began = Instant::now();
            let mut at = 0;
            while closed.recv_timeout(Duration::from_millis(20)) == Err(RecvTimeoutError::Timeout) {
                let to = (began.elapsed().as_secs_f64() * rate as f64) as usize;
                ear.hear((at..to).map(|i| sound.get(i).copied().unwrap_or(0.0)), rate);
                at = to;
            }
        });
        return Ok(close);
    }
    let (ready, opened) = channel();
    let input = input.to_owned();
    thread::spawn(move || match start(&input, ear) {
        Ok(stream) => {
            let _ = ready.send(Ok(()));
            let _ = closed.recv();
            drop(stream);
        }
        Err(e) => drop(ready.send(Err(e))),
    });
    opened.recv().map_err(|_| "unsupported")??;
    Ok(close)
}

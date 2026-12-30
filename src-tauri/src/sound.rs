//! Opens microphones, sound cards and what the computer plays.

use std::str::FromStr;
use std::sync::Mutex;
use std::sync::mpsc::{Sender, channel};
use std::thread;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, DeviceId, Error, ErrorKind, FromSample, Host, SampleFormat, SizedSample, Stream, StreamConfig};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::listen::Order;
use fieldcopy_decoder::Resampler;

#[derive(Serialize)]
pub struct Input {
    id: String,
    name: String,
}

/// Dropping it closes the sound.
#[derive(Default)]
pub struct Open(Mutex<Option<Sender<()>>>);

fn host() -> Host {
    // Lists devices by their proper names, and can hear what the computer plays.
    #[cfg(target_os = "linux")]
    if let Ok(host) = cpal::host_from_id(cpal::HostId::PulseAudio) {
        return host;
    }
    cpal::default_host()
}

/// Linux offers what each output plays as another input.
const MONITOR: &str = ".monitor";

pub fn inputs(_: &AppHandle) -> Vec<Input> {
    let devices = host().input_devices().into_iter().flatten();
    devices
        .filter_map(|device| {
            let id = device.id().ok()?.to_string();
            let name = device.description().ok()?.to_string();
            (!id.ends_with(MONITOR)).then_some(Input { id, name })
        })
        .collect()
}

fn find(shared: bool, input: &str) -> Option<Device> {
    let host = host();
    let by_id = |id: &str| DeviceId::from_str(id).ok().and_then(|id| host.device_by_id(&id));
    if shared {
        let output = host.default_output_device()?;
        // Windows gives what an output plays when it is opened as an input.
        if cfg!(windows) {
            return Some(output);
        }
        return by_id(&format!("{}{MONITOR}", output.id().ok()?));
    }
    // Falls back if the chosen one is not connected.
    let chosen = if input.is_empty() { None } else { by_id(input) };
    chosen.or_else(|| host.default_input_device())
}

fn build<T>(device: &Device, config: StreamConfig, orders: Sender<Order>) -> Result<Stream, Error>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let channels = config.channels as usize;
    let mut resampler = Resampler::new(config.sample_rate);
    let ended = orders.clone();
    device.build_input_stream::<T, _, _>(
        config,
        move |data, _| {
            let mixed = data
                .chunks_exact(channels)
                .map(|frame| frame.iter().map(|&x| f32::from_sample_(x)).sum::<f32>() / channels as f32);
            let _ = orders.send(Order::Sound(resampler.convert(mixed)));
        },
        move |e| {
            // Other errors pass by themselves.
            if matches!(e.kind(), ErrorKind::DeviceNotAvailable | ErrorKind::StreamInvalidated) {
                let _ = ended.send(Order::Ended("missing"));
            }
        },
        None,
    )
}

fn start(shared: bool, input: &str, orders: Sender<Order>) -> Result<(Stream, u32), &'static str> {
    let device = find(shared, input).ok_or(if shared { "noSound" } else { "missing" })?;
    let why = |e: Error| match e.kind() {
        ErrorKind::PermissionDenied => "denied",
        ErrorKind::DeviceNotAvailable => "missing",
        _ => "unsupported",
    };
    let config = if shared && cfg!(windows) { device.default_output_config() } else { device.default_input_config() };
    let config = config.map_err(why)?;
    let (format, config) = (config.sample_format(), config.config());
    let rate = config.sample_rate;
    let stream = match format {
        SampleFormat::I16 => build::<i16>(&device, config, orders),
        SampleFormat::U8 => build::<u8>(&device, config, orders),
        SampleFormat::I24 => build::<cpal::I24>(&device, config, orders),
        SampleFormat::I32 => build::<i32>(&device, config, orders),
        SampleFormat::F32 => build::<f32>(&device, config, orders),
        SampleFormat::F64 => build::<f64>(&device, config, orders),
        _ => return Err("unsupported"),
    }
    .map_err(why)?;
    stream.play().map_err(why)?;
    Ok((stream, rate))
}

/// Opens the sound on a thread of its own, as not every system lets it move to another.
pub fn open(app: &AppHandle, shared: bool, input: &str, orders: Sender<Order>) -> Result<u32, &'static str> {
    let (close, closed) = channel::<()>();
    let (ready, opened) = channel();
    let input = input.to_owned();
    thread::spawn(move || match start(shared, &input, orders) {
        Ok((stream, rate)) => {
            let _ = ready.send(Ok(rate));
            let _ = closed.recv();
            drop(stream);
        }
        Err(e) => drop(ready.send(Err(e))),
    });
    let rate = opened.recv().map_err(|_| "unsupported")??;
    *app.state::<Open>().0.lock().unwrap_or_else(|e| e.into_inner()) = Some(close);
    Ok(rate)
}

pub fn close(app: &AppHandle) {
    app.state::<Open>().0.lock().unwrap_or_else(|e| e.into_inner()).take();
}

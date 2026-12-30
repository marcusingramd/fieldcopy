//! What the Android app calls: the decoder, a picture of the sound, and who said what.
//!
//! Sound arrives on one thread and is decoded on another, so that a slow reading never holds up the microphone.

mod picture;
mod talk;

use std::sync::{Mutex, MutexGuard};

use fieldcopy_decoder::{Decoder, Error, Files, Message, Mode, RATE, Resampler, Settings};
use jni::JNIEnv;
use jni::objects::{JClass, JFloatArray, JShortArray, JString};
use jni::sys::{jdouble, jint, jlong, jstring};

use picture::Picture;

const SMALL: &[u8] = include_bytes!("../../../src/decoder/letters.onnx");
const FULL: &[u8] = include_bytes!("../../../src/decoder/deepcw-full.onnx");
/// Sound that waits to be decoded at most, in case decoding falls far behind.
const WAITING: usize = 120 * RATE;

struct Heard {
    resampler: Resampler,
    rate: u32,
    waiting: Vec<f32>,
    picture: Picture,
}

pub struct Core {
    decoder: Mutex<Decoder>,
    heard: Mutex<Heard>,
}

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(|e| e.into_inner())
}

impl Core {
    pub fn new(mode: Mode) -> Result<Self, Error> {
        let decoder = Decoder::new(mode, &Files { small: SMALL, full: FULL })?;
        let heard = Heard { resampler: Resampler::new(48_000), rate: 48_000, waiting: vec![], picture: Picture::new() };
        Ok(Core { decoder: Mutex::new(decoder), heard: Mutex::new(heard) })
    }

    pub fn hear(&self, samples: impl Iterator<Item = f32>, rate: u32) {
        let mut heard = lock(&self.heard);
        if rate != heard.rate {
            heard.rate = rate;
            heard.resampler = Resampler::new(rate);
        }
        let sound = heard.resampler.convert(samples);
        heard.picture.add(&sound);
        heard.waiting.extend(sound);
        let extra = heard.waiting.len().saturating_sub(WAITING);
        heard.waiting.drain(..extra);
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
}

/// The value that Kotlin holds for a core.
fn core<'a>(handle: jlong) -> &'a Core {
    // SAFETY: Kotlin only passes what `open` returned, and not after `close`.
    unsafe { &*(handle as *const Core) }
}

fn text(env: &mut JNIEnv, value: &impl serde::Serialize) -> jstring {
    let json = serde_json::to_string(value).unwrap_or_default();
    env.new_string(json).map_or(std::ptr::null_mut(), |s| s.into_raw())
}

fn parse<T: serde::de::DeserializeOwned>(env: &mut JNIEnv, json: &JString) -> Option<T> {
    let json: String = env.get_string(json).ok()?.into();
    serde_json::from_str(&json).ok()
}

/// Prepares a mode, given its name in quotes. Returns 0 if that fails.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_open(mut env: JNIEnv, _: JClass, mode: JString) -> jlong {
    let core = parse(&mut env, &mode).and_then(|mode| Core::new(mode).ok());
    core.map_or(0, |core| Box::into_raw(Box::new(core)) as jlong)
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_close(_: JNIEnv, _: JClass, handle: jlong) {
    if handle != 0 {
        // SAFETY: as in `core`. Kotlin stops both threads first.
        drop(unsafe { Box::from_raw(handle as *mut Core) });
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_details(
    mut env: JNIEnv,
    _: JClass,
    handle: jlong,
) -> jstring {
    let details = lock(&core(handle).decoder).details.clone();
    text(&mut env, &details)
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_set(
    mut env: JNIEnv,
    _: JClass,
    handle: jlong,
    settings: JString,
) -> jstring {
    let Some(settings) = parse::<Settings>(&mut env, &settings) else { return std::ptr::null_mut() };
    let messages = lock(&core(handle).decoder).set(settings);
    text(&mut env, &messages)
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_hear(
    env: JNIEnv,
    _: JClass,
    handle: jlong,
    samples: JShortArray,
    count: jint,
    rate: jint,
) {
    let mut block = vec![0; count.max(0) as usize];
    if env.get_short_array_region(&samples, 0, &mut block).is_ok() {
        core(handle).hear(block.iter().map(|&x| x as f32 / 32768.0), rate as u32);
    }
}

/// Decodes what was heard. Returns null if that failed.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_tick(
    mut env: JNIEnv,
    _: JClass,
    handle: jlong,
    now: jdouble,
) -> jstring {
    match core(handle).tick(now) {
        Ok(messages) => text(&mut env, &messages),
        Err(_) => std::ptr::null_mut(),
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_end(
    mut env: JNIEnv,
    _: JClass,
    handle: jlong,
    now: jdouble,
) -> jstring {
    let messages = core(handle).end(now);
    text(&mut env, &messages)
}

/// Takes the columns of the picture since the last time, each with `Picture::ROWS` values, and returns how many.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_picture(
    env: JNIEnv,
    _: JClass,
    handle: jlong,
    out: JFloatArray,
) -> jint {
    let most = env.get_array_length(&out).unwrap_or(0) as usize / picture::ROWS;
    let columns = lock(&core(handle).heard).picture.take(most);
    match env.set_float_array_region(&out, 0, &columns) {
        Ok(()) => (columns.len() / picture::ROWS) as jint,
        Err(_) => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shows_a_tone_where_it_is() {
        let core = Core::new(Mode::Fast).unwrap();
        let tone = |i: usize| (2.0 * std::f64::consts::PI * 600.0 * i as f64 / 48_000.0).sin() as f32 * 0.3;
        core.hear((0..48_000).map(tone), 48_000);
        let columns = lock(&core.heard).picture.take(1000);
        assert!((55..=60).contains(&(columns.len() / picture::ROWS)));
        let last = &columns[columns.len() - picture::ROWS..];
        let loudest = (1..picture::ROWS).max_by(|&a, &b| last[a].total_cmp(&last[b])).unwrap();
        let hz = picture::LOWEST + (loudest - 1) as f64 * picture::STEP;
        assert!((hz - 600.0).abs() <= picture::STEP, "{hz} Hz");
        assert!((last[0] - -13.5).abs() < 0.5, "{} dB", last[0]);
        assert!(core.tick(0.0).is_ok());
    }
}

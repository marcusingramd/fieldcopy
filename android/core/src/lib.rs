//! What the Android app calls: the decoder, a picture of the sound, and who said what.

mod forecast;
mod talk;

use fieldcopy_decoder::{Files, ROWS, Session, Settings};
use jni::JNIEnv;
use jni::objects::{JClass, JFloatArray, JShortArray, JString};
use jni::sys::{jdouble, jint, jlong, jshortArray, jstring};

const SMALL: &[u8] = include_bytes!("../../../src/decoder/letters.onnx");
const FULL: &[u8] = include_bytes!("../../../src/decoder/deepcw-full.onnx");

/// The value that Kotlin holds for a core.
fn core<'a>(handle: jlong) -> &'a Session {
    // SAFETY: Kotlin only passes what `open` returned, and not after `close`.
    unsafe { &*(handle as *const Session) }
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
    let core = parse(&mut env, &mode).and_then(|mode| Session::new(mode, &Files { small: SMALL, full: FULL }).ok());
    core.map_or(0, |core| Box::into_raw(Box::new(core)) as jlong)
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_close(_: JNIEnv, _: JClass, handle: jlong) {
    if handle != 0 {
        // SAFETY: as in `core`. Kotlin stops both threads first.
        drop(unsafe { Box::from_raw(handle as *mut Session) });
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_details(
    mut env: JNIEnv,
    _: JClass,
    handle: jlong,
) -> jstring {
    let details = core(handle).details();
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
    let messages = core(handle).set(settings);
    text(&mut env, &messages)
}

/// Returns the sound as the decoder gets it, at 9600 samples a second.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_hear(
    env: JNIEnv,
    _: JClass,
    handle: jlong,
    samples: JShortArray,
    count: jint,
    rate: jint,
) -> jshortArray {
    let mut block = vec![0; count.max(0) as usize];
    if env.get_short_array_region(&samples, 0, &mut block).is_err() {
        return std::ptr::null_mut();
    }
    let sound = core(handle).hear(block.iter().map(|&x| x as f32 / 32768.0), rate as u32);
    let sound: Vec<i16> = sound.iter().map(|x| (x.clamp(-1.0, 1.0) * 32767.0) as i16).collect();
    let Ok(out) = env.new_short_array(sound.len() as jint) else { return std::ptr::null_mut() };
    match env.set_short_array_region(&out, 0, &sound) {
        Ok(()) => out.into_raw(),
        Err(_) => std::ptr::null_mut(),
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

/// Takes the columns of the picture since the last time, each with `ROWS` values, and returns how many.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_Native_picture(
    env: JNIEnv,
    _: JClass,
    handle: jlong,
    out: JFloatArray,
) -> jint {
    let most = env.get_array_length(&out).unwrap_or(0) as usize / ROWS;
    let columns = core(handle).picture(most);
    match env.set_float_array_region(&out, 0, &columns) {
        Ok(()) => (columns.len() / ROWS) as jint,
        Err(_) => 0,
    }
}

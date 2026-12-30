//! Sorts decoded letters into a conversation. It has a handle of its own, as it goes on when the decoder changes, and
//! takes too long to hold up decoding.

use fieldcopy_decoder::Letter;
use fieldcopy_decoder::talk::{Memory, Talk};
use jni::JNIEnv;
use jni::objects::{JClass, JString};
use jni::sys::{jlong, jstring};

use crate::{parse, text};

const READER: &[u8] = include_bytes!("../../../src/decoder/reader.onnx");

/// The value that Kotlin holds for a conversation, which only one of its threads uses.
fn talk<'a>(handle: jlong) -> &'a mut Talk {
    // SAFETY: Kotlin only passes what `open` returned, from one thread, and never closes it.
    unsafe { &mut *(handle as *mut Talk) }
}

/// Goes on from what `memory` returned before, or starts anew if that is empty. Returns 0 if the model doesn't load.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_NativeTalk_open(
    mut env: JNIEnv,
    _: JClass,
    memory: JString,
) -> jlong {
    let memory = parse::<Memory>(&mut env, &memory).unwrap_or_default();
    Talk::new(READER, memory).map_or(0, |talk| Box::into_raw(Box::new(talk)) as jlong)
}

/// Adds letters and returns the whole conversation, or null if that failed.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_NativeTalk_hear(
    mut env: JNIEnv,
    _: JClass,
    handle: jlong,
    letters: JString,
) -> jstring {
    let letters = parse::<Vec<Letter>>(&mut env, &letters).unwrap_or_default();
    match talk(handle).hear(letters) {
        Ok(told) => text(&mut env, &told),
        Err(_) => std::ptr::null_mut(),
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_NativeTalk_memory(
    mut env: JNIEnv,
    _: JClass,
    handle: jlong,
) -> jstring {
    text(&mut env, &talk(handle).memory)
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_decoder_NativeTalk_forget(_: JNIEnv, _: JClass, handle: jlong) {
    talk(handle).memory = Memory::default();
}

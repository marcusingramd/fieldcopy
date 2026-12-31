//! Sorts decoded letters into a conversation. It has a handle of its own, as it goes on when the decoder changes, and
//! takes too long to hold up decoding.

use std::ffi::c_char;

use fieldcopy_decoder::Letter;
use fieldcopy_decoder::talk::{Memory, Talk};

use crate::{parse, text};

const READER: &[u8] = include_bytes!("../../../src/decoder/reader.onnx");

/// The value that the app holds for a conversation, which only one of its threads uses.
fn talk<'a>(handle: *mut Talk) -> &'a mut Talk {
    // SAFETY: The app only passes what `fc_talk_open` returned, from one thread, and never closes it.
    unsafe { &mut *handle }
}

/// Goes on from what `fc_talk_memory` returned before, or starts anew if that is empty.
#[unsafe(no_mangle)]
pub extern "C" fn fc_talk_open(memory: *const c_char) -> *mut Talk {
    let memory = parse::<Memory>(memory).unwrap_or_default();
    Talk::new(READER, memory).map_or(std::ptr::null_mut(), |talk| Box::into_raw(Box::new(talk)))
}

/// Adds letters and returns the whole conversation, or null if that failed.
#[unsafe(no_mangle)]
pub extern "C" fn fc_talk_hear(handle: *mut Talk, letters: *const c_char) -> *mut c_char {
    let letters = parse::<Vec<Letter>>(letters).unwrap_or_default();
    talk(handle).hear(letters).map_or(std::ptr::null_mut(), |told| text(&told))
}

#[unsafe(no_mangle)]
pub extern "C" fn fc_talk_memory(handle: *mut Talk) -> *mut c_char {
    text(&talk(handle).memory)
}

#[unsafe(no_mangle)]
pub extern "C" fn fc_talk_forget(handle: *mut Talk) {
    talk(handle).memory = Memory::default();
}

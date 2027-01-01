//! What the Windows app calls: sound, the decoder, a picture of the sound, and who said what.
//!
//! Text goes both ways as JSON in UTF-8. What is returned must be given back to `fc_free`.

mod sound;
mod talk;
mod tone;

use std::ffi::{CStr, CString, c_char};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex};

use fieldcopy_decoder::{Files, ROWS, Session};
use sound::Ear;

const SMALL: &[u8] = include_bytes!("../../../src/decoder/letters.onnx");
const FULL: &[u8] = include_bytes!("../../../src/decoder/deepcw-full.onnx");

pub struct Core {
    session: Arc<Session>,
    ear: Arc<Ear>,
    /// Dropping it closes the sound.
    open: Mutex<Option<Sender<()>>>,
    /// Whether silence arrives as nothing at all, as it does from what a computer plays.
    gaps: AtomicBool,
}

/// The value that the app holds for a core.
fn core<'a>(handle: *mut Core) -> &'a Core {
    // SAFETY: The app only passes what `fc_open` returned, and not after `fc_close`.
    unsafe { &*handle }
}

fn text(value: &impl serde::Serialize) -> *mut c_char {
    let json = serde_json::to_string(value).unwrap_or_default();
    CString::new(json).map_or(std::ptr::null_mut(), CString::into_raw)
}

fn string<'a>(value: *const c_char) -> &'a str {
    // SAFETY: The app passes text that ends in a zero and stays until the call returns.
    unsafe { CStr::from_ptr(value) }.to_str().unwrap_or_default()
}

fn parse<T: serde::de::DeserializeOwned>(json: *const c_char) -> Option<T> {
    serde_json::from_str(string(json)).ok()
}

#[unsafe(no_mangle)]
pub extern "C" fn fc_free(text: *mut c_char) {
    if !text.is_null() {
        // SAFETY: It came from `text` above.
        drop(unsafe { CString::from_raw(text) });
    }
}

/// Prepares a mode, given its name in quotes. Returns null if that fails.
#[unsafe(no_mangle)]
pub extern "C" fn fc_open(mode: *const c_char) -> *mut Core {
    let session = parse(mode).and_then(|mode| Session::new(mode, &Files { small: SMALL, full: FULL }).ok());
    session.map_or(std::ptr::null_mut(), |session| {
        let session = Arc::new(session);
        let ear = Arc::new(Ear::new(session.clone()));
        Box::into_raw(Box::new(Core { session, ear, open: Mutex::new(None), gaps: AtomicBool::new(false) }))
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn fc_close(handle: *mut Core) {
    // SAFETY: as in `core`. Nothing else uses it any more.
    drop(unsafe { Box::from_raw(handle) });
}

#[unsafe(no_mangle)]
pub extern "C" fn fc_details(handle: *mut Core) -> *mut c_char {
    text(&core(handle).session.details())
}

#[unsafe(no_mangle)]
pub extern "C" fn fc_set(handle: *mut Core, settings: *const c_char) -> *mut c_char {
    parse(settings).map_or(std::ptr::null_mut(), |settings| text(&core(handle).session.set(settings)))
}

#[unsafe(no_mangle)]
pub extern "C" fn fc_inputs() -> *mut c_char {
    text(&sound::inputs())
}

/// Opens an input. Returns null, or why it couldn't be.
#[unsafe(no_mangle)]
pub extern "C" fn fc_start(handle: *mut Core, input: *const c_char) -> *mut c_char {
    let core = core(handle);
    let input = string(input);
    core.ear.reset();
    core.gaps.store(input == sound::SHARED && cfg!(windows), Ordering::Relaxed);
    match sound::open(input, core.ear.clone()) {
        Ok(open) => {
            *core.open.lock().unwrap_or_else(|e| e.into_inner()) = Some(open);
            std::ptr::null_mut()
        }
        Err(why) => text(&why),
    }
}

/// Closes the input and returns what was still being worked out.
#[unsafe(no_mangle)]
pub extern "C" fn fc_stop(handle: *mut Core, now: f64) -> *mut c_char {
    let core = core(handle);
    core.open.lock().unwrap_or_else(|e| e.into_inner()).take();
    text(&core.session.end(now))
}

/// Whether the input is gone.
#[unsafe(no_mangle)]
pub extern "C" fn fc_lost(handle: *mut Core) -> i32 {
    core(handle).ear.lost() as i32
}

/// Decodes what was heard. Returns null if that failed.
#[unsafe(no_mangle)]
pub extern "C" fn fc_tick(handle: *mut Core, now: f64) -> *mut c_char {
    let core = core(handle);
    if core.gaps.load(Ordering::Relaxed) {
        core.ear.fill();
    }
    core.session.tick(now).map_or(std::ptr::null_mut(), |messages| text(&messages))
}

/// How many values each column of the picture has.
#[unsafe(no_mangle)]
pub extern "C" fn fc_rows() -> i32 {
    ROWS as i32
}

/// Takes the columns of the picture since the last time, and returns how many. `size` is how many values fit.
#[unsafe(no_mangle)]
pub extern "C" fn fc_picture(handle: *mut Core, out: *mut f32, size: i32) -> i32 {
    let columns = core(handle).session.picture(size.max(0) as usize / ROWS);
    // SAFETY: There are at most as many as fit.
    unsafe { std::ptr::copy_nonoverlapping(columns.as_ptr(), out, columns.len()) };
    (columns.len() / ROWS) as i32
}

/// Starts or ends keeping the sound for a recording.
#[unsafe(no_mangle)]
pub extern "C" fn fc_keep(handle: *mut Core, on: i32) {
    core(handle).ear.keep(on != 0);
}

/// Takes the sound that was kept since the last time, at 9600 samples a second, and returns how many samples there are.
/// `size` is how many fit.
#[unsafe(no_mangle)]
pub extern "C" fn fc_kept(handle: *mut Core, out: *mut i16, size: i32) -> i32 {
    let sound = core(handle).ear.take(size.max(0) as usize);
    // SAFETY: There are at most as many as fit.
    unsafe { std::ptr::copy_nonoverlapping(sound.as_ptr(), out, sound.len()) };
    sound.len() as i32
}

/// Starts tones together. Returns the number of the first, or 0 if they can't be read.
#[unsafe(no_mangle)]
pub extern "C" fn fc_play(plans: *const c_char) -> u64 {
    parse(plans).map_or(0, tone::play)
}

/// Presses or lets go of a tone that follows a key.
#[unsafe(no_mangle)]
pub extern "C" fn fc_tone_down(id: u64, on: i32) {
    tone::down(id, on != 0);
}

#[unsafe(no_mangle)]
pub extern "C" fn fc_tone_pulse(id: u64, seconds: f64) {
    tone::pulse(id, seconds);
}

#[unsafe(no_mangle)]
pub extern "C" fn fc_tone_cut(id: u64) {
    tone::cut(id);
}

/// Whether it still sounds or waits to.
#[unsafe(no_mangle)]
pub extern "C" fn fc_tone_playing(id: u64) -> i32 {
    tone::playing(id) as i32
}

/// Takes what tools/forecast/data.mjs made for a month from 1 to 12, unpacked. Returns whether that worked.
#[unsafe(no_mangle)]
pub extern "C" fn fc_forecast_load(month: i32, data: *const u8, size: i32) -> i32 {
    // SAFETY: The app passes so many bytes, which stay until the call returns.
    fieldcopy_forecast::fill(month, unsafe { std::slice::from_raw_parts(data, size as usize) }) as i32
}

/// What a forecast depends on.
#[repr(C)]
pub struct Conditions {
    sunspots: i32,
    hour: i32,
    power: f64,
    needed: f64,
    lat: f64,
    lon: f64,
    mhz: f64,
}

/// Puts in `out` the percent of days on which a signal gets through to each of `count` places, given as latitudes and
/// longitudes in turn. Returns 0 if no month is loaded.
#[unsafe(no_mangle)]
pub extern "C" fn fc_forecast(c: &Conditions, places: *const [f32; 2], count: i32, out: *mut f32) -> i32 {
    // SAFETY: The app passes so many places, and room for as many values.
    let places = unsafe { std::slice::from_raw_parts(places, count as usize) };
    let found = fieldcopy_forecast::chances(c.sunspots, c.power, c.needed, [c.lat, c.lon], places, c.hour, c.mhz);
    found.map_or(0, |found| {
        // SAFETY: as above.
        unsafe { std::ptr::copy_nonoverlapping(found.as_ptr(), out, found.len()) };
        1
    })
}

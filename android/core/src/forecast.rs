//! The band forecast, for the month that is loaded.

use std::ffi::{c_char, c_double, c_int};
use std::sync::Mutex;

use jni::JNIEnv;
use jni::objects::{JByteArray, JClass, JFloatArray};
use jni::sys::{jboolean, jdouble, jfloatArray, jint};

/// What is in the data: sunspot numbers, longitudes, latitudes and hours.
const LONGITUDES: usize = 241;
const LATITUDES: usize = 121;
const HOURS: usize = 24;
const VALUES: usize = 2 * LONGITUDES * LATITUDES * HOURS;

// From tools/forecast/forecast.c.
unsafe extern "C" {
    fn forecast_texts(noise: *mut c_char, size: usize, deciles: *mut c_char, size: usize);
    fn ionosphere() -> *mut f32;
    fn load(month: c_int) -> c_int;
    fn station(sunspots: c_int, power: c_double, needed: c_double);
    fn chance(lat: c_double, lng: c_double, to_lat: c_double, to_lng: c_double, hour: c_int, mhz: c_double)
    -> c_double;
}

/// The program has only one state. This is whether a month is loaded.
static LOADED: Mutex<bool> = Mutex::new(false);

/// Fills in a month's ionosphere and noise from what tools/forecast/data.mjs packed. Returns whether that worked.
fn fill(month: i32, bytes: &[u8]) -> bool {
    let Some((maps, text)) = bytes.split_at_checked(4 * VALUES) else { return false };
    let Some(end) = text.iter().position(|&b| b == 0) else { return false };
    let mut loaded = LOADED.lock().unwrap_or_else(|e| e.into_inner());
    *loaded = false;
    for (map, bytes) in maps.as_chunks::<{ 2 * VALUES }>().0.iter().enumerate() {
        let (low, high) = bytes.split_at(VALUES);
        let mut whole: Vec<i32> = low.iter().zip(high).map(|(&l, &h)| i16::from_le_bytes([l, h]) as i32).collect();
        for (step, size) in [(HOURS * LATITUDES, LONGITUDES), (HOURS, LATITUDES), (1, HOURS)] {
            for i in step..VALUES {
                if (i / step) % size != 0 {
                    whole[i] += whole[i - step];
                }
            }
        }
        // SAFETY: there is room for two maps.
        let out = unsafe { std::slice::from_raw_parts_mut(ionosphere().add(map * VALUES), VALUES) };
        for (out, x) in out.iter_mut().zip(whole) {
            *out = x as f32 / 100.0;
        }
    }
    let (mut noise, mut deciles) = (text[..end].to_vec(), text[end + 1..].to_vec());
    // SAFETY: the texts are only read by `load`, and nothing else runs while the lock is held.
    *loaded = unsafe {
        forecast_texts(noise.as_mut_ptr().cast(), noise.len(), deciles.as_mut_ptr().cast(), deciles.len());
        load(month) == 0
    };
    *loaded
}

/// Takes what tools/forecast/data.mjs made for a month from 1 to 12, unpacked.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_shack_NativeForecast_load(
    env: JNIEnv,
    _: JClass,
    month: jint,
    data: JByteArray,
) -> jboolean {
    env.convert_byte_array(&data).is_ok_and(|bytes| fill(month, &bytes)).into()
}

/// The percent of days on which a signal gets through from one place to each of several, given as latitudes and
/// longitudes in turn. Returns null if no month is loaded.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_shack_NativeForecast_chances(
    env: JNIEnv,
    _: JClass,
    sunspots: jint,
    power: jdouble,
    needed: jdouble,
    lat: jdouble,
    lon: jdouble,
    places: JFloatArray,
    hour: jint,
    mhz: jdouble,
) -> jfloatArray {
    let none = std::ptr::null_mut();
    let mut to = vec![0f32; env.get_array_length(&places).unwrap_or(0) as usize];
    if env.get_float_array_region(&places, 0, &mut to).is_err() {
        return none;
    }
    let loaded = LOADED.lock().unwrap_or_else(|e| e.into_inner());
    if !*loaded {
        return none;
    }
    // SAFETY: a month is loaded, and nothing else runs while the lock is held.
    let found: Vec<f32> = unsafe {
        station(sunspots, power, needed);
        // Below zero, it failed.
        to.as_chunks::<2>()
            .0
            .iter()
            .map(|p| chance(lat, lon, p[0] as f64, p[1] as f64, hour, mhz).max(0.0) as f32)
            .collect()
    };
    let Ok(out) = env.new_float_array(found.len() as jint) else { return none };
    env.set_float_array_region(&out, 0, &found).map_or(none, |()| out.into_raw())
}

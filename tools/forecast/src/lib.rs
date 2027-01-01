//! The band forecast by the ITU's P.533, for the apps. Only one month is loaded at a time.

use std::ffi::{c_char, c_double, c_int};
use std::sync::Mutex;

/// What is in the data: sunspot numbers, longitudes, latitudes and hours.
const LONGITUDES: usize = 241;
const LATITUDES: usize = 121;
const HOURS: usize = 24;
const VALUES: usize = 2 * LONGITUDES * LATITUDES * HOURS;

// From forecast.c.
unsafe extern "C" {
    fn forecast_texts(noise: *const c_char, size: usize, deciles: *const c_char, size: usize);
    fn ionosphere() -> *mut f32;
    fn load(month: c_int) -> c_int;
    fn station(sunspots: c_int, power: c_double, needed: c_double);
    fn chance(lat: c_double, lng: c_double, to_lat: c_double, to_lng: c_double, hour: c_int, mhz: c_double)
    -> c_double;
}

/// The program has only one state. This is whether a month is loaded.
static LOADED: Mutex<bool> = Mutex::new(false);

/// Takes what data.mjs made for a month from 1 to 12, unpacked. Returns whether that worked.
pub fn fill(month: i32, bytes: &[u8]) -> bool {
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
    let (noise, deciles) = (&text[..end], &text[end + 1..]);
    // SAFETY: the texts are only read by `load`, and nothing else runs while the lock is held.
    *loaded = unsafe {
        forecast_texts(noise.as_ptr().cast(), noise.len(), deciles.as_ptr().cast(), deciles.len());
        load(month) == 0
    };
    *loaded
}

/// The percent of days on which a signal gets through from one place to each of several, given as latitudes and
/// longitudes. Returns `None` if no month is loaded.
pub fn chances(
    sunspots: i32,
    power: f64,
    needed: f64,
    from: [f64; 2],
    places: &[[f32; 2]],
    hour: i32,
    mhz: f64,
) -> Option<Vec<f32>> {
    let loaded = LOADED.lock().unwrap_or_else(|e| e.into_inner());
    // SAFETY: a month is loaded, and nothing else runs while the lock is held.
    loaded.then(|| unsafe {
        station(sunspots, power, needed);
        // Below zero, it failed.
        places.iter().map(|p| chance(from[0], from[1], p[0] as f64, p[1] as f64, hour, mhz).max(0.0) as f32).collect()
    })
}

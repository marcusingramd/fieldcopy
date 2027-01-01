//! The band forecast of tools/forecast.

use jni::JNIEnv;
use jni::objects::{JByteArray, JClass, JFloatArray};
use jni::sys::{jboolean, jdouble, jfloatArray, jint};

/// Takes what tools/forecast/data.mjs made for a month from 1 to 12, unpacked.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_shack_NativeForecast_load(
    env: JNIEnv,
    _: JClass,
    month: jint,
    data: JByteArray,
) -> jboolean {
    env.convert_byte_array(&data).is_ok_and(|bytes| fieldcopy_forecast::fill(month, &bytes)).into()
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
    let to = to.as_chunks::<2>().0;
    let Some(found) = fieldcopy_forecast::chances(sunspots, power, needed, [lat, lon], to, hour, mhz) else {
        return none;
    };
    let Ok(out) = env.new_float_array(found.len() as jint) else { return none };
    env.set_float_array_region(&out, 0, &found).map_or(none, |()| out.into_raw())
}

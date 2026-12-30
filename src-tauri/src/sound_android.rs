//! Android lets an app listen in the background only from a service, so ListenService.kt opens the microphone and
//! passes the sound on.

use std::sync::Mutex;
use std::sync::mpsc::Sender;

use jni::JNIEnv;
use jni::objects::{JClass, JShortArray};
use jni::sys::jint;
use serde::{Deserialize, Serialize};
use tauri::plugin::PluginHandle;
use tauri::{AppHandle, Manager, Wry};

use crate::listen::Order;
use fieldcopy_decoder::Resampler;

#[derive(Serialize, Deserialize)]
pub struct Input {
    id: String,
    name: String,
}

pub struct Service(pub PluginHandle<Wry>);

struct Listening {
    orders: Sender<Order>,
    resampler: Resampler,
    rate: i32,
}

static LISTENING: Mutex<Option<Listening>> = Mutex::new(None);

#[derive(Deserialize)]
struct Inputs {
    inputs: Vec<Input>,
}

#[derive(Deserialize)]
struct Started {
    rate: i32,
    problem: Option<String>,
}

#[derive(Serialize)]
struct Chosen<'a> {
    input: &'a str,
}

pub fn inputs(app: &AppHandle) -> Vec<Input> {
    app.state::<Service>().0.run_mobile_plugin::<Inputs>("inputs", ()).map(|x| x.inputs).unwrap_or_default()
}

fn listening() -> std::sync::MutexGuard<'static, Option<Listening>> {
    LISTENING.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn open(app: &AppHandle, _shared: bool, input: &str, orders: Sender<Order>) -> Result<u32, &'static str> {
    *listening() = Some(Listening { orders, resampler: Resampler::new(48_000), rate: 48_000 });
    let started = app.state::<Service>().0.run_mobile_plugin::<Started>("start", Chosen { input });
    let problem = match started {
        Ok(Started { rate, problem: None }) => return Ok(rate as u32),
        Ok(Started { problem: Some(problem), .. }) if problem == "denied" => "denied",
        Ok(Started { problem: Some(problem), .. }) if problem == "missing" => "missing",
        _ => "unsupported",
    };
    *listening() = None;
    Err(problem)
}

pub fn close(app: &AppHandle) {
    *listening() = None;
    let _ = app.state::<Service>().0.run_mobile_plugin::<()>("stop", ());
}

/// Sound from the service, on its own thread.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_ListenService_hear(
    env: JNIEnv,
    _: JClass,
    samples: JShortArray,
    count: jint,
    rate: jint,
) {
    let mut block = vec![0i16; count.max(0) as usize];
    if env.get_short_array_region(&samples, 0, &mut block).is_err() {
        return;
    }
    if let Some(listening) = listening().as_mut() {
        if listening.rate != rate {
            listening.resampler = Resampler::new(rate as u32);
            listening.rate = rate;
        }
        let sound = listening.resampler.convert(block.iter().map(|&x| x as f32 / 32768.0));
        let _ = listening.orders.send(Order::Sound(sound));
    }
}

/// The service was stopped, from its notification or because the microphone was lost.
#[unsafe(no_mangle)]
pub extern "system" fn Java_net_fieldcopy_app_ListenService_ended(_: JNIEnv, _: JClass, lost: jni::sys::jboolean) {
    if let Some(listening) = listening().take() {
        let _ = listening.orders.send(Order::Ended(if lost != 0 { "missing" } else { "stopped" }));
    }
}

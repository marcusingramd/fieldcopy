//! Decodes on a thread of its own, from sound that arrives on another.

use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use fieldcopy_decoder::{Decoder, Details, Files, Mode, RATE, Reader, Settings};
use serde::Deserialize;
use tauri::ipc::Response;
use tauri::{AppHandle, State};

use crate::outbox::Outbox;
use crate::sound::{self, Input};

const SMALL: &[u8] = include_bytes!("../../src/decoder/letters.onnx");
const FULL: &[u8] = include_bytes!("../../src/decoder/deepcw-full.onnx");
const READER: &[u8] = include_bytes!("../../src/decoder/reader.onnx");

pub enum Order {
    Settings(Settings),
    /// Sound at the decoder's sample rate.
    Sound(Vec<f32>),
    /// Whether silence arrives as nothing at all, as it does from what a computer plays.
    Start {
        gaps: bool,
    },
    Stop,
    /// Listening ended by itself.
    Ended(&'static str),
    Quit,
}

/// Runs that failed in a row. One is passed over.
const MOST_FAILURES: usize = 5;
/// Without sound for this long, there is silence.
const GAP: Duration = Duration::from_millis(150);

#[derive(Default)]
pub struct Listener {
    orders: Mutex<Option<Sender<Order>>>,
    outbox: Arc<Outbox>,
    reader: Mutex<Option<Arc<Reader>>>,
}

fn now() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64() * 1000.0)
}

fn work(mut decoder: Decoder, orders: Receiver<Order>, outbox: Arc<Outbox>) {
    let mut failures = 0;
    let mut listening = false;
    let mut gaps = false;
    let mut heard_at = Instant::now();
    let hear = |decoder: &mut Decoder, samples: &[f32]| {
        outbox.hear(samples);
        decoder.push(samples);
    };
    loop {
        // Everything that arrived during the last reading, before the next.
        let mut next = orders.recv_timeout(GAP);
        loop {
            match next {
                Ok(Order::Settings(settings)) => outbox.add(decoder.set(settings)),
                Ok(Order::Sound(samples)) if listening => {
                    hear(&mut decoder, &samples);
                    heard_at = Instant::now();
                }
                Ok(Order::Start { gaps: some }) => {
                    listening = true;
                    gaps = some;
                    heard_at = Instant::now();
                }
                Ok(order @ (Order::Stop | Order::Ended(_))) if listening => {
                    listening = false;
                    outbox.add(decoder.end(now()));
                    if let Order::Ended(why) = order {
                        outbox.end(why);
                    }
                }
                Ok(Order::Quit) | Err(RecvTimeoutError::Disconnected) => return,
                Ok(_) | Err(RecvTimeoutError::Timeout) => {}
            }
            match orders.try_recv() {
                Ok(order) => next = Ok(order),
                Err(_) => break,
            }
        }
        if !listening {
            continue;
        }
        if gaps && heard_at.elapsed() >= GAP {
            let silence = vec![0.0; (heard_at.elapsed().as_secs_f64() * RATE as f64) as usize];
            hear(&mut decoder, &silence);
            heard_at = Instant::now();
        }
        match decoder.tick(now()) {
            Ok(messages) => {
                if !messages.is_empty() {
                    failures = 0;
                    outbox.add(messages);
                }
            }
            Err(_) => {
                failures += 1;
                if failures >= MOST_FAILURES {
                    outbox.end("failed");
                    return;
                }
            }
        }
    }
}

impl Listener {
    fn send(&self, order: Order) -> bool {
        let orders = self.orders.lock().unwrap_or_else(|e| e.into_inner());
        orders.as_ref().is_some_and(|orders| orders.send(order).is_ok())
    }

    fn orders(&self) -> Option<Sender<Order>> {
        self.orders.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

/// Prepares a mode, in place of the one before.
#[tauri::command]
pub async fn load(mode: Mode, settings: Settings, listener: State<'_, Listener>) -> Result<Details, String> {
    let (orders, received) = channel();
    let (ready, details) = channel();
    let outbox = listener.outbox.clone();
    if mode == Mode::Conversation {
        let mut reader = listener.reader.lock().unwrap_or_else(|e| e.into_inner());
        if reader.is_none() {
            *reader = Some(Arc::new(Reader::new(READER).map_err(|e| e.to_string())?));
        }
    }
    thread::spawn(move || match Decoder::new(mode, &Files { small: SMALL, full: FULL }) {
        Ok(mut decoder) => {
            decoder.set(settings);
            let _ = ready.send(Ok(decoder.details.clone()));
            work(decoder, received, outbox);
        }
        Err(e) => drop(ready.send(Err(e.to_string()))),
    });
    let details = details.recv().map_err(|e| e.to_string())??;
    listener.send(Order::Quit);
    listener.outbox.clear();
    *listener.orders.lock().unwrap_or_else(|e| e.into_inner()) = Some(orders);
    Ok(details)
}

/// The modes that this device can't keep up with.
#[tauri::command]
pub async fn slow_modes() -> Vec<Mode> {
    let files = Files { small: SMALL, full: FULL };
    let slow = |&mode: &Mode| Decoder::new(mode, &files).is_ok_and(|d| d.details.slow);
    [Mode::Fast, Mode::Conversation, Mode::Accurate].into_iter().filter(slow).collect()
}

#[tauri::command]
pub fn configure(settings: Settings, listener: State<'_, Listener>) {
    listener.send(Order::Settings(settings));
}

#[tauri::command]
pub fn unload(app: AppHandle, listener: State<'_, Listener>) {
    sound::close(&app);
    listener.send(Order::Quit);
    *listener.orders.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

#[tauri::command]
pub async fn inputs(app: AppHandle) -> Vec<Input> {
    sound::inputs(&app)
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Microphone,
    Shared,
}

/// Starts listening, and gives the samples a second at which the sound comes in.
#[tauri::command]
pub async fn start(
    app: AppHandle,
    source: Source,
    input: String,
    listener: State<'_, Listener>,
) -> Result<u32, String> {
    let Some(orders) = listener.orders() else {
        return Err("unsupported".into());
    };
    let shared = matches!(source, Source::Shared);
    listener.outbox.clear();
    listener.send(Order::Start { gaps: shared && cfg!(windows) });
    let opened = sound::open(&app, shared, &input, orders);
    if opened.is_err() {
        listener.send(Order::Stop);
    }
    opened.map_err(Into::into)
}

#[tauri::command]
pub fn stop(app: AppHandle, listener: State<'_, Listener>) {
    sound::close(&app);
    listener.send(Order::Stop);
}

#[tauri::command]
pub fn record(on: bool, listener: State<'_, Listener>) {
    listener.outbox.record(on);
}

/// What was decoded and heard since the last time.
#[tauri::command]
pub fn take(listener: State<'_, Listener>) -> Response {
    Response::new(listener.outbox.take())
}

/// What the reader makes of the latest letters of a conversation.
#[tauri::command]
pub async fn read(ids: Vec<i64>, signal: Vec<f32>, listener: State<'_, Listener>) -> Result<Response, String> {
    let reader = listener.reader.lock().unwrap_or_else(|e| e.into_inner()).clone().ok_or("not loaded")?;
    let all = reader.read(&ids, &signal).map_err(|e| e.to_string())?;
    Ok(Response::new(all.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<u8>>()))
}

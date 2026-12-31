//! Fieldcopy's decoder as native code. It does the same as src/decoder/worker.ts, and `talk`
//! sorts the letters into a conversation.

mod engine;
mod models;
mod picture;
mod resample;
mod session;
mod signal;
mod speed;
pub mod talk;
mod track;

pub use engine::{Copy, Decoder, Details, Error, Files, Letter, Message, Mode, Settings, Stats};
pub use models::Reader;
pub use picture::{LOWEST, ROWS, STEP};
pub use resample::Resampler;
pub use session::Session;
pub use signal::RATE;

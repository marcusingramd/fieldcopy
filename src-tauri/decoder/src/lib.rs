//! Fieldcopy's decoder as native code. It does the same as src/decoder/worker.ts, and `talk`
//! sorts the letters into a conversation.

mod engine;
mod models;
mod resample;
mod signal;
mod speed;
pub mod talk;
mod track;

pub use engine::{Copy, Decoder, Details, Error, Files, Letter, Message, Mode, Settings, Stats};
pub use models::Reader;
pub use resample::Resampler;
pub use signal::RATE;

//! Fieldcopy's decoder as native code. It does the same as src/decoder/worker.ts, apart from sorting letters into a
//! conversation, which the page does for both.

mod engine;
mod models;
mod resample;
mod signal;
mod speed;
mod track;

pub use engine::{Copy, Decoder, Details, Error, Files, Letter, Message, Mode, Settings, Stats};
pub use models::Reader;
pub use resample::Resampler;
pub use signal::RATE;

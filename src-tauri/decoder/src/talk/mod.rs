//! Sorts decoded letters into who said what. The same as conversation.ts, spacing.ts, repeats.ts, reader.ts, plain.ts
//! and memory.ts in src/decoder, so change both together. tests/talk.rs compares them.

mod converse;
mod memory;
mod plain;
mod reading;
mod repeats;
mod spacing;
mod words;

use serde::Serialize;

use crate::{Error, Letter, Reader};

pub use converse::{Conversation, Station, Turn, Word, converse};
pub use memory::Memory;
pub use plain::{Piece, plain};
pub use reading::{Label, Reading, VOICE, features};
pub use spacing::{Spaced, respace};

/// Follows a conversation as letters are decoded.
pub struct Talk {
    reader: Reader,
    pub memory: Memory,
}

/// A conversation, with each message also written out in plain English.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Told {
    #[serde(flatten)]
    pub conversation: Conversation,
    pub plain: Vec<Vec<Piece>>,
}

impl Talk {
    /// `reader` is the model as an ONNX file.
    pub fn new(reader: &[u8], memory: Memory) -> Result<Self, Error> {
        Ok(Talk { reader: Reader::new(reader)?, memory })
    }

    pub fn hear(&mut self, letters: Vec<Letter>) -> Result<Told, Error> {
        self.memory.letters.extend(letters);
        if self.memory.letters.is_empty() {
            return Ok(Told::default());
        }
        let conversation = self.memory.sort(&self.reader)?;
        let plain = conversation.messages.iter().map(|m| plain(&m.words)).collect();
        Ok(Told { conversation, plain })
    }
}

/// The one in the middle, or the later of two.
fn middle(values: impl IntoIterator<Item = f64>) -> Option<f64> {
    let mut all: Vec<f64> = values.into_iter().collect();
    all.sort_by(f64::total_cmp);
    all.get(all.len() / 2).copied()
}

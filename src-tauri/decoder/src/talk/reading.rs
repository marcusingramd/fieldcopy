use serde::{Deserialize, Serialize};

use super::middle;
use crate::Letter;

/// Must match tools/conversation/samples.py, which the model was trained with.
pub const LENGTH: usize = 320;
pub const FEATURES: usize = 9;
const CHARS: &str = " ,./0123456789?ABCDEFGHIJKLMNOPQRSTUVWXYZ";
pub const VOICE: usize = 16;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Label {
    #[default]
    Other,
    From,
    To,
    Name,
    Place,
    Report,
}

pub const LABELS: [Label; 6] = [Label::Other, Label::From, Label::To, Label::Name, Label::Place, Label::Report];

/// What the model makes of a letter. The default is for one that it has not read, such as a space that was left out
/// until now.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Reading {
    /// How likely it is that another station starts here, 0–1.
    pub start: f32,
    pub label: Label,
    /// Alike for letters from the same station, within one run of the model. After a break the model runs again, so it
    /// isn't kept.
    #[serde(skip)]
    pub voice: [f32; VOICE],
}

/// The model's input. The same as `measured` in samples.py.
pub fn features(letters: &[Letter]) -> (Vec<i64>, Vec<f32>) {
    let mut ids = vec![0; LENGTH];
    let mut signal = vec![0.0; LENGTH * FEATURES];
    let usual = |of: fn(&Letter) -> Option<f64>| middle(letters.iter().filter_map(of)).unwrap_or(0.0);
    let [hz, level, dit] = [usual(|l| l.hz), usual(|l| l.level), usual(|l| l.dit)];
    let normal = if dit == 0.0 { 0.06 } else { dit };
    let mut recent = [hz, level, dit];
    let mut last = recent;
    for (i, letter) in letters.iter().enumerate() {
        ids[i] = CHARS.find(letter.char).map_or(0, |at| at as i64 + 1);
        let mut now = [letter.hz.unwrap_or(last[0]), letter.level.unwrap_or(last[1]), letter.dit.unwrap_or(last[2])];
        if dit == 0.0 || now[2] == 0.0 {
            now[2] = normal;
        }
        let before = if recent[2] == 0.0 { 0.06 } else { recent[2] };
        let gap = letter.gap.max(0.02);
        let after = |x: f64| if i > 0 { x.tanh() } else { 0.0 };
        let row = [
            (gap / 0.2).log2() / 3.0,
            (gap / (normal * 3.0)).log2() / 3.0,
            ((now[0] - hz) / 30.0).tanh(),
            after((now[0] - recent[0]) / 8.0),
            ((now[1] - level) / 8.0).tanh(),
            after((now[1] - recent[1]) / 5.0),
            ((now[2] / normal).log2() * 3.0).tanh(),
            after((now[2] / before).log2() * 4.0),
            if letter.hz.is_none() { 0.0 } else { 1.0 },
        ];
        for (k, x) in row.into_iter().enumerate() {
            signal[i * FEATURES + k] = x as f32;
        }
        if i == 0 {
            recent = now;
        }
        for k in 0..3 {
            recent[k] += (now[k] - recent[k]) * 0.3;
        }
        last = now;
    }
    (ids, signal)
}

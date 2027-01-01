use std::collections::{HashMap, HashSet};

use super::reading::Reading;
use super::words::{ABBREVIATIONS, VOCABULARY, is_plain_call, is_word, starts_call, without_additions};
use crate::Letter;

/// Longest word to look for.
const LONGEST: usize = 14;
/// Seconds of silence that always end a word.
const REST: f64 = 1.5;
/// How likely another station must be to start here, for its first word to be kept apart.
const SURE: f32 = 0.5;
const PAUSE: f64 = 0.4;
/// What it costs to add a space where none was heard, and to leave out one that was.
const ADD: f64 = 3.0;
const DROP: f64 = 4.0;
/// Extra for adding a space next to a word that is not known, or every long word would be cut at the words inside it.
const STRANGE: f64 = 5.0;
/// Extra for making another word of two that were heard apart, as MATES of MAT ES.
const JOINED: f64 = 2.0;
/// Extra for each space left out of a word that is not known, or garbled letters would all run together.
const GLUED: f64 = 3.0;
/// For cutting a run such as K1ABCDEW2XYZ anywhere but around the DE.
const RUN_ON: f64 = 6.0;
/// What a DE before a known callsign makes up for, so that it is found after garbled letters too.
const SIGNS: f64 = 10.0;
/// For adding a space inside a known callsign.
const BROKEN: f64 = 4.0;
/// Comes before a name, so what follows need not be a known word.
const DEAR: &str = "DR";
/// These do too. What they introduce in one piece is not cut at the words inside it, as TAKES HI.
const INTRODUCES: [&str; 3] = ["NAME", "OP", "QTH"];
const BETWEEN: [&str; 6] = ["", "IS", "HR", "NR", "ST", "SAN"];
const INTRODUCED: f64 = 7.0;
const CLOSING: &str = "TU";

pub struct Spaced {
    pub letters: Vec<Letter>,
    /// Where each letter was before, or nothing for a space that was added.
    pub from: Vec<Option<usize>>,
}

type Heard = HashMap<String, u32>;

fn is_core(text: &str) -> bool {
    is_plain_call(text, 3)
}

fn is_call(text: &str) -> bool {
    text.len() > 3 && is_core(text)
}

fn is_report(text: &str) -> bool {
    let nine = |c| matches!(c, b'9' | b'N');
    matches!(text.as_bytes(), [b'1'..=b'5', b, c] if (matches!(b, b'1'..=b'9') || nine(*b)) && nine(*c))
}

fn is_number(text: &str) -> bool {
    let digits = text.strip_suffix(|c: char| c.is_ascii_uppercase()).unwrap_or(text);
    !digits.is_empty() && digits.bytes().all(|c| c.is_ascii_digit())
}

/// Whether a callsign has taken letters from the DE between it and the next one.
fn runs_on(piece: &str, rest: &str, spaced: bool) -> bool {
    let (call, next) = if let Some(call) = piece.strip_suffix("DE") {
        (call, rest)
    } else if let (Some(call), Some(next), false) = (piece.strip_suffix('D'), rest.strip_prefix('E'), spaced) {
        (call, next)
    } else {
        return false;
    };
    is_core(call) && starts_call(next) && !next.starts_with(call)
}

/// Whether a callsign that is heard on its own elsewhere has run together with the TU after it.
fn closes(piece: &str, heard: &Heard) -> bool {
    let call = piece.strip_suffix(CLOSING);
    call.is_some_and(|call| !heard.contains_key(piece) && is_call(call) && heard.contains_key(call))
}

/// The length of the callsign heard on its own elsewhere that some letters start with, if any.
fn known(rest: &str, heard: &Heard) -> Option<usize> {
    let calls = [6, 5, 4].map(|n| &rest[..n.min(rest.len())]);
    calls.into_iter().find(|call| is_call(call) && heard.contains_key(*call)).map(str::len)
}

/// Whether the text ends with such a callsign, so that its last letters aren't a DE.
fn ends_known(text: &str, heard: &Heard) -> bool {
    let calls = [6, 5, 4].map(|n: usize| &text[text.len().saturating_sub(n)..]);
    calls.into_iter().any(|call| is_call(call) && heard.contains_key(call))
}

/// How unlikely a word is, with those heard on their own elsewhere in the conversation more likely, and whether it is
/// not known.
fn cost_of(text: &str, heard: &Heard, given: &HashSet<String>, alone: bool, split: bool) -> (f64, bool) {
    // These end the word before them.
    if text.len() > 1
        && let Some(word) = text.strip_suffix(['?', '.', ','])
    {
        return cost_of(word, heard, given, alone, split);
    }
    // Often sent as a word of their own.
    if alone && matches!(text, "A" | "E" | "K" | "R" | "U") {
        return (1.5, false);
    }
    let listed = ABBREVIATIONS.contains(text) || VOCABULARY.contains(text);
    // Any other English word is less likely than those of the hobby.
    if !listed && is_word(text) {
        return (if split { 2.0 + JOINED } else { 2.0 }, false);
    }
    if listed {
        let cost = match text.len() {
            1 => 3.5,
            2 => 2.0,
            _ => 1.0,
        };
        return (cost, false);
    }
    if is_report(text) {
        return (1.5, false);
    }
    if is_core(without_additions(text)) {
        return (2.0, false);
    }
    if is_number(text) {
        return (2.5, false);
    }
    if !split && given.contains(text) {
        return (INTRODUCED, false);
    }
    let times = heard.get(text).copied().unwrap_or(0);
    if text.len() > 3 && times > 1 {
        return (10.0, false);
    }
    // In one piece elsewhere, so the spaces inside it are likely wrong here.
    if split && text.len() > 4 && times > 0 {
        return (5.0, false);
    }
    (3.0 + 1.6 * text.len() as f64, true)
}

struct Spacing<'a> {
    letters: &'a [Letter],
    heard: Heard,
    given: HashSet<String>,
    out: Spaced,
}

impl Spacing<'_> {
    fn keep(&mut self, i: usize) {
        self.out.letters.push(self.letters[i].clone());
        self.out.from.push(Some(i));
    }

    /// Puts the spaces into one stretch, given where its letters are.
    fn settle(&mut self, at: &[usize]) {
        let (letters, heard, given) = (self.letters, &self.heard, &self.given);
        let len = at.len();
        let text: String = at.iter().map(|&i| letters[i].char).collect();
        let spaced: Vec<bool> = at.iter().enumerate().map(|(k, &i)| k > 0 && letters[i - 1].char == ' ').collect();
        // Standard gaps are 3 dits between letters and 7 between words.
        let longer: Vec<f64> = at
            .iter()
            .map(|&i| {
                let dit = letters[i].dit.filter(|&dit| dit != 0.0);
                dit.map_or(0.0, |dit| ((letters[i].gap / dit - 4.0) / 2.0).clamp(-1.0, 1.5))
            })
            .collect();
        let added = |k: usize| k > 0 && k < len && !spaced[k];
        let mut best = vec![0.0; len + 1];
        let mut back = vec![0; len + 1];
        for end in 1..=len {
            best[end] = f64::INFINITY;
            let (mut dropped, mut glued) = (0.0, 0.0);
            for start in (end.saturating_sub(LONGEST)..end).rev() {
                let (piece, rest) = (&text[start..end], &text[end..]);
                let apart = end < len && spaced[end];
                let alone = (start == 0 || spaced[start]) && (end == len || spaced[end]);
                let (cost, strange) = cost_of(piece, heard, given, alone, dropped > 0.0);
                let cut = if runs_on(piece, rest, apart) || closes(piece, heard) { RUN_ON } else { 0.0 };
                let signs =
                    piece == "DE" && added(start) && known(rest, heard).is_some() && !ends_known(&text[..end], heard);
                let broken = added(end)
                    && !(is_call(piece) && heard.contains_key(piece))
                    && known(&text[start..], heard).unwrap_or(0) > piece.len();
                let dear = &text[back[start]..start] == DEAR && piece.len() > 3;
                let odd = strange && ((added(start) && !dear) || added(end));
                let total = best[start]
                    + if dear && strange { cost / 2.0 } else { cost }
                    + if odd { STRANGE } else { 0.0 }
                    + cut
                    - if signs { SIGNS } else { 0.0 }
                    + if broken { BROKEN } else { 0.0 }
                    + dropped
                    + if strange { glued } else { 0.0 }
                    + if added(start) { ADD - longer[start] } else { 0.0 };
                if total < best[end] {
                    best[end] = total;
                    back[end] = start;
                }
                if spaced[start] {
                    dropped += DROP + longer[start];
                    glued += GLUED;
                }
            }
        }
        let mut begins = vec![false; len + 1];
        let mut end = len;
        while end > 0 {
            end = back[end];
            begins[end] = true;
        }
        for (k, &i) in at.iter().enumerate() {
            if k > 0 && begins[k] {
                if spaced[k] {
                    self.keep(i - 1);
                } else {
                    let (utc, gap) = (letters[i - 1].utc, letters[i].gap);
                    self.out.letters.push(Letter { char: ' ', utc, gap, hz: None, level: None, dit: None, sure: None });
                    self.out.from.push(None);
                }
            }
            self.keep(i);
        }
    }
}

/// Many operators run words together or leave gaps inside them. This moves the spaces to where they make words.
pub fn respace(letters: &[Letter], readings: &[Reading]) -> Spaced {
    let mut heard = Heard::new();
    let mut given = HashSet::new();
    let mut introduced = false;
    for word in letters.split(|l| l.char == ' ') {
        let word: String = word.iter().map(|l| l.char).collect();
        if introduced && (4..=12).contains(&word.len()) && word.bytes().all(|c| c.is_ascii_uppercase()) {
            given.insert(word.clone());
        }
        introduced = INTRODUCES.contains(&&*word) || (introduced && BETWEEN.contains(&&*word));
        if !word.is_empty() {
            *heard.entry(word).or_default() += 1;
        }
    }
    let out = Spaced { letters: Vec::with_capacity(letters.len()), from: Vec::with_capacity(letters.len()) };
    let mut spacing = Spacing { letters, heard, given, out };
    let mut stretch: Vec<usize> = Vec::new();
    for (i, l) in letters.iter().enumerate() {
        if l.char == ' ' {
            continue;
        }
        let starts = readings.get(i).is_some_and(|r| r.start > SURE);
        if !stretch.is_empty() && (l.gap > REST || (l.gap > PAUSE && starts)) {
            spacing.settle(&stretch);
            if letters[i - 1].char == ' ' {
                spacing.keep(i - 1);
            }
            stretch.clear();
        }
        stretch.push(i);
    }
    spacing.settle(&stretch);
    if letters.last().is_some_and(|l| l.char == ' ') {
        spacing.keep(letters.len() - 1);
    }
    spacing.out
}

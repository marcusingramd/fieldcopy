use serde::Serialize;

use super::converse::Word;
use super::reading::Label;
use super::words::{MEANINGS, PHRASES, unit};

/// Explained when sent, but too short to tell where a word ends.
fn short(word: &str) -> Option<&'static str> {
    Some(match word {
        "LP" => "long path",
        "SP" => "short path",
        "OT" => "old timer",
        "RX" => "receiver",
        "TX" => "transmitter",
        "B4" => "before",
        _ => return None,
    })
}

fn in_place(word: &str) -> Option<&'static str> {
    Some(match word {
        "KM" => "km",
        "OF" => "of",
        "N" => "north",
        "S" => "south",
        "E" => "east",
        "W" => "west",
        _ => return None,
    })
}

const MARKS: [char; 3] = ['?', '.', ','];

/// Common English words, which would shout in capitals, and names, which keep their first capital.
fn title(text: &str) -> String {
    let mut inside = false;
    let lower = |c: char| {
        let after = std::mem::replace(&mut inside, c.is_ascii_uppercase());
        if after { c.to_ascii_lowercase() } else { c }
    };
    text.chars().map(lower).collect()
}

/// Ends with the same mark as was sent.
fn ended(written: &str, sent: &str) -> String {
    let mark = sent.chars().last().filter(|c| MARKS.contains(c));
    match mark {
        Some(mark) if !written.ends_with(mark) => format!("{written}{mark}"),
        _ => written.to_owned(),
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Piece {
    pub text: String,
    pub sure: String,
    pub label: Label,
}

/// Written out, a word is as sure as its least sure letter.
fn spread(text: &str, sure: &str) -> String {
    let least = sure.chars().min().unwrap_or('9');
    text.chars().map(|_| least).collect()
}

/// Sent twice alike, so the surer reading of each letter counts.
fn surest(a: &str, b: &str) -> String {
    if a.len() == b.len() { a.chars().zip(b.chars()).map(|(x, y)| x.max(y)).collect() } else { a.to_owned() }
}

/// Writes abbreviations out in full. Callsigns, reports and anything with a digit stay as sent.
pub fn plain(sent: &[Word]) -> Vec<Piece> {
    let read = |w: &Word| match &w.meant {
        Some(meant) => Piece { text: meant.text.clone(), sure: meant.sure.clone(), label: w.label },
        None => Piece { text: w.text.clone(), sure: w.sure.clone(), label: w.label },
    };
    let words: Vec<Piece> = sent.iter().map(read).collect();
    let mut out: Vec<Piece> = Vec::new();
    let mut i = 0;
    while i < words.len() {
        let Piece { text, sure, label } = &words[i];
        let label = *label;
        let digits = label == Label::Report && text.starts_with(|c: char| c.is_ascii_digit());
        let sent = if digits { text.replace('N', "9") } else { text.clone() };
        if label != Label::Other
            && let Some(last) = out.last_mut()
            && last.label == label
            && ((i > 0 && words[i - 1].text == *text) || last.text == sent)
        {
            // Said twice to be sure it is heard.
            last.sure = surest(&last.sure, sure);
            i += 1;
            continue;
        }
        if label != Label::Other {
            let piece = match (label, in_place(text)) {
                (Label::Name | Label::Place, Some(word)) => (word.to_owned(), spread(word, sure)),
                (Label::Name | Label::Place, None) => (title(text), sure.clone()),
                _ => (sent, sure.clone()),
            };
            out.push(Piece { text: piece.0, sure: piece.1, label });
            i += 1;
            continue;
        }
        let phrase = PHRASES.iter().find(|(sent, _)| {
            sent.iter().enumerate().all(|(k, w)| {
                words.get(i + k).is_some_and(|word| {
                    let whole = word.text.as_str();
                    let bare = if k == sent.len() - 1 { whole.strip_suffix(MARKS).unwrap_or(whole) } else { whole };
                    word.label == Label::Other && bare == *w
                })
            })
        });
        if let Some((sent, means)) = phrase {
            let own = &words[i..i + sent.len()];
            let text = ended(means, &own[own.len() - 1].text);
            let sure: String = own.iter().map(|w| w.sure.as_str()).collect();
            out.push(Piece { sure: spread(&text, &sure), text, label });
            i += sent.len();
            continue;
        }
        let base = if text.len() > 1 { text.strip_suffix(MARKS).unwrap_or(text) } else { text };
        let meaning = MEANINGS.get(base);
        // Without a number before them, these are not units.
        let after_number = i > 0 && words[i - 1].text.ends_with(|c: char| c.is_ascii_digit());
        let written = if let Some(unit) = unit(base) {
            if after_number { unit } else { base }.to_owned()
        } else if let Some(word) = meaning.copied().or_else(|| short(base)) {
            word.to_owned()
        } else if base.bytes().any(|c| c.is_ascii_digit()) {
            base.to_owned()
        } else {
            base.to_lowercase()
        };
        i += 1;
        // Calling CQ several times is still one call.
        if meaning.is_some()
            && let Some(last) = out.last_mut()
            && last.text == written
        {
            last.sure = surest(&last.sure, &spread(&written, sure));
            continue;
        }
        let all = if base == text { written } else { ended(&written, text) };
        let same = all.to_lowercase() == text.to_lowercase();
        out.push(Piece { sure: if same { sure.clone() } else { spread(&all, sure) }, text: all, label });
    }
    // A break between subjects reads as the end of a sentence.
    let mut kept: Vec<Piece> = Vec::with_capacity(out.len());
    let mut marked = true;
    for p in out {
        let after = std::mem::replace(&mut marked, p.text.ends_with(MARKS));
        if !(matches!(p.text.as_str(), "." | ",") && after) {
            kept.push(p);
        }
    }
    let mut begins = true;
    for p in &mut kept {
        let first = std::mem::replace(&mut begins, p.text.ends_with(['.', '?']));
        if (first || p.text == "i")
            && let Some(c) = p.text.chars().next()
        {
            p.text.replace_range(..c.len_utf8(), &c.to_uppercase().to_string());
        }
    }
    kept
}

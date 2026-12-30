//! Lists of words, which the site has too.

use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

pub type Words = LazyLock<HashSet<&'static str>>;

macro_rules! file {
    ($name:literal) => {
        include_str!(concat!("../../../../src/decoder/words/", $name, ".txt"))
    };
}
macro_rules! words {
    ($text:expr) => {
        std::sync::LazyLock::new(|| $text.split_whitespace().collect())
    };
}
pub(super) use words;

static ENGLISH: Words = words!(file!("english"));
pub static VOCABULARY: Words = words!(file!("vocabulary"));
/// Ordinary words that are sometimes sent where a name could be. Leaves out those that are also names.
pub static ORDINARY: Words = words!(file!("ordinary"));

/// Several words that mean something together, longest first.
pub static PHRASES: LazyLock<Vec<(Vec<&str>, &str)>> = LazyLock::new(|| {
    let lines = file!("phrases").trim().lines();
    lines.filter_map(|l| l.split_once(" | ")).map(|(sent, means)| (sent.split(' ').collect(), means)).collect()
});

/// Abbreviations and what they mean.
pub static MEANINGS: LazyLock<HashMap<&str, &str>> =
    LazyLock::new(|| file!("abbreviations").trim().lines().filter_map(|l| l.split_once(' ')).collect());

pub fn unit(word: &str) -> Option<&'static str> {
    match word {
        "W" => Some("watts"),
        "C" => Some("°C"),
        "F" => Some("°F"),
        _ => None,
    }
}

pub static ABBREVIATIONS: Words = LazyLock::new(|| {
    let phrases = PHRASES.iter().flat_map(|(sent, _)| sent.iter().copied());
    ["W", "C", "F"].into_iter().chain(MEANINGS.keys().copied()).chain(phrases).collect()
});

/// Endings that the word list leaves out, with what they may have replaced.
const ENDINGS: [(&str, &[&str]); 8] = [
    ("IES", &["Y"]),
    ("IED", &["Y"]),
    ("ES", &[""]),
    ("S", &[""]),
    ("ED", &["", "E"]),
    ("ING", &["", "E"]),
    ("LY", &[""]),
    ("ER", &["", "E"]),
];

fn is_listed(word: &str) -> bool {
    VOCABULARY.contains(word) || ENGLISH.contains(word)
}

pub fn is_word(word: &str) -> bool {
    is_listed(word)
        || ENDINGS.iter().any(|(ending, before)| {
            word.len() > ending.len() + 2
                && word.strip_suffix(ending).is_some_and(|stem| before.iter().any(|b| is_listed(&format!("{stem}{b}"))))
        })
}

fn letters(s: &[u8]) -> bool {
    s.iter().all(u8::is_ascii_uppercase)
}

fn digits(s: &[u8]) -> bool {
    s.iter().all(u8::is_ascii_digit)
}

/// The ways to read the start of a text as the prefix and digits of a callsign, as what comes after.
fn after_prefix(s: &[u8]) -> impl Iterator<Item = &[u8]> {
    [1, 2].into_iter().flat_map(move |head| [1, 2].map(|count| (head, count))).filter_map(move |(head, count)| {
        let prefix = s.get(..head)?;
        let number = s.get(head..head + count)?;
        let known = letters(prefix) || (head == 2 && prefix.iter().any(u8::is_ascii_uppercase) && alnum(prefix));
        (known && digits(number)).then(|| &s[head + count..])
    })
}

fn alnum(s: &[u8]) -> bool {
    s.iter().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
}

/// A prefix, a digit and a suffix of so many letters at most.
pub fn is_plain_call(text: &str, most: usize) -> bool {
    after_prefix(text.as_bytes()).any(|rest| (1..=most).contains(&rest.len()) && letters(rest))
}

/// Whether a text starts as a callsign does.
pub fn starts_call(text: &str) -> bool {
    after_prefix(text.as_bytes()).any(|rest| rest.first().is_some_and(u8::is_ascii_uppercase))
}

fn is_addition(text: &str) -> bool {
    (1..=3).contains(&text.len()) && alnum(text.as_bytes())
}

/// As `is_plain_call`, perhaps with something before or after a slash.
pub fn is_call(text: &str) -> bool {
    let parts: Vec<&str> = text.split('/').collect();
    match parts[..] {
        [call] => is_plain_call(call, 4),
        [a, b] => (is_addition(a) && is_plain_call(b, 4)) || (is_plain_call(a, 4) && is_addition(b)),
        [a, call, b] => is_addition(a) && is_plain_call(call, 4) && is_addition(b),
        _ => false,
    }
}

/// Without what comes before and after a slash.
pub fn without_additions(text: &str) -> &str {
    let text = text.rsplit_once('/').filter(|(_, end)| is_addition(end)).map_or(text, |(rest, _)| rest);
    text.split_once('/').filter(|(start, _)| is_addition(start)).map_or(text, |(_, rest)| rest)
}

pub fn morse(c: u8) -> &'static str {
    match c {
        b'A' => ".-",
        b'B' => "-...",
        b'C' => "-.-.",
        b'D' => "-..",
        b'E' => ".",
        b'F' => "..-.",
        b'G' => "--.",
        b'H' => "....",
        b'I' => "..",
        b'J' => ".---",
        b'K' => "-.-",
        b'L' => ".-..",
        b'M' => "--",
        b'N' => "-.",
        b'O' => "---",
        b'P' => ".--.",
        b'Q' => "--.-",
        b'R' => ".-.",
        b'S' => "...",
        b'T' => "-",
        b'U' => "..-",
        b'V' => "...-",
        b'W' => ".--",
        b'X' => "-..-",
        b'Y' => "-.--",
        b'Z' => "--..",
        b'0' => "-----",
        b'1' => ".----",
        b'2' => "..---",
        b'3' => "...--",
        b'4' => "....-",
        b'5' => ".....",
        b'6' => "-....",
        b'7' => "--...",
        b'8' => "---..",
        b'9' => "----.",
        b'.' => ".-.-.-",
        b',' => "--..--",
        b'?' => "..--..",
        b'/' => "-..-.",
        b'=' => "-...-",
        _ => "",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_callsigns() {
        for call in ["K1ABC", "VK7WW", "9A1A", "R2D", "W2XYZ/P", "DL/K1ABC", "DL/K1ABC/QRP", "SV10ABC", "E77DX"] {
            assert!(is_call(call), "{call}");
        }
        for other in ["CQ", "599", "K1", "1234A", "K1ABCDE", "K1ABC/PORT", "ABC1D", "", "/", "K1ABC//P"] {
            assert!(!is_call(other), "{other}");
        }
        assert_eq!(without_additions("DL/K1ABC/P"), "K1ABC");
        assert!(starts_call("K1ABCDEW2XYZ") && !starts_call("DEK1"));
        assert!(is_word("WALKED") && is_word("STORIES") && !is_word("QXZ"));
    }
}

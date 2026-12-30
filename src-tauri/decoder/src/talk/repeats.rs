use std::collections::HashSet;
use std::sync::LazyLock;

use super::words::morse;
use crate::Copy;

pub fn distance(a: &str, b: &str) -> usize {
    let b = b.as_bytes();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.bytes().enumerate() {
        let mut before = i;
        row[0] = i + 1;
        for (j, &y) in b.iter().enumerate() {
            let best = (row[j + 1] + 1).min(row[j] + 1).min(before + usize::from(x != y));
            before = std::mem::replace(&mut row[j + 1], best);
        }
    }
    row[b.len()]
}

/// Whether two words could be the same one, read differently.
pub fn similar(a: &str, b: &str) -> bool {
    let (x, y) = (a.replace(' ', ""), b.replace(' ', ""));
    let most = x.len().max(y.len());
    x == y || (most > 2 && distance(&x, &y) <= (most / 3).max(1))
}

/// How often a letter is right for each digit of confidence. The model is surer than it should be.
fn right(sure: u8) -> f64 {
    match sure {
        b'9' => 0.97,
        b'6'.. => 0.7,
        _ => 0.5,
    }
}

// Scores are logarithms of how likely it is that something sent was read as it was.
/// For a wrong letter that is one signal away, and for any other.
const NEAR: f64 = -1.5;
const FAR: f64 = -4.0;
const MISSED: f64 = -4.0;
const EXTRA: f64 = -2.5;
/// A copy this far off says nothing, as it is probably something else.
const WORST: f64 = -10.0;

static ALIKE: LazyLock<Vec<bool>> = LazyLock::new(|| {
    let all = 0..128 * 128;
    all.map(|i| distance(morse((i / 128) as u8), morse((i % 128) as u8)) < 2).collect()
});

fn is_near(a: u8, b: u8) -> bool {
    a < 128 && b < 128 && ALIKE[a as usize * 128 + b as usize]
}

#[derive(Clone, Copy, PartialEq)]
struct Cell {
    char: u8,
    sure: u8,
    /// Whether a space comes before it.
    spaced: bool,
}

fn cells(copy: &Copy) -> Vec<Cell> {
    let (text, sure) = (copy.text.as_bytes(), copy.sure.as_bytes());
    let all = text.iter().enumerate().filter(|&(_, &char)| char != b' ');
    all.map(|(i, &char)| Cell {
        char,
        sure: sure.get(i).copied().unwrap_or(b'9'),
        spaced: i > 0 && text[i - 1] == b' ',
    })
    .collect()
}

fn step(sent: Cell, read: Cell) -> f64 {
    let p = right(read.sure);
    if sent.char == read.char {
        p.ln()
    } else {
        (1.0 - p).ln() + if is_near(sent.char, read.char) { NEAR } else { FAR }
    }
}

type Pair = (Option<usize>, Option<usize>);

/// How likely some letters were read as others, and which was read as which.
fn compare(sent: &[Cell], read: &[Cell]) -> (f64, Vec<Pair>) {
    let width = read.len() + 1;
    let mut best = vec![0.0; (sent.len() + 1) * width];
    for i in 0..=sent.len() {
        for j in 0..width {
            if i == 0 && j == 0 {
                continue;
            }
            let mut score = f64::NEG_INFINITY;
            if i > 0 {
                score = score.max(best[(i - 1) * width + j] + MISSED);
            }
            if j > 0 {
                score = score.max(best[i * width + j - 1] + EXTRA + (1.0 - right(read[j - 1].sure)).ln() / 2.0);
            }
            if i > 0 && j > 0 {
                score = score.max(best[(i - 1) * width + j - 1] + step(sent[i - 1], read[j - 1]));
            }
            best[i * width + j] = score;
        }
    }
    let mut pairs = Vec::new();
    let (mut i, mut j) = (sent.len(), read.len());
    while i > 0 || j > 0 {
        let here = best[i * width + j];
        if i > 0 && j > 0 && here == best[(i - 1) * width + j - 1] + step(sent[i - 1], read[j - 1]) {
            (i, j) = (i - 1, j - 1);
            pairs.push((Some(i), Some(j)));
        } else if i > 0 && here == best[(i - 1) * width + j] + MISSED {
            i -= 1;
            pairs.push((Some(i), None));
        } else {
            j -= 1;
            pairs.push((None, Some(j)));
        }
    }
    pairs.reverse();
    (best[best.len() - 1], pairs)
}

fn text_of(list: &[Cell]) -> String {
    let mut text = String::new();
    for (i, c) in list.iter().enumerate() {
        if c.spaced && i > 0 {
            text.push(' ');
        }
        text.push(c.char as char);
    }
    text
}

/// The latest copies say enough, and keep the time in check.
const MOST: usize = 24;

struct Search<'a> {
    copies: Vec<Vec<Cell>>,
    worth: &'a dyn Fn(&str) -> f64,
    tried: HashSet<String>,
    best: Vec<Cell>,
    score: f64,
}

impl Search<'_> {
    fn attempt(&mut self, sent: Vec<Cell>, margin: f64) {
        let text = text_of(&sent);
        if sent.is_empty() || self.tried.contains(&text) {
            return;
        }
        let worth = (self.worth)(&text);
        self.tried.insert(text);
        let points = self.copies.iter().fold(worth, |sum, read| sum + compare(&sent, read).0.max(WORST));
        if points > self.score + margin {
            self.score = points;
            self.best = sent;
        }
    }
}

/// What was most likely sent, given several readings of it. It can be better than each of them, as every letter can
/// come from another one. `worth` is added for a text that is likely in itself.
pub fn likeliest(all: &[Copy], worth: &dyn Fn(&str) -> f64) -> Option<Copy> {
    let copies: Vec<Vec<Cell>> = all[all.len().saturating_sub(MOST)..].iter().map(cells).collect();
    let best = copies.first()?.clone();
    let mut search = Search { copies, worth, tried: HashSet::new(), best, score: f64::NEG_INFINITY };
    // Of two that are about as likely, the latest.
    for i in (0..search.copies.len()).rev() {
        search.attempt(search.copies[i].clone(), 1.0);
    }
    // Then letter by letter, with what the other copies have there.
    loop {
        let from = search.best.clone();
        for k in 0..search.copies.len() {
            let read = search.copies[k].clone();
            let (fits, pairs) = compare(&from, &read);
            if fits <= WORST {
                continue;
            }
            let mut at = 0;
            for (i, j) in pairs {
                if let Some(i) = i {
                    at = i + 1;
                }
                let mut next = from.clone();
                match (i, j) {
                    (Some(i), Some(j)) if from[i].char == read[j].char => continue,
                    (Some(i), Some(j)) => next[i] = Cell { spaced: from[i].spaced, ..read[j] },
                    (Some(i), None) => drop(next.remove(i)),
                    (None, Some(j)) => next.insert(at, read[j]),
                    (None, None) => continue,
                }
                search.attempt(next, 0.5);
            }
        }
        if search.best == from {
            break;
        }
    }
    // Each letter is as sure as the surest copy that has it.
    let best = search.best;
    let mut sure: Vec<u8> = best.iter().map(|c| c.sure).collect();
    for read in &search.copies {
        for pair in compare(&best, read).1 {
            if let (Some(i), Some(j)) = pair
                && best[i].char == read[j].char
            {
                sure[i] = sure[i].max(read[j].sure);
            }
        }
    }
    let mut marks = String::new();
    for (i, c) in best.iter().enumerate() {
        if c.spaced && i > 0 {
            marks.push('9');
        }
        marks.push(sure[i] as char);
    }
    Some(Copy { text: text_of(&best), sure: marks })
}

fn whole(part: &[Copy]) -> Copy {
    let join = |of: fn(&Copy) -> &str, by: &str| part.iter().map(of).collect::<Vec<_>>().join(by);
    Copy { text: join(|w| &w.text, " "), sure: join(|w| &w.sure, "9") }
}

/// Splits something of several words into the times it was sent, if it was sent more than once.
pub fn copies_of(words: &[Copy]) -> Vec<Copy> {
    for count in (2..=words.len()).rev() {
        if let Some(parts) = split(words, count) {
            return parts.into_iter().map(whole).collect();
        }
    }
    vec![whole(words)]
}

/// Splits words into so many parts that are alike, which can have spaces in other places.
fn split(words: &[Copy], count: usize) -> Option<Vec<&[Copy]>> {
    let size = words.iter().map(|w| w.text.len()).sum::<usize>() as f64 / count as f64;
    let mut cuts = vec![0];
    let mut letters = 0;
    for (i, w) in words.iter().enumerate() {
        let middle = letters as f64 + w.text.len() as f64 / 2.0;
        if cuts.len() < count && letters > 0 && middle > size * cuts.len() as f64 {
            cuts.push(i);
        }
        letters += w.text.len();
    }
    if cuts.len() < count {
        return None;
    }
    cuts.push(words.len());
    let parts: Vec<&[Copy]> = cuts.windows(2).map(|w| &words[w[0]..w[1]]).collect();
    let texts: Vec<String> = parts.iter().map(|p| p.iter().map(|w| w.text.as_str()).collect()).collect();
    let alike = texts.iter().all(|t| t.len() > 1) && texts.windows(2).all(|w| similar(&w[1], &w[0]));
    alike.then_some(parts)
}

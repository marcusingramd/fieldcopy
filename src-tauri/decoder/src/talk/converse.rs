use std::collections::HashSet;
use std::ops::Range;

use serde::Serialize;

use super::middle;
use super::reading::{Label, Reading, VOICE};
use super::repeats::{copies_of, distance, likeliest, similar};
use super::spacing::Spaced;
use super::words::{ABBREVIATIONS, ORDINARY, Words, is_call, is_word, morse, words};
use crate::{Copy, Letter};

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Word {
    pub text: String,
    pub sure: String,
    pub label: Label,
    /// What it most likely was, going by the other times it was sent.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meant: Option<Copy>,
}

impl Word {
    fn copy(&self) -> Copy {
        Copy { text: self.text.clone(), sure: self.sure.clone() }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Station {
    pub id: usize,
    pub call: Option<String>,
    pub name: Option<String>,
    pub place: Option<String>,
    /// The latest report it was given.
    pub report: Option<String>,
    pub hz: Option<f64>,
    pub wpm: Option<f64>,
}

/// Something that a station sent.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Turn {
    /// Position of its first letter, which stays the same as more is heard.
    pub id: usize,
    pub station: usize,
    /// When it started and ended, in milliseconds since 1970.
    pub from: f64,
    pub to: f64,
    pub words: Vec<Word>,
    pub hz: Option<f64>,
    pub wpm: Option<f64>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Conversation {
    pub stations: Vec<Station>,
    pub messages: Vec<Turn>,
}

/// Seconds of silence after which the same station's text starts a new message.
const REST: f64 = 6.0;
const SURE: f32 = 0.5;
/// From training: how alike two voices are, as the odds that they are the same station.
const VOICE_SCALE: f64 = 6.0;
/// Without good reason to tell them apart, the station that last spoke is not the one that starts now.
const TURN: f64 = 4.0;
const SAME_CALL: f64 = 7.0;
const OTHER_CALL: f64 = 6.0;
const PITCH_APART: f64 = 6.0;
/// Decibels above the noise. Fading moves one station about this much.
const FADES: f64 = 8.0;
const LEVEL_APART: f64 = 5.0;
const PACE_APART: f64 = 4.0;
/// For two stations with the same callsign to be one: in Hz, and in doublings of the speed.
const SAME_PITCH: f64 = 1.5;
const SAME_PACE: f64 = 0.15;
/// What an unsigned callsign counts for.
const UNSIGNED: f64 = 0.4;
/// Turns with little to go by only become a new station if they fit none at all.
const UNCLEAR: f64 = -4.0;
const PASSES: usize = 3;
/// What it is worth that a callsign, name or report is likely in itself, in the scores of `likeliest`.
const VALID: f64 = 6.0;
/// The confidence of a letter that comes from another time it was sent.
const UNSURE: char = '6';

fn in_morse(text: &str) -> String {
    text.bytes().map(morse).collect()
}

/// Whether two callsigns, one perhaps misread, are the same.
fn same_call(a: &str, b: &str) -> bool {
    let apart = distance(a, b);
    // Short callsigns are close to each other, but a letter can be left out of a longer one.
    if a.len().max(b.len()) < 5 {
        return apart == 0;
    }
    // Two wrong letters can come from one slip, as V sent as IU.
    apart < 2 || (apart == 2 && distance(&in_morse(a), &in_morse(b)) <= 2)
}

/// The most common of several readings of the same callsign.
fn agreed<'a>(values: impl IntoIterator<Item = &'a String>) -> Option<&'a str> {
    let mut votes: Vec<(&str, u32)> = Vec::new();
    for v in values {
        let count = if is_call(v) { 3 } else { 1 };
        match votes.iter_mut().find(|(text, _)| text == v) {
            Some((_, n)) => *n += count,
            None => votes.push((v, count)),
        }
    }
    votes.into_iter().max_by_key(|&(_, n)| n).map(|(v, _)| v)
}

/// Never a name or place, whatever the model makes of them.
static PLAIN: Words = words!("NAME OP QTH RST UR HR IS HW BT AR SK KN BK DE ES FB TU TNX R K RIG ANT WX PWR NR");
/// Words that come right before someone's own name.
static CUES: Words = words!("NAME OP NM HANDLE");
/// Words that are followed by a thing, not by someone's name.
static LINKS: Words =
    words!("A AN THE ON IN AT OF INTO WITH BY MY UR YOUR OUR HIS HER THIS THAT NO ANY SOME I WE N S E W");
static SPOTS: Words = words!("PLACE TOWN VILLAGE CITY SUBURB");
/// What comes between QTH and a place.
static NEARBY: Words = words!("IS HR NR NEAR IN");
/// What can be a name or a place when it comes before IS. Of anything else, as in DINNER IS RDY, it says what it is like.
static SUBJECTS: Words = words!("NAME OP NM HANDLE HR QTH THIS IT");
/// Ordinary words that are also in the names of places, at the end and at the start.
static PARTS: Words = words!("TOWN CITY LAKE HILL HILLS RIVER PARK BEACH ISLAND VALLEY SPRINGS FALLS");
static FIRST: Words = words!("ST SAN SANTA NEW OLD FORT PORT LOS LAS LA EL CAPE LAKE MOUNT MT NORTH SOUTH EAST WEST");
/// Parts of the United States, as in PORTLAND OR, and those that are more often something else when sent twice.
static STATES: Words = words!(
    "AL AK AZ AR CA CO CT DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN MO MS MT NC ND NE NH NJ NM NV NY OH OK OR PA RI SC SD TN TX UT VA VT WA WI WV WY"
);
static UNLIKELY: Words = words!("AL AR DE GA HI IN LA ME NM OH OK");
/// How far a place is from one that is better known, as in 15 KM N OF LAUNCESTON.
static WAYS: Words = words!("KM KMS MI MILES N S E W NE NW SE SW NORTH SOUTH EAST WEST");
/// Words that come before someone's own name.
static INTRODUCES: Words = words!("NAME OP NM HANDLE IS HR AM");
static SIGNS: Words = words!("DE CQ TEST");

/// The text of the words, by their place.
struct Texts(Vec<String>);

impl Texts {
    fn at(&self, i: usize) -> &str {
        self.0.get(i).map_or("", |t| t.as_str())
    }

    /// The word so many places before another.
    fn back(&self, i: usize, count: usize) -> &str {
        i.checked_sub(count).map_or("", |i| self.at(i))
    }

    /// The place of the word before, or before that when a name is sent several times.
    fn before(&self, i: usize) -> Option<usize> {
        let first = (0..i).rev().take_while(|&k| self.0[k] == self.0[i]).last().unwrap_or(i);
        first.checked_sub(1)
    }

    fn text_before(&self, i: usize) -> &str {
        self.before(i).map_or("", |k| self.at(k))
    }

    fn is_cued(&self, i: usize) -> bool {
        is_named(self.text_before(i))
    }

    /// Whether IS says what something else is like, as in DINNER IS RDY.
    fn is_like(&self, i: usize) -> bool {
        let subject = match self.before(i) {
            Some(k) if self.at(k) == "IS" => self.back(k, 1),
            _ => "",
        };
        subject.len() > 1
            && !SUBJECTS.contains(subject)
            && !is_named(subject)
            && (is_known(subject) || is_word(subject))
    }

    /// How many words are sent and then sent again, as names and places often are.
    fn twice(&self, from: usize) -> usize {
        let again =
            |n: usize| from + 2 * n <= self.0.len() && (from..from + n).all(|k| is_alike(self.at(k), self.at(k + n)));
        [3, 2, 1].into_iter().find(|&n| again(n)).unwrap_or(0)
    }

    fn can_be_place(&self, i: usize) -> bool {
        let text = self.at(i);
        text.len() > 2 && text.bytes().all(|c| c.is_ascii_uppercase()) && !is_known(text)
    }

    fn in_two(&self, i: usize) -> bool {
        FIRST.contains(self.at(i)) && self.can_be_place(i + 1)
    }

    fn starts_place(&self, i: usize) -> bool {
        self.can_be_place(i) || self.in_two(i)
    }

    /// The words that belong to the place that starts here.
    fn place_from(&self, i: usize) -> Range<usize> {
        let count = match self.twice(i) {
            0 if self.in_two(i) => 2 + usize::from(PARTS.contains(self.at(i + 2))),
            0 => 1,
            n => n * 2,
        };
        i..(i + count).min(self.0.len())
    }
}

fn is_named(word: &str) -> bool {
    CUES.contains(word) || (word.len() > 2 && !ORDINARY.contains(word) && distance(word, "NAME") < 2)
}

fn is_known(text: &str) -> bool {
    ORDINARY.contains(text) || ABBREVIATIONS.contains(text) || PLAIN.contains(text)
}

fn is_alike(a: &str, b: &str) -> bool {
    a == b || (a.len().min(b.len()) > 3 && distance(a, b) < 2)
}

/// The model sometimes takes an ordinary word for a name or a place. Those go back to being ordinary, unless they
/// follow a word such as NAME or were given as a name elsewhere in the conversation.
fn check_labels(letters: &[Letter], read: &[Reading]) -> Vec<Reading> {
    let mut texts = Texts(Vec::new());
    let mut labels: Vec<Label> = Vec::new();
    let mut ranges: Vec<Range<usize>> = Vec::new();
    let mut i = 0;
    while i < letters.len() {
        let end = letters[i..].iter().position(|l| l.char == ' ').map_or(letters.len(), |n| i + n);
        for word in to_words(&letters[i..end], &read[i..end]) {
            texts.0.push(word.text);
            labels.push(word.label);
            ranges.push(i..end);
        }
        i = end + 1;
    }
    let len = labels.len();
    let mut checked = read.to_vec();
    let mut set = |labels: &mut [Label], words: Range<usize>, label: Label| {
        for i in words {
            labels[i] = label;
            for reading in &mut checked[ranges[i].clone()] {
                reading.label = label;
            }
        }
    };

    for i in 0..len {
        let text = texts.at(i);
        if text == "QTH" {
            let mut at = i + 1;
            while NEARBY.contains(texts.at(at)) {
                at += 1;
            }
            if texts.starts_place(at) || STATES.contains(texts.at(at)) {
                set(&mut labels, texts.place_from(at), Label::Place);
            }
        }
        if STATES.contains(text) && !matches!(labels[i], Label::Name | Label::Place) {
            let pair = texts.at(i + 1) == text && !UNLIKELY.contains(text);
            if pair || (texts.back(i, 1) == "IN" && text != "DE") {
                set(&mut labels, texts.place_from(i), Label::Place);
            }
        }
        // A place can follow a name with nothing in between, as in NAME KEN KEN TOKYO TOKYO.
        let mut cue = texts.before(i);
        while let Some(k) = cue.filter(|&k| matches!(texts.at(k), "IS" | "HR")) {
            cue = k.checked_sub(1);
        }
        let next = texts.at(i + 1);
        if !cue.is_some_and(|k| is_named(texts.at(k)))
            || labels[i] != Label::Name
            || next == text
            || !texts.starts_place(i + 1)
            || distance(text, next) < 2
        {
            continue;
        }
        let again = is_alike(texts.back(i, 1), text);
        let is_new = if labels[i + 1] == Label::Name {
            next[..next.len().min(2)] != text[..text.len().min(2)]
        } else {
            !is_word(next)
        };
        if texts.twice(i + 1) > 0 || texts.in_two(i + 1) || (again && is_new) {
            set(&mut labels, texts.place_from(i + 1), Label::Place);
        }
    }

    let given: HashSet<&str> = (0..len)
        .filter(|&i| {
            let introduced =
                || matches!(texts.text_before(i), "IS" | "HR") && !ORDINARY.contains(texts.at(i)) && !texts.is_like(i);
            labels[i] == Label::Name && (texts.is_cued(i) || introduced())
        })
        .map(|i| texts.at(i))
        .collect();
    let is_given = |text: &str| {
        given.contains(text)
            || (text.len() > 3 && !ORDINARY.contains(text) && given.iter().any(|n| distance(n, text) < 2))
    };

    for i in 0..len {
        let text = texts.at(i);
        let is_marked = matches!(labels[i], Label::Name | Label::Place);
        // As in HR SNOWING NW.
        let is_news = || {
            let before = texts.before(i).filter(|&k| texts.at(k) == "HR");
            labels[i] == Label::Place && before.is_some_and(|k| texts.back(k, 1) != "QTH") && is_word(text)
        };
        let is_ordinary = || {
            labels[i] == Label::Name
                && !texts.is_cued(i)
                && !is_given(text)
                && (is_known(text) || LINKS.contains(texts.text_before(i)))
        };
        if (is_marked && texts.is_like(i) && !given.contains(text)) || is_news() || is_ordinary() {
            set(&mut labels, i..i + 1, Label::Other);
        }
    }

    let mut i = 0;
    while i < len {
        let mut end = (i..len).find(|&k| labels[k] != Label::Place).unwrap_or(len);
        // As in KANSAS CITY.
        if end > i
            && end < len
            && labels[end] == Label::Other
            && PARTS.contains(texts.at(end))
            && texts.at(end + 1) != "IS"
        {
            set(&mut labels, end..end + 1, Label::Place);
            end += 1;
        }
        // What follows a place that was sent twice is something else, and so are ordinary words after it.
        let count = texts.twice(i) * 2;
        let after = i + count;
        let another = texts.twice(after) > 0 && (texts.starts_place(after) || STATES.contains(texts.at(after)));
        if count > 0 && after < end && !another {
            set(&mut labels, after..end, Label::Other);
            end = after;
        }
        let is_extra = |word: &str| is_known(word) && !STATES.contains(word) && !PARTS.contains(word);
        while end > i + 1 && (is_extra(texts.at(end - 1)) || texts.at(end) == "IS") {
            end -= 1;
            set(&mut labels, end..end + 1, Label::Other);
        }
        // As in GRASS IS WET.
        let before = texts.back(i, 1);
        let is_subject = end == i + 1
            && texts.at(end) == "IS"
            && is_word(texts.at(i))
            && !NEARBY.contains(before)
            && before != "QTH";
        if is_subject || (i..end).all(|k| ORDINARY.contains(texts.at(k)) && !STATES.contains(texts.at(k))) {
            set(&mut labels, i..end, Label::Other);
        }
        // A name that follows is a place, and is often sent twice.
        if texts.at(i) == "CALLED" && SPOTS.contains(before) && labels.get(i + 1) == Some(&Label::Other) {
            let count = (texts.twice(i + 1) * 2).max(1);
            set(&mut labels, i + 1..(i + 1 + count).min(len), Label::Place);
        }
        i = end.max(i + 1);
    }
    checked
}

/// Joins the letters of each word, and gives it the label most of its letters have.
fn to_words(letters: &[Letter], readings: &[Reading]) -> Vec<Word> {
    let mut words = Vec::new();
    let mut from = 0;
    for part in letters.split(|l| l.char == ' ') {
        let own = from..from + part.len();
        from = own.end + 1;
        if part.is_empty() {
            continue;
        }
        let mut votes: Vec<(Label, usize)> = Vec::new();
        for r in &readings[own] {
            match votes.iter_mut().find(|v| v.0 == r.label) {
                Some(v) => v.1 += 1,
                None => votes.push((r.label, 1)),
            }
        }
        let label = votes.into_iter().reduce(|a, b| if b.1 > a.1 { b } else { a }).map_or(Label::Other, |v| v.0);
        let mut copy = Copy::default();
        for l in part {
            copy.add(l.char, l.sure.unwrap_or(1.0));
        }
        let plain = label != Label::Report && PLAIN.contains(copy.text.as_str());
        words.push(Word {
            text: copy.text,
            sure: copy.sure,
            label: if plain { Label::Other } else { label },
            meant: None,
        });
    }
    words
}

/// Words of one kind that belong together, such as the parts of a place or of a callsign sent with a gap.
struct Group {
    copy: Copy,
    at: usize,
    words: Vec<Copy>,
}

fn groups(words: &[Word], label: Label, joiner: &str) -> Vec<Group> {
    let mut out: Vec<Group> = Vec::new();
    for (i, w) in words.iter().enumerate().filter(|(_, w)| w.label == label) {
        if i > 0
            && words[i - 1].label == label
            // The same thing is often sent twice.
            && w.text != words[i - 1].text
            && let Some(last) = out.last_mut()
            && (!joiner.is_empty()
                || (!is_call(&last.copy.text) && is_call(&format!("{}{}", last.copy.text, w.text))))
        {
            last.copy.text += joiner;
            last.copy.sure += if joiner.is_empty() { "" } else { "9" };
            last.copy.append(&w.copy());
            last.words.push(w.copy());
        } else {
            out.push(Group { copy: w.copy(), at: i, words: vec![w.copy()] });
        }
    }
    out
}

/// The signal reports in some words. One can be sent with a gap in it, and is often sent twice.
fn reports(words: &[Word]) -> Vec<Copy> {
    let mut out = Vec::new();
    let mut part = Copy::default();
    for w in words {
        if w.label != Label::Report {
            part = Copy::default();
            continue;
        }
        if w.text.len() >= 3 || part.text.len() >= 3 {
            part = Copy::default();
        }
        part.text += &w.text.replace('N', "9");
        part.sure += &w.sure;
        if part.text.len() == 3 {
            out.push(part.clone());
        }
    }
    out
}

fn is_report(text: &str) -> bool {
    matches!(text.as_bytes(), [b'1'..=b'5', b'1'..=b'9', b'9'])
}

/// What was sent from where a station seems to start until the next one.
struct Part {
    first: usize,
    end: usize,
    words: Vec<Word>,
    voice: [f32; VOICE],
    hz: Option<f64>,
    /// Decibels above the noise.
    level: Option<f64>,
    /// Length of a dit, in doublings.
    pace: Option<f64>,
    /// Letters that could be measured.
    measured: usize,
    calls: Calls,
    station: Option<usize>,
}

/// The callsigns in a part.
struct Calls {
    /// Whether it gives its own callsign after DE, CQ or TEST.
    signed: bool,
    /// Those it gives as its own and as the other's.
    own: Vec<String>,
    other: Vec<String>,
    /// Every one, with how sure each letter is.
    all: Vec<Copy>,
}

/// Without a pause this long, in seconds, another station has to sound different.
const PAUSE: f64 = 1.0;
/// Letters either side of a start to compare.
const SIDE: usize = 10;
const ENOUGH: usize = 4;
/// In dits.
const QUICK: f64 = 4.5;

/// Whether two sounds are the same in every way. Different stations can be 1 Hz, 3 dB and a tenth in speed apart.
fn is_twin(hz: f64, level: f64, pace: f64) -> bool {
    hz / 1.2 + level / 5.0 + pace / 0.12 < 1.7
}

/// Whether the letters before and after a point could come from the same station, sending on without a pause.
fn carries_on(letters: &[Letter], from: usize, at: usize) -> bool {
    let gap = letters[at].gap;
    if gap > PAUSE {
        return false;
    }
    let after = &letters[at..(at + SIDE).min(letters.len())];
    let before = &letters[from.max(at.saturating_sub(SIDE)).min(at)..at];
    let quick = gap < middle(after.iter().filter_map(|l| l.dit)).unwrap_or(0.0) * QUICK;
    if at > 0 && letters[at - 1].char != ' ' && quick {
        return true;
    }
    let pair = |of: fn(&Letter) -> Option<f64>| {
        let side = |side: &[Letter]| {
            let known: Vec<f64> = side.iter().filter_map(of).collect();
            if known.len() < ENOUGH { None } else { middle(known) }
        };
        Some((side(before)?, side(after)?))
    };
    // Another station takes longer than the gap between two letters or words to answer.
    let (Some(hz), Some(level), Some(dit)) = (pair(|l| l.hz), pair(|l| l.level), pair(|l| l.dit)) else {
        return at > from && quick;
    };
    is_twin((hz.0 - hz.1).abs(), (level.0 - level.1).abs(), (dit.0 / dit.1).log2().abs())
}

/// Where each part begins. A likely start is moved to the beginning of its word.
fn starts(letters: &[Letter], readings: &[Reading]) -> Vec<usize> {
    let is_space = |i: Option<usize>| i.and_then(|i| letters.get(i)).is_some_and(|l| l.char == ' ');
    let start = |i: Option<usize>| i.and_then(|i| readings.get(i)).map_or(0.0, |r| r.start);
    let mut found: Vec<usize> = Vec::new();
    for i in 0..letters.len() {
        let p = readings[i].start;
        if p < SURE || p < start(i.checked_sub(1)) || p < start(Some(i + 1)) {
            continue;
        }
        let mut at = i;
        if is_space(Some(i)) {
            at += 1;
        } else if !is_space(i.checked_sub(1)) {
            if is_space(i.checked_sub(2)) {
                at -= 1;
            } else if is_space(Some(i + 1)) {
                at += 2;
            }
        }
        let last = found.last().copied();
        if at < letters.len() && Some(at) != last && !carries_on(letters, last.unwrap_or(0), at) {
            found.push(at);
        }
    }
    found
}

/// A callsign after DE is the sender's own. With one of those, any other callsign is someone else's.
fn callsigns(words: &[Word]) -> Calls {
    let own = groups(words, Label::From, "");
    let to = groups(words, Label::To, "");
    let signed: Vec<String> = own
        .iter()
        .filter(|g| {
            let before = words[..g.at].iter().rev().find(|w| w.text != g.copy.text);
            before.is_some_and(|w| SIGNS.contains(w.text.as_str())) && is_call(&g.copy.text)
        })
        .map(|g| g.copy.text.clone())
        .collect();
    let mine = |text: &str| signed.is_empty() || !is_call(text) || signed.iter().any(|s| same_call(s, text));
    let (own_calls, others): (Vec<String>, Vec<String>) =
        own.iter().map(|g| g.copy.text.clone()).partition(|text| mine(text));
    Calls {
        signed: !signed.is_empty(),
        own: own_calls,
        other: to.iter().map(|g| g.copy.text.clone()).chain(others).collect(),
        all: own.into_iter().chain(to).map(|g| g.copy).collect(),
    }
}

fn voice_of(readings: &[Reading]) -> [f32; VOICE] {
    let mut sum = [0f32; VOICE];
    for r in readings {
        for (total, x) in sum.iter_mut().zip(r.voice) {
            *total += x;
        }
    }
    let size = sum.iter().map(|&x| x as f64 * x as f64).sum::<f64>().sqrt();
    if size == 0.0 { sum } else { sum.map(|x| (x as f64 / size) as f32) }
}

fn alike(a: &Part, b: &Part) -> f64 {
    a.voice.iter().zip(b.voice).map(|(&x, y)| x as f64 * y as f64).sum::<f64>() * VOICE_SCALE
}

/// How far apart two parts are in something measured, or nothing if it was not measured in both.
fn apart(a: Option<f64>, b: Option<f64>) -> Option<f64> {
    Some((a? - b?).abs())
}

fn twin(a: &Part, b: &Part) -> bool {
    // A few letters do not show the speed well.
    let pace = if a.measured.min(b.measured) < ENOUGH { Some(0.0) } else { apart(a.pace, b.pace) };
    match (apart(a.hz, b.hz), apart(a.level, b.level), pace) {
        (Some(hz), Some(level), Some(pace)) => is_twin(hz, level, pace),
        _ => false,
    }
}

/// Points for how alike two parts sound, from what was measured.
fn sounds(part: &Part, others: &[&Part]) -> f64 {
    // The nearest in time, as some radios drift and signals fade.
    let enough = others.iter().filter(|o| o.measured >= ENOUGH.min(part.measured));
    let Some(closest) = enough.min_by_key(|o| o.first.abs_diff(part.first)) else {
        return 0.0;
    };
    if part.measured == 0 {
        return 0.0;
    }
    let hz = apart(part.hz, closest.hz).unwrap_or(0.0);
    let level = apart(part.level, closest.level).unwrap_or(0.0);
    let pace = apart(part.pace, closest.pace).unwrap_or(0.0);
    let mut points = match hz {
        ..3.0 => 2.0,
        ..6.0 => 0.0,
        _ => -PITCH_APART.min(hz / 4.0),
    };
    points += if level < FADES / 2.0 {
        2.0
    } else if level < FADES {
        0.0
    } else {
        -LEVEL_APART.min((level - FADES) / 2.0 + 1.0)
    };
    if part.measured.min(closest.measured) < ENOUGH {
        return points;
    }
    points += match pace {
        ..0.1 => 1.0,
        ..0.25 => 0.0,
        _ => -PACE_APART.min(pace * 6.0),
    };
    if twin(part, closest) { points + 2.0 } else { points }
}

/// Points for or against a part being from the station that sent some others.
fn fit(part: &Part, others: &[&Part], fresh: usize) -> f64 {
    let mut points = sounds(part, others);
    // Voices can only be compared within one run of the model.
    let near: Vec<f64> =
        others.iter().filter(|o| o.first >= fresh && part.first >= fresh).map(|o| alike(o, part)).collect();
    if !near.is_empty() {
        points += near.iter().sum::<f64>() / near.len() as f64;
    }
    let own = agreed(&part.calls.own);
    let other = agreed(&part.calls.other);
    let signed = others.iter().any(|o| o.calls.signed);
    let call = agreed(others.iter().filter(|o| o.calls.signed == signed).flat_map(|o| &o.calls.own));
    // Without DE before it, a callsign could also be that of the station being called.
    let sure = if part.calls.signed && signed { 1.0 } else { UNSIGNED };
    if let (Some(own), Some(call)) = (own, call) {
        points += if same_call(own, call) {
            SAME_CALL * sure
        } else if is_call(own) && is_call(call) {
            -OTHER_CALL * sure
        } else {
            -1.0
        };
    }
    if let (Some(other), Some(call)) = (other, call)
        && is_call(other)
        && same_call(other, call)
    {
        points -= OTHER_CALL;
    }
    // Whoever this station calls is someone else.
    if let Some(own) = own
        && is_call(own)
        && others.iter().any(|o| o.calls.other.iter().any(|c| same_call(c, own)))
    {
        points -= OTHER_CALL * sure;
    }
    points
}

fn is_one(a: &[&Part], b: &[&Part]) -> bool {
    let call = |list: &[&Part]| agreed(list.iter().flat_map(|p| &p.calls.own)).map(str::to_owned);
    let (Some(x), Some(y)) = (call(a), call(b)) else {
        return false;
    };
    if !is_call(&x) || !is_call(&y) || !same_call(&x, &y) || !a.iter().chain(b).any(|p| p.calls.signed) {
        return false;
    }
    let far = |of: fn(&Part) -> Option<f64>| {
        let usual = |list: &[&Part]| middle(list.iter().filter_map(|p| of(p)));
        apart(usual(a), usual(b)).unwrap_or(f64::INFINITY)
    };
    far(|p| p.hz) < SAME_PITCH && far(|p| p.level) < FADES && far(|p| p.pace) < SAME_PACE
}

/// Sorts parts by station. First in order, then again now that what came later is known too. Returns how many stations
/// there are, numbered in the order they are first heard.
fn assign(parts: &mut [Part], fresh: usize) -> usize {
    let mut count = 0;
    for pass in 0..PASSES {
        for i in 0..parts.len() {
            let part = &parts[i];
            let mut best = None;
            let mut score = if part.measured < ENOUGH { UNCLEAR } else { 0.0 };
            for id in 0..count {
                let own = parts.iter().enumerate().filter(|(k, p)| *k != i && p.station == Some(id));
                let others: Vec<&Part> = own.map(|(_, p)| p).collect();
                if others.is_empty() {
                    continue;
                }
                let mut points = fit(part, &others, fresh);
                let before = i.checked_sub(1).map(|k| &parts[k]);
                let after = parts.get(i + 1).filter(|_| pass > 0);
                for beside in [before, after].into_iter().flatten() {
                    if beside.station == Some(id) && !twin(part, beside) {
                        points -= TURN;
                    }
                }
                if points > score {
                    score = points;
                    best = Some(id);
                }
            }
            parts[i].station = best.or_else(|| {
                count += 1;
                Some(count - 1)
            });
        }
    }
    // Two that sound alike and give the same callsign are one.
    for a in 0..count {
        for b in a + 1..count {
            let sent = |id| -> Vec<&Part> { parts.iter().filter(|p| p.station == Some(id)).collect() };
            if is_one(&sent(a), &sent(b)) {
                parts.iter_mut().filter(|p| p.station == Some(b)).for_each(|p| p.station = Some(a));
            }
        }
    }
    let mut order = Vec::new();
    for part in parts {
        let id = order.iter().position(|&s| s == part.station).unwrap_or_else(|| {
            order.push(part.station);
            order.len() - 1
        });
        part.station = Some(id);
    }
    order.len()
}

fn speed(dit: Option<f64>) -> Option<f64> {
    dit.map(|dit| if dit == 0.0 { 0.0 } else { (1.2 / dit + 0.5).floor() })
}

fn introduces(words: &[Word], at: usize) -> bool {
    at > 0 && INTRODUCES.contains(words[at - 1].text.as_str())
}

/// The same for a name sent several times.
fn introduces_any(words: &[Word], at: usize) -> bool {
    let named = words[..at].iter().rev().take_while(|w| w.label == Label::Name).count();
    introduces(words, at - named)
}

/// How many words say how far a place is from the one that follows them.
fn way_to(words: &[Copy]) -> usize {
    let number = usize::from(words[0].text.bytes().all(|c| c.is_ascii_digit()));
    let ways = words[number..].iter().take_while(|w| WAYS.contains(w.text.as_str())).count();
    let of = number + ways;
    if ways > 0 && of + 1 < words.len() && words[of].text == "OF" { of + 1 } else { 0 }
}

/// Something spelled slowly, as in C T, in one piece.
fn unspelled(p: Copy) -> Copy {
    let apart = p.text.bytes().enumerate().all(|(i, c)| if i % 2 == 0 { c.is_ascii_uppercase() } else { c == b' ' });
    if !apart || !matches!(p.text.len(), 3 | 5) {
        return p;
    }
    Copy { text: p.text.replace(' ', ""), sure: p.sure.chars().step_by(2).collect() }
}

fn worth(valid: bool) -> f64 {
    if valid { VALID } else { 0.0 }
}

/// Whether a station's callsign was heard more than once, from itself or from others.
fn is_certain(parts: &[Part], id: usize, call: &Option<String>) -> bool {
    call.as_ref().is_some_and(|call| {
        let heard = parts.iter().flat_map(|p| if p.station == Some(id) { &p.calls.own } else { &p.calls.other });
        is_call(call) && heard.filter(|c| same_call(c, call)).count() > 1
    })
}

/// Turns read letters into who said what. `fresh` is the first letter the model read in its latest run.
pub fn converse(Spaced { letters, from }: &Spaced, read: &[Reading], fresh: usize) -> Conversation {
    let readings = check_labels(letters, read);
    let Some(first_letter) = letters.iter().position(|l| l.char != ' ') else {
        return Conversation::default();
    };
    let mut begins = starts(letters, &readings);
    match begins.first_mut() {
        Some(first) if *first <= first_letter + 2 => *first = first_letter,
        _ => begins.insert(0, first_letter),
    }
    let mut parts: Vec<Part> = begins
        .iter()
        .enumerate()
        .map(|(i, &first)| {
            let end = begins.get(i + 1).copied().unwrap_or(letters.len()).max(first);
            let own = &letters[first..end];
            let words = to_words(own, &readings[first..end]);
            Part {
                first,
                end,
                voice: voice_of(&readings[first..end]),
                hz: middle(own.iter().filter_map(|l| l.hz)),
                level: middle(own.iter().filter_map(|l| l.level)),
                pace: middle(own.iter().filter_map(|l| l.dit).map(f64::log2)),
                measured: own.iter().filter(|l| l.hz.is_some()).count(),
                calls: callsigns(&words),
                words,
                station: None,
            }
        })
        .collect();

    let count = assign(&mut parts, fresh);
    // Answering a CQ with the other's callsign first can look like the sender's own.
    let signed_by: Vec<(String, Option<usize>)> = parts
        .iter()
        .filter(|p| p.calls.signed)
        .flat_map(|p| p.calls.own.iter().map(|call| (call.clone(), p.station)))
        .collect();
    for p in parts.iter_mut().filter(|p| !p.calls.signed) {
        let by = |own: bool, call: &str| signed_by.iter().any(|s| (s.1 == p.station) == own && same_call(&s.0, call));
        let (theirs, own) =
            std::mem::take(&mut p.calls.own).into_iter().partition(|call| by(false, call) && !by(true, call));
        p.calls.other.extend::<Vec<String>>(theirs);
        p.calls.own = own;
    }

    let mut stations: Vec<Station> = (0..count)
        .map(|id| {
            let list = || parts.iter().filter(move |p| p.station == Some(id));
            let own = || list().flat_map(|p| &letters[p.first..p.end]);
            Station {
                id,
                call: agreed(list().flat_map(|p| &p.calls.own)).map(str::to_owned),
                name: None,
                place: None,
                report: None,
                hz: middle(own().filter_map(|l| l.hz)),
                wpm: speed(middle(own().filter_map(|l| l.dit))),
            }
        })
        .collect();
    describe(&parts, &mut stations);
    Conversation { messages: messages(letters, from, &readings, &parts, &stations), stations }
}

/// Finds the callsign, name, place and report of each station.
fn describe(parts: &[Part], stations: &mut [Station]) {
    // Names, places and reports say something about the sender or about whoever they are talking to.
    let mut names: Vec<Vec<Copy>> = vec![Vec::new(); stations.len()];
    let mut places = names.clone();
    // Those that came after QTH.
    let mut located: Vec<HashSet<String>> = vec![HashSet::new(); stations.len()];
    let mut said: HashSet<String> = HashSet::new();
    // Names that a station gave as its own.
    let mut own: Vec<HashSet<String>> = vec![HashSet::new(); stations.len()];
    for (i, part) in parts.iter().enumerate() {
        let Some(station) = part.station else { continue };
        let is_other = |p: &&Part| p.station != part.station;
        let addressed = agreed(&part.calls.other);
        let partner = addressed
            .and_then(|call| {
                let known = stations
                    .iter()
                    .find(|s| s.id != station && s.call.as_ref().is_some_and(|own| same_call(call, own)));
                known.map(|s| s.id).or_else(|| {
                    let named = |p: &&Part| p.calls.own.iter().any(|c| same_call(call, c));
                    parts.iter().filter(is_other).find(named)?.station
                })
            })
            .or_else(|| parts[..i].iter().rev().chain(&parts[i + 1..]).find(is_other)?.station);
        let mut introduced = false;
        for Group { copy: Copy { text, .. }, at, words } in groups(&part.words, Label::Name, " ") {
            let goes_on = at > 0 && part.words[at - 1].label == Label::Name;
            introduced = introduces(&part.words, at) || (introduced && goes_on);
            // Someone who only sends their name, as in UR 599 PAUL 73, has it repeated back by the other station.
            let repeated = || {
                parts[i + 1..].iter().filter(|p| partner.is_some() && p.station == partner).any(|p| {
                    let again = groups(&p.words, Label::Name, " ");
                    again.iter().any(|g| g.copy.text == text && !introduces_any(&p.words, g.at))
                })
            };
            if !introduced && !said.contains(&text) && repeated() {
                introduced = true;
            }
            said.insert(text);
            let mark = |c: char| matches!(c, '/' | '.' | ',' | '?');
            let end = words.iter().position(|w| w.text.contains(mark)).map_or(words.len(), |k| k + 1);
            let names_sent: Vec<Copy> = words[..end]
                .iter()
                .map(|w| &w.text[..w.text.find(mark).unwrap_or(w.text.len())])
                .zip(&words)
                .filter(|(name, _)| !name.is_empty())
                .map(|(name, w)| Copy { text: name.to_owned(), sure: w.sure[..name.len()].to_owned() })
                .collect();
            let Some(whose) = (if introduced { Some(station) } else { partner }) else { continue };
            if names_sent.is_empty() {
                continue;
            }
            // Sent again but read another way, as in MAI MAT, is not a second name.
            let start = |c: &Copy| c.text[..c.text.len().min(2)].to_owned();
            let again = names_sent
                .iter()
                .enumerate()
                .any(|(k, p)| names_sent[..k].iter().any(|q| similar(&p.text, &q.text) || start(p) == start(q)));
            let found = if again { names_sent } else { copies_of(&names_sent) };
            if introduced {
                own[whose].extend(found.iter().map(|n| n.text.clone()));
            }
            names[whose].extend(found);
        }
        for Group { words, at, .. } in groups(&part.words, Label::Place, " ") {
            let found = copies_of(&words[way_to(&words)..]).into_iter().map(unspelled);
            let first = part.words[..at].iter().rev().find(|w| !NEARBY.contains(w.text.as_str()));
            if first.is_some_and(|w| w.text == "QTH") {
                let is_far = |text: &String| text.starts_with(|c: char| c.is_ascii_digit());
                located[station].extend(found.clone().map(|p| p.text).filter(|text| !is_far(text)));
            }
            places[station].extend(found);
        }
        let Some(partner) = partner else { continue };
        if let Some(report) = likeliest(&reports(&part.words), &|r| worth(is_report(r)))
            && is_report(&report.text)
        {
            stations[partner].report = Some(report.text);
        }
        if let Some(call) = addressed.filter(|call| is_call(call))
            && !is_certain(parts, partner, &stations[partner].call)
        {
            stations[partner].call = Some(call.to_owned());
        }
    }
    // What others call a station counts as much as what it calls itself, as either can be misread.
    for s in stations.iter_mut() {
        let copies = |own: bool| -> Vec<Copy> {
            let some = parts.iter().filter(|p| (p.station == Some(s.id)) == own);
            let of = |p: &'_ Part| -> Vec<Copy> {
                let texts = if own { &p.calls.own } else { &p.calls.other };
                p.calls.all.iter().filter(|c| texts.contains(&c.text)).cloned().collect()
            };
            some.flat_map(of).collect()
        };
        let calls = copies(true);
        // Its own come last, which decides between two heard equally often.
        let mut all = copies(false);
        let call = s.call.clone().unwrap_or_default();
        all.retain(|c| calls.iter().map(|o| &o.text).chain([&call]).any(|o| same_call(o, &c.text)));
        all.extend_from_slice(&calls);
        if !calls.is_empty()
            && is_certain(parts, s.id, &s.call)
            && let Some(best) = likeliest(&all, &|call| worth(is_call(call)))
        {
            s.call = Some(best.text);
        }
        // Noise read as letters is no callsign.
        s.call = s.call.take().filter(|call| call.len() <= 10 && call.bytes().any(|c| c.is_ascii_digit()));
    }
    for s in stations.iter_mut() {
        let used = |name: &str| {
            let others = parts.iter().filter(|p| p.station != Some(s.id));
            own[s.id].contains(name) && others.flat_map(|p| &p.words).any(|w| w.text == name)
        };
        s.name = likeliest(&names[s.id], &|name| worth(used(name))).map(|c| c.text);
        // Someone's name is no place.
        let is_name = |text: &str| names.iter().flatten().any(|n| n.text == text);
        let own: Vec<Copy> = places[s.id].iter().filter(|p| !is_name(&p.text)).cloned().collect();
        s.place = likeliest(&own, &|place| worth(located[s.id].contains(place))).map(|c| c.text);
    }
}

/// What was sent as messages, with misread callsigns and names corrected.
fn messages(
    letters: &[Letter],
    from: &[Option<usize>],
    readings: &[Reading],
    parts: &[Part],
    stations: &[Station],
) -> Vec<Turn> {
    let is_name = |name: &&String| name.len() > 2 && !ORDINARY.contains(name.as_str());
    let named: Vec<&String> = stations.iter().filter_map(|s| s.name.as_ref()).filter(is_name).collect();
    let calls: Vec<&String> = stations.iter().filter_map(|s| s.call.as_ref()).filter(|c| is_call(c)).collect();
    // Adds what a misread callsign or name was, if it was one that is known by now.
    let corrected = |mut word: Word| {
        if word.label == Label::Other && named.contains(&&word.text) {
            word.label = Label::Name;
        }
        let text = &word.text;
        let options: Vec<&String> = match word.label {
            Label::From | Label::To => calls.iter().filter(|c| same_call(c, text)).copied().collect(),
            Label::Name => named.iter().filter(|n| similar(n, text)).copied().collect(),
            _ => Vec::new(),
        };
        if options.contains(&text) {
            return word;
        }
        word.meant = options.into_iter().min_by_key(|o| distance(o, text)).map(|nearest| {
            let kept = |(i, c): (usize, char)| {
                if text[i.min(text.len())..].starts_with(c) { word.sure.as_bytes()[i] as char } else { UNSURE }
            };
            Copy { text: nearest.clone(), sure: nearest.char_indices().map(kept).collect() }
        });
        word
    };
    // A start that turned out to be the same station again is not a new message.
    let mut joined: Vec<(usize, Range<usize>)> = Vec::new();
    for p in parts {
        let Some(station) = p.station else { continue };
        match joined.last_mut() {
            Some((before, range)) if *before == station => range.end = p.end,
            _ => joined.push((station, p.first..p.end)),
        }
    }
    let mut messages = Vec::new();
    for (station, range) in joined {
        // A long pause by the same station, as between two calls, starts a new message.
        let rests = (range.start + 1..range.end).filter(|&i| letters[i].char != ' ' && letters[i].gap > REST);
        let firsts: Vec<usize> = [range.start].into_iter().chain(rests).collect();
        for (k, &first) in firsts.iter().enumerate() {
            let end = firsts.get(k + 1).copied().unwrap_or(range.end);
            let own = &letters[first..end];
            let mut spoken = own.iter().filter(|l| l.char != ' ');
            let Some(start) = spoken.next() else { continue };
            messages.push(Turn {
                id: from[first].unwrap_or(first),
                station,
                from: start.utc,
                to: spoken.next_back().unwrap_or(start).utc,
                words: to_words(own, &readings[first..end]).into_iter().map(corrected).collect(),
                hz: middle(own.iter().filter_map(|l| l.hz)),
                wpm: speed(middle(own.iter().filter_map(|l| l.dit))),
            });
        }
    }
    messages
}

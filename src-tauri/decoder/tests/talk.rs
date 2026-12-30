//! Compares with what the site makes of the same letters, which tests/talk.test.ts writes.

use fieldcopy_decoder::Letter;
use fieldcopy_decoder::talk::{Label, Reading, converse, features, plain, respace};
use serde::Deserialize;
use serde_json::{Value, json};

type Raw = (char, f64, f64, Option<f64>, Option<f64>, Option<f64>, Option<f64>);

#[derive(Deserialize)]
struct Case {
    letters: Vec<Raw>,
    readings: Vec<(f32, Label, usize)>,
    voices: Vec<[f32; 16]>,
    fresh: usize,
    result: Value,
}

/// Numbers can be written as 5 or 5.0, and the last digits can differ.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => (a.as_f64().unwrap() - b.as_f64().unwrap()).abs() < 1e-3,
        (Value::Array(a), Value::Array(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b)),
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len() && a.iter().all(|(k, a)| b.get(k).is_some_and(|b| same(a, b)))
        }
        _ => a == b,
    }
}

#[test]
fn sorts_letters_as_the_site_does() {
    let file = std::env::var("TALK").unwrap_or(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/talk.json").into());
    let cases: Vec<Case> = serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap();
    let mut wrong = 0;
    for (n, case) in cases.iter().enumerate() {
        let letter = |&(char, utc, gap, hz, level, dit, sure): &Raw| Letter { char, utc, gap, hz, level, dit, sure };
        let letters: Vec<Letter> = case.letters.iter().map(letter).collect();
        let reading =
            |&(start, label, voice): &(f32, Label, usize)| Reading { start, label, voice: case.voices[voice] };
        let readings: Vec<Reading> = case.readings.iter().map(reading).collect();
        let spaced = respace(&letters, &readings);
        let own: Vec<Reading> = (0..spaced.from.len())
            .map(|i| {
                spaced.from[i].or_else(|| spaced.from[i - 1]).map_or(Reading::default(), |at| readings[at].clone())
            })
            .collect();
        let conversation = converse(&spaced, &own, case.fresh);
        let signal = features(&spaced.letters[spaced.letters.len().saturating_sub(320)..]).1;
        let result = json!({
            "text": spaced.letters.iter().map(|l| l.char).collect::<String>(),
            "signal": signal.iter().enumerate().map(|(i, &x)| x as f64 * (i % 7 + 1) as f64).sum::<f64>(),
            "plain": conversation.messages.iter().map(|m| plain(&m.words)).collect::<Vec<_>>(),
            "conversation": conversation,
        });
        if !same(&result, &case.result) {
            wrong += 1;
            println!("{n}\n{result}\n{}", case.result);
        }
    }
    assert_eq!(wrong, 0, "of {}", cases.len());
}

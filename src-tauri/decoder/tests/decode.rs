//! Decodes Morse made here, to see that the models run and give the same on every kind of computer.

use std::f64::consts::PI;

use fieldcopy_decoder::{Decoder, Files, Letter, Message, Mode, RATE};

const MESSAGE: &str = "-.-. --.- / -.-. --.- / -.. . / -.- .---- .- -... -.-. / -.- .---- .- -... -.-. / -.-";
const TEXT: &str = "CQ CQ DE K1ABC K1ABC K";

/// A tone of 600 Hz at 20 words a minute, with a little noise.
fn sound() -> Vec<f32> {
    let mut keyed = vec![false; 10];
    for symbol in MESSAGE.chars() {
        let (on, off) = match symbol {
            '.' => (1, 1),
            '-' => (3, 1),
            _ => (0, 2),
        };
        keyed.extend(std::iter::repeat_n(true, on).chain(std::iter::repeat_n(false, off)));
    }
    let dit = RATE * 60 / 1000;
    let mut seed = 1u32;
    let mut level = 0.0;
    (0..keyed.len() * dit + 16 * RATE)
        .map(|i| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let noise = (seed >> 8) as f64 / (1 << 24) as f64 - 0.5;
            // Rises and falls within a few milliseconds, as a transmitter's does.
            let target = if keyed.get(i / dit).is_some_and(|&on| on) { 0.3 } else { 0.0 };
            level += (target - level) * 0.03;
            (level * (2.0 * PI * 600.0 * i as f64 / RATE as f64).sin() + noise * 0.02) as f32
        })
        .collect()
}

fn decode(mode: Mode) -> (String, Vec<Letter>) {
    let model =
        |name: &str| std::fs::read(format!("{}/../../src/decoder/{name}.onnx", env!("CARGO_MANIFEST_DIR"))).unwrap();
    let (small, full) = (model("letters"), model("deepcw-full"));
    let mut decoder = Decoder::new(mode, &Files { small: &small, full: &full }).unwrap();
    println!("{mode:?}: {:.0} ms a reading", decoder.details.took * 1000.0);
    decoder.timed = false;
    let (mut text, mut letters) = (String::new(), Vec::new());
    for (i, block) in sound().chunks(480).enumerate() {
        decoder.push(block);
        for message in decoder.tick(i as f64 * 50.0).unwrap() {
            match message {
                Message::Result { copy, .. } => text += &copy.text,
                Message::Letters { letters: more } => letters.extend(more),
                Message::Stats { .. } => {}
            }
        }
    }
    (text.split_whitespace().collect::<Vec<_>>().join(" "), letters)
}

#[test]
fn fast() {
    assert_eq!(decode(Mode::Fast).0, TEXT);
}

#[test]
fn accurate() {
    assert_eq!(decode(Mode::Accurate).0, TEXT);
}

#[test]
fn conversation() {
    let (text, letters) = decode(Mode::Conversation);
    assert_eq!(text, TEXT);
    let measured: Vec<&Letter> = letters.iter().filter(|l| l.hz.is_some()).collect();
    assert!(measured.len() >= 15, "{} letters measured", measured.len());
    for letter in measured {
        assert!((letter.hz.unwrap() - 600.0).abs() < 3.0);
        assert!((letter.dit.unwrap() - 0.06).abs() < 0.01);
    }
}

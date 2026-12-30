//! Decodes a recording made with Fieldcopy, for comparing with the site.
//! cargo run --example decode -- <fast|conversation|accurate> <file.wav> [seconds] [--json]
//! SETTINGS can hold settings as JSON.

use fieldcopy_decoder::{Decoder, Files, Message, Mode, RATE};

/// About what a microphone gives at a time.
const BLOCK: usize = 205;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let json = args.iter().any(|a| a == "--json");
    let mode = match args[0].as_str() {
        "fast" => Mode::Fast,
        "accurate" => Mode::Accurate,
        _ => Mode::Conversation,
    };
    let wav = std::fs::read(&args[1]).expect("no such file");
    let data = wav.windows(4).position(|w| w == b"data").expect("not a WAV file") + 8;
    let limit = args.get(2).and_then(|s| s.parse::<usize>().ok()).unwrap_or(usize::MAX / RATE) * RATE;
    let samples: Vec<f32> = wav[data..]
        .chunks_exact(2)
        .take(limit)
        .map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0)
        .collect();
    let model = |name: &str| std::fs::read(format!("{}/../../src/decoder/{name}.onnx", env!("CARGO_MANIFEST_DIR"))).unwrap();
    let (small, full) = (model("letters"), model("deepcw-full"));
    let mut decoder = Decoder::new(mode, &Files { small: &small, full: &full }).expect("the model does not load");
    decoder.timed = false;
    if let Ok(settings) = std::env::var("SETTINGS") {
        decoder.set(serde_json::from_str(&settings).expect("settings that are not known"));
    }
    let clock = |samples: usize| 1e12 + samples as f64 / RATE as f64 * 1000.0;
    let mut messages = Vec::new();
    for (i, block) in samples.chunks_exact(BLOCK).enumerate() {
        decoder.push(block);
        messages.extend(decoder.tick(clock((i + 1) * BLOCK)).expect("decoding failed"));
    }
    messages.extend(decoder.end(clock(samples.len())));
    if json {
        messages.retain(|m| !matches!(m, Message::Stats { .. }));
        println!("{}", serde_json::to_string(&messages).unwrap());
        return;
    }
    for message in messages {
        if let Message::Result { copy, .. } = message {
            print!("{}", copy.text);
        }
    }
    println!();
    eprintln!("{:.0} ms a reading", decoder.details.took * 1000.0);
}

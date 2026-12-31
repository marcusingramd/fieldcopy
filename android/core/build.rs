//! Builds the band forecast from the ITU's implementation of P.533.

use std::path::{Path, PathBuf};
use std::{env, fs};

fn main() {
    let tools = Path::new("../../tools/forecast");
    println!("cargo::rerun-if-changed={}", tools.display());
    let work = PathBuf::from(env::var("OUT_DIR").unwrap()).join("itu");
    fs::create_dir_all(&work).unwrap();
    for file in fs::read_dir(tools.join("itu")).unwrap() {
        let path = file.unwrap().path();
        let mut text = fs::read(&path).unwrap();
        // The headers have no guards.
        if path.extension().is_some_and(|x| x == "h") {
            text.splice(0..0, *b"#pragma once\n");
        }
        let name = path.file_name().unwrap();
        // One file asks for this header in another case.
        if name == "Common.h" {
            fs::write(work.join("common.h"), &text).unwrap();
        }
        fs::write(work.join(name), text).unwrap();
    }
    cc::Build::new()
        .file(tools.join("forecast.c"))
        .include(&work)
        .std("gnu99")
        .opt_level(2)
        .warnings(false)
        .flag("-w")
        // As on computers, which it was written for.
        .flag("-fsigned-char")
        .compile("forecast");
}

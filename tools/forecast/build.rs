//! Builds the band forecast from the ITU's implementation of P.533.

use std::path::{Path, PathBuf};
use std::{env, fs};

fn main() {
    let tools = Path::new(".");
    for path in ["build.rs", "forecast.c", "itu"] {
        println!("cargo::rerun-if-changed={path}");
    }
    let work = PathBuf::from(env::var("OUT_DIR").unwrap()).join("itu");
    fs::create_dir_all(&work).unwrap();
    for file in fs::read_dir(tools.join("itu")).unwrap() {
        let path = file.unwrap().path();
        let mut text = fs::read(&path).unwrap();
        // It would load its noise library in another way on Windows. Only comments have bytes that are not ASCII.
        for (from, to) in [
            (&b"#ifdef _WIN32"[..], &b"#if 0"[..]),
            (b"#if _WIN32", b"#if 0"),
            (b"#ifdef __linux__", b"#if 1"),
            (b"defined(__linux__)", b"1"),
            (b"__linux__", b"1"),
            (b"#include <dlfcn.h>", b""),
        ] {
            text = replace(&text, from, to);
        }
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
    let mut build = cc::Build::new();
    build
        .file(tools.join("forecast.c"))
        .include(&work)
        .opt_level(2)
        .warnings(false)
        // For M_PI.
        .define("_USE_MATH_DEFINES", None);
    if build.get_compiler().is_like_msvc() {
        build.flag("/w");
    } else {
        // Characters have signs on computers, which it was written for.
        build.std("gnu99").flag("-w").flag("-fsigned-char");
    }
    build.compile("forecast");
}

fn replace(text: &[u8], from: &[u8], to: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len());
    let mut at = 0;
    while at < text.len() {
        if text[at..].starts_with(from) {
            out.extend_from_slice(to);
            at += from.len();
        } else {
            out.push(text[at]);
            at += 1;
        }
    }
    out
}

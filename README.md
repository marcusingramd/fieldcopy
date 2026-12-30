# Fieldcopy

https://fieldcopy.net/

Decode, send and practice Morse code. It has a decoder for the microphone or another browser tab, a keyer, a page with spots, space weather and a day and night map, a reference, practice activities and levels for learning. Static site, no account; progress stays in the browser.

```
npm install
npm run dev
npm run build
```

## Interface

The interface follows [Material Design 3](https://m3.material.io/). Its components are in `src/ui`. The colors in `src/ui/schemes.ts` are made by `tools/theme/schemes.mjs`. To change them:

```
npm install --no-save @material/material-color-utilities esbuild
npx esbuild tools/theme/schemes.mjs --bundle --platform=node --format=esm --outfile=schemes.tmp.mjs
node schemes.tmp.mjs src/ui/schemes.ts
```

## Letter model

The fast and conversation modes read letters with the small [DeepCW](https://github.com/e04/web-deep-cw-decoder) model, trained further on generated signals with noise and fading and on some real recordings. The scripts are in `tools/letters` and need the same Python packages. Run the first line a few times with different file names to use every processor core.

```
python train.py make signals1.npz 6000
python train.py letters.pt new.pt 10 signals*.npz
python export.py new.pt ../../src/decoder/letters.onnx
```

## Conversation reader

The decoder's conversation mode uses a small model that marks where another station starts, and which words are callsigns, names, places and reports. It is trained on made-up contacts by the scripts in `tools/conversation`, which need Python with `torch`, `onnx` and `onnxruntime`.

```
python train.py reader.pt 60
python export.py reader.pt ../../src/decoder/reader.onnx
```

Shack's band forecast is the ITU's own implementation of Recommendation P.533, compiled for the browser with the data for each month. `tools/forecast/build.sh` makes both, and says what it needs. The map and the list of countries are made by `tools/shack/make.mjs`.

## The app

The decoder and logbook are also an app for Windows, Android and Raspberry Pi, made with [Tauri](https://tauri.app/). It shares its pages with the site. Sound and decoding are native, in `src-tauri`.

The Android app is being rebuilt in Kotlin with Jetpack Compose, in `android`. It uses the decoder of `src-tauri/decoder` through `android/core`. It needs the Android SDK, the NDK and `rustup target add aarch64-linux-android`. Run `./gradlew testDebugUnitTest` for the tests, which also draw each screen into `app/build/screens`, and `./gradlew assembleRelease` for the app. `tools/android/schemes.py` copies the colors of the site.

- `src/app` holds what only the app has, and `src/platform` what differs between the two.
- `src-tauri/decoder` is the decoder in Rust. It reads the same models as the site and gives the same text.
- `npx tauri dev` runs the app, and `npx tauri build` makes an installer. Both need [Rust and a few system packages](https://tauri.app/start/prerequisites/).

GitHub builds every installer on a push to the `app` branch. A tag such as `app-v1.0.0`, which has to match the version in `src-tauri/tauri.conf.json`, publishes them.

Android only installs an update that was signed with the same key as before. The key is in the secrets `ANDROID_KEYSTORE` (a PKCS #12 file as base64) and `ANDROID_KEYSTORE_PASSWORD`.

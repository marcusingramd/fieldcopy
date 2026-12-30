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

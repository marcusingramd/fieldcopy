# Fieldcopy

https://morsetrainer.ingrams.cloud/

Learn to copy Morse code by ear, with levels, practice games, a microphone decoder and a reference. Static site, no account; progress stays in the browser.

```
npm install
npm run dev
npm run build
```

## Conversation reader

The decoder's conversation mode uses a small model that marks where another station starts, and which words are callsigns, names, places and reports. It is trained on made-up contacts by the scripts in `tools/conversation`, which need Python with `torch`, `onnx` and `onnxruntime`.

```
python train.py reader.pt 60
python export.py reader.pt ../../src/decoder/reader.onnx
```

#!/usr/bin/env bash
# Makes the band forecast's program and its data for each month from the ITU's implementation of P.533.
# Needs emcc from Emscripten 3.1.74, and the source:
#   git clone --depth 1 --branch v14.3 https://github.com/ITU-R-Study-Group-3/ITU-R-HF itu
#   tools/forecast/build.sh itu
set -euo pipefail
itu=$1
here=$(dirname "$0")
out=$here/../../src/shack/forecast
work=$(mktemp -d)

cp "$itu"/P372/Src/P372/{InitializeNoise,Noise,NoiseMemory}.c "$itu"/P533/Src/P533/*.{c,h} "$work"
# The headers have no guards, and one file asks for a header in another case.
sed -i '1i #pragma once' "$work"/*.h
ln -s Common.h "$work/common.h"

emcc -O3 -w -std=gnu99 -D__linux__ -I"$work" "$here/forecast.c" \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=worker -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB \
  -sFORCE_FILESYSTEM=1 -sSTACK_SIZE=1048576 -sEXPORTED_RUNTIME_METHODS=FS,HEAPF32 \
  -sEXPORTED_FUNCTIONS=_ionosphere,_load,_station,_chance -o "$out/p533.mjs"
node "$here/data.mjs" "$itu/ITURHFProp/Data" "$out"

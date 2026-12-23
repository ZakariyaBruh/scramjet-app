#!/bin/sh
cd "$(dirname "$0")"
SRCS=$(ls lua/src/*.c | grep -v -E "/(lua|luac)\.c$")
emcc -O2 -w -Ilua/src bridge.c $SRCS -s MODULARIZE=1 -s EXPORT_NAME=LuaVM -s ALLOW_MEMORY_GROWTH=1 -s MAXIMUM_MEMORY=1024MB -s INITIAL_MEMORY=64MB -s MEMORY_GROWTH_GEOMETRIC_STEP=0.04 -s TOTAL_STACK=2MB \
 -s ENVIRONMENT=web,node -s FORCE_FILESYSTEM=1 \
 -s EXPORTED_RUNTIME_METHODS='["FS","UTF8ToString","HEAPU8","HEAPF32","stackSave","stackRestore","stackAlloc"]' \
 -s EXPORTED_FUNCTIONS='["_malloc","_free"]' -o "${1:-.}/lua.js"

# fallback Vorbis decoder; STB_DIR holds stb_vorbis.h
emcc -O2 -I"${STB_DIR:-/usr/include/stb}" vorbisdec.c -o "${1:-.}/vorbis.js" \
  -sMODULARIZE -sEXPORT_NAME=VorbisModule -sALLOW_MEMORY_GROWTH -sENVIRONMENT=web \
  -sEXPORTED_FUNCTIONS=_vorbis_decode,_malloc,_free -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP16,HEAP32

# for the small build (tools/shrink.py): LZMA, and Opus from an unpacked libopus source tree in OPUS_DIR
emcc -O3 --no-entry -s STANDALONE_WASM=1 -s ALLOW_MEMORY_GROWTH=1 -s TOTAL_STACK=16KB -s INITIAL_MEMORY=1MB unpack.c -o "${1:-.}/unpack.wasm"
if [ -n "$OPUS_DIR" ]; then
  O=$(cat "$OPUS_DIR"/celt_sources.mk "$OPUS_DIR"/silk_sources.mk "$OPUS_DIR"/opus_sources.mk | tr -d '\\' | awk '/^[A-Z]/{want=/^(CELT_SOURCES|SILK_SOURCES|SILK_SOURCES_FLOAT|OPUS_SOURCES|OPUS_SOURCES_FLOAT) /} want' | grep -oE '[a-zA-Z0-9_/]+\.c' | sed "s#^#$OPUS_DIR/#")
  emcc -O3 -w -DOPUS_BUILD -DVAR_ARRAYS -DHAVE_LRINT -DHAVE_LRINTF '-DPACKAGE_VERSION="opus"' -I"$OPUS_DIR/include" -I"$OPUS_DIR/celt" -I"$OPUS_DIR/silk" -I"$OPUS_DIR/silk/float" -I"$OPUS_DIR" \
    opusdec.c $O -o "${1:-.}/opusdec.js" -s MODULARIZE -s EXPORT_NAME=OpusModule -s ALLOW_MEMORY_GROWTH -s ENVIRONMENT=worker,node -s TOTAL_STACK=1MB \
    -s EXPORTED_FUNCTIONS=_opus_all,_malloc,_free -s EXPORTED_RUNTIME_METHODS=HEAPU8,HEAPF32,HEAP32
fi

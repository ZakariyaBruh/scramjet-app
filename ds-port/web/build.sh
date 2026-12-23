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

#!/bin/sh
# Compile stock Lua 5.1 and our bridge to WebAssembly. Needs emcc.
cd "$(dirname "$0")"
if [ ! -d lua ]; then
  curl -sSfL https://www.lua.org/ftp/lua-5.1.5.tar.gz | tar xz && mv lua-5.1.5 lua || exit 1
fi
SRCS=$(ls lua/src/*.c | grep -v -E "/(lua|luac)\.c$")
emcc -O2 -w -Ilua/src bridge.c $SRCS -s MODULARIZE=1 -s EXPORT_NAME=LuaVM -s ALLOW_MEMORY_GROWTH=1 -s MAXIMUM_MEMORY=1024MB -s INITIAL_MEMORY=64MB -s TOTAL_STACK=2MB \
 -s ENVIRONMENT=web,node -s FORCE_FILESYSTEM=1 \
 -s EXPORTED_RUNTIME_METHODS='["FS","UTF8ToString","HEAPU8","HEAPF32","stackSave","stackRestore","stackAlloc"]' \
 -s EXPORTED_FUNCTIONS='["_malloc","_free"]' -o "${1:-.}/lua.js"

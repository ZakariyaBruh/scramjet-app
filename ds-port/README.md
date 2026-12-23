# ds-port

A from-scratch replacement engine that runs a copy of Don't Starve you own in a
browser. It contains **no game files**: no art, sound or game scripts. You point
the build at your own install, and the result stays on your own machine. Do not
publish a build, it contains the game.

## Build

    web/build.sh                      # needs emcc and stb_vorbis.h (libstb-dev)
    pip install fsb5                  # for sound; libvorbis is needed too
    git clone https://github.com/vgmstream/vgmstream ../vgmstream
    export VGMSTREAM_DIR=$PWD/../vgmstream   # its table of FMOD's Vorbis setups
    python3 -I tools/build_web.py <game>/data <game>/mods . dist
    python3 -m http.server --bind 127.0.0.1 --directory dist

## Tests

The browser tests need Playwright and the server above on port 8765. Run them
with `DSPORT_WORK` set to a scratch folder that has `shots/` and `build/` in it.

    node tools/soak.cjs 2             # two game days in the browser, watches memory
    node tools/shot.cjs steps.json    # scripted mouse and keyboard
    node tools/touch.cjs steps.json   # scripted touch

## Layout

- `engine/` Lua stand-in for the C++ engine, plus the world generator
- `web/` WebGL renderer, input and touch controls, Lua-to-WebAssembly bridge
- `tools/` asset indexer, build script, headless and browser tests

## Scope

Base game, survival mode, surface world. No caves, Adventure mode or DLC.
World seeds do not match the PC version.

Sound keeps the game's original Vorbis data (no re-encoding). `tools/checksound.py`
compares every built sound with vgmstream decoding the game's bank, and
`tools/soundweb.cjs` decodes them all in a browser. FMOD's random pitch and volume
variation is not reproduced.

Particle effects are not drawn. Tested only in desktop Chromium with touch
emulation, not on an iPad. Memory peaks near 620 MB (WebAssembly plus textures)
over long play, which may be too much for a 3 GB iPad.

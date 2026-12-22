# ds-port

A from-scratch replacement engine that runs a copy of Don't Starve you own in a
browser. It contains **no game files**: no art, sound or game scripts. You point
the build at your own install, and the result stays on your own machine. Do not
publish a build, it contains the game.

## Build

    web/build.sh                      # needs emcc
    pip install fsb5                  # for sound; ffmpeg is needed too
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

Some sounds (about 8% of samples, mostly other characters' voices and a few
creatures) use audio headers that cannot be reconstructed, and stay silent.
Particle effects are not drawn. Tested only in desktop Chromium with touch
emulation, not on an iPad. Memory peaks near 620 MB (WebAssembly plus textures)
over long play, which may be too much for a 3 GB iPad.

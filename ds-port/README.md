# ds-port

A from-scratch replacement engine that runs a copy of Don't Starve you own in a
browser. It contains **no game files**: no art, sound or game scripts. You point
the build at your own install, and the result stays on your own machine. Do not
publish a build, it contains the game.

## Build

The page runs Lua 5.1.5 (lua.org) with one change of ours: a value takes 8 bytes
instead of 16, which cuts a world's memory by about a third. Unpack Lua into
`web/lua` and apply it once:

    (cd web/lua && patch -p1 < ../lua-small-values.patch)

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

Base game (surface, caves, Adventure mode), Reign of Giants, Shipwrecked
(tides, monsoon flooding and the volcano included) and Hamlet. World seeds do not match the PC version.

The original engine is closed, so some things are approximations: world layout
(Shipwrecked's islands especially), the shape of light falloff and the mix of
ground types in noisy areas. FMOD's random pitch and volume variation is not reproduced.

The DLC folders are used if they are in your install. One expansion's files are
active at a time, chosen on the new game screen.

## Size and requirements

Art and scripts are stored gzipped, identical art is stored once, and sound keeps
the game's original Vorbis data, so nothing is re-encoded. With both expansions
the build is about 600 MB, of which 360 MB is sound. The page needs
`DecompressionStream` (Safari and iPadOS 16.4 or newer).

`tools/checkpack.py` checks the art against the originals, `tools/checksound.py`
compares every built sound with vgmstream decoding the game's bank, and
`tools/soundweb.cjs` decodes them all in a browser.

Tested only in desktop Chromium with touch emulation, not on an iPad. A running
world uses about 450 to 550 MB (WebAssembly plus textures) before sound, and
the base game has reached 620 MB over long play, which
may be too much for a 3 GB iPad.

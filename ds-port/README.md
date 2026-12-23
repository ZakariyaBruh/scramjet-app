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

### Small build

    OPUS_DIR=<unpacked libopus source> web/build.sh   # adds the Opus and LZMA decoders
    pip install numpy scipy pillow                          # pillow 13 or newer, for AVIF; ffmpeg with libopus too
    python3 tools/shrink.py dist dist-small

This makes a copy less than a fifth of the size (it also needs a C compiler). Scripts, tables,
sprite layouts, colour cubes and lookup art stay exact. The rest loses a little: where animated
parts are drawn is rounded to under half an art pixel, pictures become AVIF, sound becomes Opus,
and long ambience loops are cut to 28 seconds with a blended seam. `ART` and `SOUND` set the
quality. Sounds no script can name, animations no script loads and the two fallback fonts
(letters the page never draws) are left out. Compare the two builds with
`tools/checksmall.py dist dist-small` and decode every sound in a browser with
`tools/soundweb_small.cjs`.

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

| | full build | small build |
|---|---|---|
| sound | 546 MB (the game's own Vorbis data) | 97 MB (Opus) |
| art | 295 MB (exact) | 50 MB (AVIF) |
| animations, scripts, tables | 92 MB | 24 MB |
| total, with all three expansions | about 930 MB | 172 MB |

The full build re-encodes nothing: art and scripts are gzipped and identical art is stored
once. It needs `DecompressionStream` (Safari and iPadOS 16.4 or newer). The small build
also needs AVIF, which those versions have.

`tools/checkpack.py` checks the full build's art against the originals, `tools/checksound.py`
compares every built sound with vgmstream decoding the game's bank, and
`tools/soundweb.cjs` decodes them all in a browser.

Tested only in desktop Chromium with touch emulation, not on an iPad. Hamlet, the
largest, uses about 420 to 500 MB of WebAssembly memory plus 80 to 260 MB of textures,
before sound, which may be too much for a 3 GB iPad.

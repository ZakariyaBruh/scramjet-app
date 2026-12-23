"""Assemble the playable folder from our code plus the user's own copy of the game.
Usage: build_web.py <game data dir> <mods dir> <port dir with web/ engine/ tools/> <out dir>"""
import os, sys, json, shutil, zipfile, subprocess

data, mods, port, out = sys.argv[1:5]
os.makedirs(out, exist_ok=True)

index = os.path.join(out, '.index')
os.makedirs(index, exist_ok=True)
subprocess.run([sys.executable, '-I', os.path.join(port, 'tools', 'build_index.py'), data, index], check=True)


def put(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if not os.path.exists(dst) or os.path.getsize(dst) != os.path.getsize(src) or os.path.getmtime(src) > os.path.getmtime(dst):
        shutil.copy(src, dst)


for f in ('index.html', 'main.js', 'assets.js', 'render.js', 'mapview.js', 'ogg.js', 'sound.js', 'lua.js', 'lua.wasm',
          'vorbis.js', 'vorbis.wasm'):
    put(os.path.join(port, 'web', f), os.path.join(out, f))

# art, unchanged, apart from unpacking the zips so the page can fetch single files
for d in ('images', 'levels', 'minimap', 'bigportraits', 'fx'):
    for root, _, files in os.walk(os.path.join(data, d)):
        for f in files:
            p = os.path.join(root, f)
            put(p, os.path.join(out, 'data', os.path.relpath(p, data)))
for sub, names in (('anim', ('anim.bin', 'build.bin')), ('fonts', ('font.fnt', 'font.tex'))):
    for f in sorted(os.listdir(os.path.join(data, sub))):
        if not f.endswith('.zip'):
            continue
        z = zipfile.ZipFile(os.path.join(data, sub, f))
        folder = os.path.join(out, 'data', sub, f[:-4])
        for n in z.namelist():
            if '/' in n or '\\' in n or n.startswith('.'):
                continue
            if n in names or (sub == 'anim' and n.startswith('atlas-') and n.endswith('.tex')):
                os.makedirs(folder, exist_ok=True)
                dst = os.path.join(folder, n)
                if not os.path.exists(dst):
                    with open(dst, 'wb') as h:
                        h.write(z.read(n))
shutil.copy(os.path.join(index, 'banks.json'), os.path.join(out, 'data', 'index.json'))

# everything Lua reads, as one download
files = []
for root, dirs, names in os.walk(os.path.join(data, 'scripts')):
    dirs[:] = [d for d in dirs if not d.startswith('DLC')]
    for n in names:
        if n.endswith('.lua'):
            p = os.path.join(root, n)
            files.append(('/game/data/' + os.path.relpath(p, data).replace(os.sep, '/'), p))
files.append(('/game/mods/modsettings.lua', os.path.join(mods, 'modsettings.lua')))
for n in ('engine.lua', 'boot.lua', 'render.lua', 'web.lua', 'genworld.lua', 'worldsim.lua'):
    files.append(('/engine/' + n, os.path.join(port, 'engine', n)))
for n in ('anims.lua', 'atlases.lua', 'fontmetrics.lua', 'files.lua'):
    files.append(('/index/' + n, os.path.join(index, n)))
table, off = [], 0
with open(os.path.join(out, 'scripts.bin'), 'wb') as h:
    for name, p in files:
        b = open(p, 'rb').read()
        h.write(b)
        table.append([name, off, len(b)])
        off += len(b)
json.dump(table, open(os.path.join(out, 'scripts.json'), 'w'))
print('scripts', len(files), off)

# sound needs the fsb5 package and a vgmstream checkout; without them the game runs silent
r = subprocess.run([os.environ.get('AUDIO_PYTHON', sys.executable), os.path.join(port, 'tools', 'build_audio.py'), os.path.join(data, 'sound'), os.path.join(out, 'data', 'sound')])
if r.returncode:
    print('sound was not built (pip install fsb5, and set VGMSTREAM_DIR)')

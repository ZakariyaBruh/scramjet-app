"""Assemble the playable folder from our code plus the user's own copy of the game.
Usage: build_web.py <game data dir> <mods dir> <port dir with web/ engine/ tools/> <out dir>"""
import gzip, hashlib, io
import os, sys, json, shutil, zipfile, subprocess

data, mods, port, out = sys.argv[1:5]
os.makedirs(out, exist_ok=True)

index = os.path.normpath(out) + '.index'      # working files, not part of the build
os.makedirs(index, exist_ok=True)
# the DLC this port handles: Reign of Giants, Shipwrecked, Hamlet
dlcs = [d for d in ('DLC0001', 'DLC0002', 'DLC0003') if os.path.isdir(os.path.join(data, d, 'scripts'))]
indexes = [('', [])] + [('dlc' + d[-1], [d]) for d in dlcs]
for sub_, extra in indexes:
    subprocess.run([sys.executable, '-I', os.path.join(port, 'tools', 'build_index.py'), data, os.path.join(index, sub_),
                    *[os.path.join(data, d) for d in extra]], check=True)


def pack(data, dst):
    """Write data gzipped, under the same name; the page tells by the first bytes and
    unpacks it to exactly the original."""
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, 'wb') as h:
        h.write(gzip.compress(data, 9, mtime=0))


def put_art(src, dst):
    if not src.endswith(('.tex', '.fnt')):
        return put(src, dst)
    if not packed(dst) or os.path.getmtime(src) > os.path.getmtime(dst):
        pack(open(src, 'rb').read(), dst)


def packed(path):
    if not os.path.exists(path):
        return False
    with open(path, 'rb') as h:
        return h.read(2) == b'\x1f\x8b'


def put(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if not os.path.exists(dst) or os.path.getsize(dst) != os.path.getsize(src) or os.path.getmtime(src) > os.path.getmtime(dst):
        shutil.copy(src, dst)


for f in ('index.html', 'main.js', 'assets.js', 'render.js', 'mapview.js', 'ogg.js', 'sound.js', 'lua.js', 'lua.wasm',
          'vorbis.js', 'vorbis.wasm', 'opusdec.js', 'opusdec.wasm', 'opusworker.js', 'unpack.wasm'):
    if f.startswith('opusdec') and not os.path.exists(os.path.join(port, 'web', f)):
        continue      # only the small build needs it
    put(os.path.join(port, 'web', f), os.path.join(out, f))

# art, unchanged, apart from unpacking the zips so the page can fetch single files
def copy_art(src, dst):
    for d in ('images', 'levels', 'minimap', 'bigportraits', 'fx'):
        for root, _, files in os.walk(os.path.join(src, d)):
            for f in files:
                p = os.path.join(root, f)
                put_art(p, os.path.join(dst, os.path.relpath(p, src)))
    for sub, names in (('anim', ('anim.bin', 'build.bin')), ('fonts', ('font.fnt', 'font.tex'))):
        if not os.path.isdir(os.path.join(src, sub)):
            continue
        for f in sorted(os.listdir(os.path.join(src, sub))):
            if not f.endswith('.zip'):
                continue
            z = zipfile.ZipFile(os.path.join(src, sub, f))
            folder = os.path.join(dst, sub, f[:-4])
            for n in z.namelist():
                if '/' in n or '\\' in n or n.startswith('.'):
                    continue
                if n in names or (sub == 'anim' and n.startswith('atlas-') and n.endswith('.tex')):
                    os.makedirs(folder, exist_ok=True)
                    target = os.path.join(folder, n)
                    if not packed(target):
                        pack(z.read(n), target)


copy_art(data, os.path.join(out, 'data'))
for d in dlcs:
    copy_art(os.path.join(data, d), os.path.join(out, 'data', d))
for sub_, _ in indexes[1:]:
    shutil.copy(os.path.join(index, sub_, 'banks.json'), os.path.join(out, 'data', 'index%s.json' % sub_[3:]))
shutil.copy(os.path.join(index, 'banks.json'), os.path.join(out, 'data', 'index.json'))

# The expansions repeat much of each other's art. Keep one copy of each distinct
# file and list where the others went; the page follows the list.
def share_art(root):
    first, alias, saved = {}, {}, 0
    tops = [''] + list(dlcs)
    for top in tops:
        base = os.path.join(root, top)
        for folder, dirs, files in os.walk(base):
            dirs.sort()
            if not top:
                dirs[:] = [d for d in dirs if d not in dlcs and d != 'sound']
            for f in sorted(files):
                if f.endswith('.json'):
                    continue
                p = os.path.join(folder, f)
                with open(p, 'rb') as h:
                    key = hashlib.sha1(h.read()).digest()
                if key not in first:
                    first[key] = p
                    continue
                alias[os.path.relpath(p, out).replace(os.sep, '/')] = os.path.relpath(first[key], out).replace(os.sep, '/')
                saved += os.path.getsize(p)
                os.remove(p)
    json.dump(alias, open(os.path.join(root, 'alias.json'), 'w'), separators=(',', ':'))
    print('shared art: %d copies removed, %d MB' % (len(alias), saved // 1000000))


share_art(os.path.join(out, 'data'))

# everything Lua reads, as one download
files = []
for top in ['scripts'] + [os.path.join(d, 'scripts') for d in dlcs]:
    for root, dirs, names in os.walk(os.path.join(data, top)):
        for n in names:
            if n.endswith('.lua'):
                p = os.path.join(root, n)
                files.append(('/game/data/' + os.path.relpath(p, data).replace(os.sep, '/'), p))
files.append(('/game/mods/modsettings.lua', os.path.join(mods, 'modsettings.lua')))
for n in ('engine.lua', 'flood.lua', 'interior.lua', 'scenery.lua', 'boot.lua', 'dlc.lua', 'render.lua', 'web.lua', 'genworld.lua', 'worldsim.lua'):
    files.append(('/engine/' + n, os.path.join(port, 'engine', n)))
for sub_, _ in indexes:
    for n in ('anims.lua', 'atlases.lua', 'fontmetrics.lua', 'files.lua'):
        files.append(('/index/' + (sub_ + '/' if sub_ else '') + n, os.path.join(index, sub_, n)))
table, off = [], 0
with io.BytesIO() as h:
    for name, p in files:
        b = open(p, 'rb').read()
        h.write(b)
        table.append([name, off, len(b)])
        off += len(b)
    pack(h.getvalue(), os.path.join(out, 'scripts.bin'))
json.dump(table, open(os.path.join(out, 'scripts.json'), 'w'))
print('scripts', len(files), off)
# Code is addressed by content, so a browser never mixes an old copy it kept with a new build.
import hashlib, re
mark = hashlib.sha1()
for n in sorted(os.listdir(out)):
    if n != 'index.html' and os.path.isfile(os.path.join(out, n)):
        mark.update(open(os.path.join(out, n), 'rb').read())
mark = mark.hexdigest()[:10]
page = open(os.path.join(port, 'web', 'index.html')).read()
page = re.sub(r'<script src="(\w+\.js)"', r'<script src="\1?v=%s"' % mark, page).replace('<script src=', '<script>window.BUILD = "?v=%s";</script>\n<script src=' % mark, 1)
open(os.path.join(out, 'index.html'), 'w').write(page)

# sound needs the fsb5 package and a vgmstream checkout; without them the game runs silent
r = subprocess.run([os.environ.get('AUDIO_PYTHON', sys.executable), os.path.join(port, 'tools', 'build_audio.py'), os.path.join(data, 'sound'), os.path.join(out, 'data', 'sound'),
                    # Shipwrecked repeats the base and Reign of Giants sound files byte for byte
                    *[os.path.join(data, d, 'sound') for d in dlcs if d != 'DLC0002']])
if r.returncode:
    print('sound was not built (pip install fsb5, and set VGMSTREAM_DIR)')

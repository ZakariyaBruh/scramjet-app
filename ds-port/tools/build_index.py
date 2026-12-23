"""Index the user's Don't Starve data for the engine: animation timings, UI atlas rectangles,
font metrics and the file list. Usage: build_index.py <data dir> <out dir> [DLC dir ...]

With DLC folders given, their files take the place of the base game's, as they do
when the DLC is switched on; the index then lists which files came from where."""
import os, sys, struct, zipfile, io, json, re
import xml.etree.ElementTree as ET

data, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)


def scan(root):
    found = {}
    for folder, dirs, files in os.walk(root):
        if folder == root:
            dirs[:] = [d for d in dirs if not d.startswith('DLC')]
        for fn in files:
            found[os.path.relpath(os.path.join(folder, fn), root).replace('\\', '/')] = os.path.join(folder, fn)
    return found


every, overlay = scan(data), []
# a DLC folder's files win over the base game's
for dlc in sys.argv[3:]:
    for rel, path in scan(dlc).items():
        every[rel] = path
        overlay.append((rel, os.path.basename(os.path.normpath(dlc))))


def listing(sub):
    return sorted(r[len(sub) + 1:] for r in every if r.startswith(sub + '/') and '/' not in r[len(sub) + 1:])


class R:
    def __init__(s, b):
        s.b, s.p = b, 0

    def u(s, f):
        v = struct.unpack_from('<' + f, s.b, s.p)
        s.p += struct.calcsize('<' + f)
        return v if len(v) > 1 else v[0]

    def str(s):
        n = s.u('I')
        v = s.b[s.p:s.p + n]
        s.p += n
        return v.decode('latin1')


def parse_anim(b):
    r = R(b)
    assert b[:4] == b'ANIM'
    r.p = 4
    ver, ne, nf, nev, na = r.u('IIIII')
    anims = []
    for _ in range(na):
        name = r.str()
        facing = r.u('B')
        root = r.u('I')
        fps, n = r.u('fI')
        bbox = None
        for i in range(n):
            bb = r.u('ffff')
            if bbox is None:
                bbox = bb
            for j in range(r.u('I')):
                r.u('I')
            cnt = r.u('I')
            r.p += 40 * cnt
        anims.append((name, facing, root, fps, n, bbox or (0, 0, 0, 0)))
    names = {}
    if r.p < len(b):
        for _ in range(r.u('I')):
            h = r.u('I')
            names[h] = r.str()
    return anims, names


def q(s):
    return '"' + s.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n') + '"'


# ---------------- animations: bank -> anim -> {frames, fps, facing mask, bbox}
banks, bankfile, where = {}, {}, {}
for fn in listing('anim'):
    if not fn.endswith('.zip'):
        continue
    z = zipfile.ZipFile(every['anim/' + fn])
    if 'anim.bin' not in z.namelist():
        continue
    anims, names = parse_anim(z.read('anim.bin'))
    for name, facing, root, fps, n, bb in anims:
        bank = names.get(root, str(root)).lower()
        a = banks.setdefault(bank, {}).setdefault(name.lower(), [n, fps, 0, bb])
        a[2] |= facing
        folders = where.setdefault(bank, {}).setdefault(name.lower(), [])
        if fn[:-4] not in folders:
            folders.append(fn[:-4])
        files = bankfile.setdefault(bank, [])
        if fn[:-4] not in files:
            files.append(fn[:-4])
with open(os.path.join(out, 'anims.lua'), 'w') as f:
    # one function per bank keeps each chunk under Lua's constant limit
    f.write('local B={}\n')
    for bank, anims in banks.items():
        f.write('B[%s]=function() return {' % q(bank))
        f.write(','.join('[%s]={%d,%g,%d,%g,%g,%g,%g}' % (q(k), v[0], v[1], v[2], *v[3]) for k, v in anims.items()))
        f.write('} end\n')
    f.write('return B\n')
builds = {}
for fn in listing('anim'):
    if not fn.endswith('.zip'):
        continue
    z = zipfile.ZipFile(every['anim/' + fn])
    if 'build.bin' not in z.namelist():
        continue
    b = z.read('build.bin')
    r = R(b)
    r.p = 16                      # magic, version, symbol count, frame count
    name = r.str().lower().replace('.scml', '')
    builds.setdefault(name, fn[:-4])
    if name == fn[:-4].lower():
        builds[name] = fn[:-4]
# which of the files the page may ask for live in a DLC folder
moved = {}
for rel, dlc in overlay:
    moved[rel[:-4] if rel.startswith(('anim/', 'fonts/')) and rel.endswith('.zip') else rel] = dlc
json.dump({'anims': where, 'builds': builds, 'overlay': moved}, open(os.path.join(out, 'banks.json'), 'w'))

# ---------------- UI atlases
with open(os.path.join(out, 'atlases.lua'), 'w') as f:
    f.write('local A={}\n')
    for rel in sorted(every):
            fn = rel.rsplit('/', 1)[-1]
            if not fn.endswith('.xml') or fn == 'prefabs.xml':
                continue
            path = every[rel]
            root = os.path.dirname(path)
            try:
                x = ET.parse(path).getroot()
                tex = x.find('Texture').get('filename')
            except Exception:
                continue
            tp = every.get((rel.rsplit('/', 1)[0] + '/' if '/' in rel else '') + tex, '')
            w = h = 0
            if os.path.exists(tp):
                b = open(tp, 'rb').read(32)
                head = struct.unpack_from('<I', b, 4)[0]
                old = ((head >> 14) & 0x3ffff) == 0x3ffff
                mips = (head >> 9) & 15 if old else (head >> 13) & 31
                w, h = struct.unpack_from('<HH', b, 8)
            els = x.find('Elements')
            f.write('A[%s]=function() return {w=%d,h=%d,tex=%s,e={' % (q(rel), w, h, q(tex)))
            f.write(','.join('[%s]={%s,%s,%s,%s}' % (q(e.get('name')), e.get('u1'), e.get('u2'), e.get('v1'), e.get('v2')) for e in els))
            f.write('}} end\n')
    f.write('return A\n')

# ---------------- fonts
with open(os.path.join(out, 'fontmetrics.lua'), 'w') as f:
    f.write('local F={}\n')
    for fn in listing('fonts'):
        z = zipfile.ZipFile(every['fonts/' + fn])
        x = ET.fromstring(z.read('font.fnt').decode('utf-8-sig', 'replace'))
        size = abs(int(x.find('info').get('size')))
        common = x.find('common')
        f.write('F[%s]={size=%d,line=%s,base=%s,adv={' % (q(fn[:-4]), size, common.get('lineHeight'), common.get('base')))
        f.write(','.join('[%s]=%s' % (c.get('id'), c.get('xadvance')) for c in x.find('chars') if int(c.get('id')) >= 0))
        f.write('}}\n')
    f.write('return F\n')

# ---------------- every file, so the engine can answer "does this asset exist?"
with open(os.path.join(out, 'files.lua'), 'w') as f:
    f.write('local F={}\n')
    for rel in every:
        f.write('F[%s]=true\n' % q(rel))
    f.write('return F\n')
print('banks', len(banks), 'anims', sum(map(len, banks.values())))

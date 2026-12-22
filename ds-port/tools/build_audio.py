"""Turn the game's FMOD sound project into one small file per sample plus an event table.
Usage: build_audio.py <game data/sound> <out dir>     (needs: pip install fsb5, and ffmpeg)"""
import os, sys, json, re, struct, uuid, subprocess
from concurrent.futures import ThreadPoolExecutor
import fsb5
from fsb5.vorbis_headers import lookup

# two Vorbis setups the fsb5 package lacks (found by decoding with each candidate)
lookup.setdefault(971305882, (1, 1, 8000))
lookup.setdefault(2358607825, (10, 2, 32000))

src, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
fev = open(os.path.join(src, 'dontstarve.fev'), 'rb').read()
txt = open(os.path.join(src, 'dontstarve.txt'), encoding='latin1').read()


def chunk(tag):
    i = fev.find(tag)
    n = struct.unpack('<I', fev[i + 4:i + 8])[0]
    return fev[i + 8:i + 8 + n]


S = chunk(b'STRR')
n = struct.unpack('<I', S[:4])[0]
offs = struct.unpack('<%dI' % n, S[4:4 + 4 * n])
base = 4 + 4 * n
names = [S[base + o:S.find(b'\0', base + o)].decode('latin1') for o in offs]
L = chunk(b'LGCY')


def u32(o):
    return struct.unpack_from('<I', L, o)[0]


# wave bank names, in the order samples refer to them
banks = []
pos = L.find(b'dontstarve\0') + 11
for m in re.finditer(rb'(?s)(.{4})([A-Za-z0-9_]{2,40})\0', L[pos:pos + 6000]):
    name = m.group(2).decode()
    if struct.unpack('<I', m.group(1))[0] != len(name) + 1:
        continue
    if name == 'master':
        break
    banks.append(name)

# sound definitions: a count, then (name, properties, waves)
start = None
for m in re.finditer(re.escape(struct.pack('<I', 1425)), L):
    o = m.start() + 4
    if names[u32(o)].startswith('/') and 0 < u32(o + 8) < 200 and u32(o + 12) in (0, 1, 2, 3):
        start = m.start()
        break
if start is None:
    sys.exit('unrecognised sound project: this reads the base game dontstarve.fev')
defs, o = [], start + 4
for _ in range(u32(start)):
    count = u32(o + 8)
    o += 12
    waves = []
    for _ in range(count):
        kind, weight = u32(o), u32(o + 4)
        o += 8
        if kind == 0:
            length = u32(o)
            o += 4 + length
            waves.append((u32(o), u32(o + 4), weight))
            o += 12
    defs.append(waves)

events = []
for block in txt.split('\nName            : ')[1:]:
    name = block.split('\n')[0].strip()
    m = re.search(r'GUID\s+: EVENTGUID_\S+ = \{([0-9a-f-]+)\}', block)
    if not m or 'Index           : /EVENTGROUP' not in block:
        continue
    at = L.find(uuid.UUID(m.group(1)).bytes_le)
    if at >= 0:
        events.append((at, name.lstrip('/'), block))
events.sort()

table, used_defs, used = {}, {}, set()
for i, (p, name, block) in enumerate(events):
    end = events[i + 1][0] if i + 1 < len(events) else start
    instances, o = [], p + 162
    while o + 22 <= end:
        idx, first, span, mode, loop, count = struct.unpack_from('<HffIIi', L, o)
        if idx < len(defs) and count == -1 and mode < 8 and loop < 8 and 0 <= first <= 1e5 and 0.001 < span <= 1e5:
            if defs[idx]:
                instances.append([idx, round(first, 3), round(span, 3), 1 if loop == 0 else 0])
                used_defs[idx] = [[b, s, w] for b, s, w in defs[idx]]
                used.update((b, s) for b, s, _ in defs[idx])
            o += 58
        else:
            o += 1
    near, far = struct.unpack_from('<ff', L, p + 0x30)
    cat = re.search(r'Category\s+: master/(\S+)', block)
    cat = cat.group(1) if cat else ''
    param = re.search(r'Parameter name\s+: (\S+)\s*\n.*\n\s*Range\s+: ([\d.-]+) -> ([\d.-]+)', block)
    entry = {'v': round(struct.unpack_from('<f', L, p + 16)[0], 3), 'near': near, 'far': far, 'i': instances,
             'bus': cat}
    if param:
        entry['param'] = [param.group(1), float(param.group(2)), float(param.group(3))]
    table[name] = entry

print('events', len(table), 'samples', len(used))


def convert(bank_name, wanted):
    path = os.path.join(src, bank_name + '.fsb')
    bank = fsb5.FSB5(open(path, 'rb').read())
    folder = os.path.join(out, bank_name)
    os.makedirs(folder, exist_ok=True)
    jobs, ext = [], bank.get_sample_extension()
    for idx in wanted:
        dst = os.path.join(folder, '%d.mp3' % idx)
        if os.path.exists(dst):
            continue
        try:
            jobs.append((bytes(bank.rebuild_sample(bank.samples[idx])), ext, dst))
        except ValueError:   # a Vorbis setup we cannot reconstruct: this sample stays silent
            pass

    def encode(job):
        data, ext, dst = job
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', {'ogg': 'ogg', 'mp3': 'mp3', 'wav': 'wav'}.get(ext, ext),
                            '-i', 'pipe:0', '-c:a', 'libmp3lame', '-q:a', '5', dst + '.tmp.mp3'], input=data)
        if r.returncode == 0:
            os.replace(dst + '.tmp.mp3', dst)
            return 0
        return 1

    with ThreadPoolExecutor(4) as pool:
        failed = sum(pool.map(encode, jobs))
    print(bank_name, len(wanted), 'failed %d' % failed if failed else '', flush=True)


for b in sorted({b for b, _ in used}):
    try:
        convert(banks[b], sorted(s for bb, s in used if bb == b))
    except Exception as e:   # one unreadable bank should not stop the rest
        print('skipped bank', banks[b], type(e).__name__, e)

# only list samples that were actually written, so the other variants of a sound get picked
for key in list(used_defs):
    used_defs[key] = [w for w in used_defs[key] if os.path.exists(os.path.join(out, banks[w[0]], '%d.mp3' % w[1]))]
silent = 0
for e in table.values():
    had = bool(e['i'])
    e['i'] = [i for i in e['i'] if used_defs[i[0]]]
    silent += had and not e['i']
json.dump({'banks': banks, 'defs': used_defs, 'events': table}, open(os.path.join(out, 'events.json'), 'w'), separators=(',', ':'))
have = sum(os.path.exists(os.path.join(out, banks[b], '%d.mp3' % s)) for b, s in used)
print('samples written %d of %d; events left silent: %d of %d' % (have, len(used), silent, len(table)))

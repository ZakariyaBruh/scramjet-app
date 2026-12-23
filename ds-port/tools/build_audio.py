"""Turn the game's FMOD sound project into one small file per sample plus an event table.
Usage: build_audio.py <game data/sound> <out dir> [DLC sound dir ...]
A DLC folder contributes its own projects (dontstarve_DLC001 and so on).
Needs: pip install fsb5, libvorbis, and VGMSTREAM_DIR pointing at a checkout of
https://github.com/vgmstream/vgmstream (its table of FMOD's Vorbis setups is read, not copied here).

The game's own Vorbis audio is kept bit for bit. FMOD strips the Ogg headers, so
web/ogg.js puts them back when a sound is loaded."""
import os, sys, json, re, struct, uuid, base64
import fsb5

src, out = sys.argv[1:3]
extra = sys.argv[3:]
os.makedirs(out, exist_ok=True)
PARAMETERS = set()   # parameter names seen in the text listings


def events_from_binary(L, names, stop):
    """Some projects ship without the text listing, so walk the event tree itself.
    Returns [(position of the event's id, "group/event", text for category and parameter)].
    A group is (name, 0, subgroups, events); an event is (type, name, id, volume, ...)."""
    def word(o):
        return struct.unpack_from('<I', L, o)[0]

    def is_event(o):
        if o + 0x50 > len(L) or word(o) not in (8, 16) or not 0 < word(o + 4) < len(names):
            return False
        volume, = struct.unpack_from('<f', L, o + 24)
        near, far = struct.unpack_from('<ff', L, o + 56)
        # an id is random bytes: a run of zeros there means this is some other record
        return 0 <= volume <= 4 and 0 <= near < far <= 100000 and L[o + 8:o + 24].count(0) < 6

    def is_group(o, depth=0):
        if o + 16 > len(L) or depth > 8:
            return False
        name, props, subs, n = struct.unpack_from('<IIII', L, o)
        if not (0 < name < len(names) and names[name] and props == 0 and subs < 200 and n < 600):
            return False
        if subs or n:
            return is_group(o + 16, depth + 1) if subs else is_event(o + 16)
        # an empty group: tell it by the record right behind it
        return is_event(o + 16) or is_group(o + 16, depth + 1)

    marks = [(o, is_group(o)) for o in range(min(stop, len(L) - 16))]
    heads = {o for o, g in marks if g}
    # a group's own event count (8 or 16) can pass for an event's type word
    marks = [(o, g) for o, g in marks if g or (o - 12 not in heads and is_event(o))]
    found, stack = [], []
    for k, (o, group) in enumerate(marks):
        while stack and stack[-1][1] == 0 and stack[-1][2] == 0:
            stack.pop()
        if group:
            name, _, subs, n = struct.unpack_from('<IIII', L, o)
            if stack:
                stack[-1][1] -= 1
            stack.append([names[name], subs, n])
            continue
        if not stack or stack[-1][2] <= 0:
            continue
        stack[-1][2] -= 1
        path = '/'.join([s[0] for s in stack] + [names[word(o + 4)]])
        end = marks[k + 1][0] if k + 1 < len(marks) else stop
        extra = ''
        for j in range(end - 6, o + 40, -1):   # the category string closes the record
            size = word(j)
            if 1 < size <= 64 and j + 4 + size == end and L[end - 1] == 0 and L[j + 4:end - 1].isascii():
                extra += 'Category : master/%s\n' % L[j + 4:end - 1].decode()
                break
        for j in range(o + 170, end - 16):
            index = word(j)
            if 0 < index < len(names) and names[index] in PARAMETERS:
                speed, lo, hi = struct.unpack_from('<fff', L, j + 4)
                # a real record holds ordinary numbers, not small integers read as floats
                if all(x == 0 or 1e-4 <= abs(x) <= 1e5 for x in (speed, lo, hi)) and hi - lo >= 1e-3:
                    extra += 'Parameter name : %s\n-\n Range : %g -> %g\n' % (names[index], lo, hi)
                    break
        found.append((o + 8, path, extra))
    return found


def read_project(folder, stem):
    fev = open(os.path.join(folder, stem + '.fev'), 'rb').read()
    listing = os.path.join(folder, stem + '.txt')
    txt = open(listing, encoding='latin1').read() if os.path.exists(listing) else None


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
    pos = L.find(stem.encode() + b'\0') + len(stem) + 1
    for m in re.finditer(rb'(?s)(.{4})([A-Za-z0-9_]{2,40})\0', L[pos:pos + 6000]):
        name = m.group(2).decode()
        if struct.unpack('<I', m.group(1))[0] != len(name) + 1:
            continue
        if name == 'master':
            break
        banks.append(name)

    # sound definitions: a count, then (name, properties, waves). The table is the
    # longest one that reads back cleanly; a stray single entry can look like one too.
    def definitions_at(at):
        n, o = u32(at), at + 4
        if not 0 < n < 20000:
            return 0
        for _ in range(n):
            if o + 12 > len(L) or u32(o) >= len(names) or not names[u32(o)].startswith('/'):
                return 0
            count = u32(o + 8)
            o += 12
            if count > 500:
                return 0
            for _ in range(count):
                if o + 8 > len(L):
                    return 0
                kind = u32(o)
                o += 8
                if kind == 0:
                    if o + 4 > len(L):
                        return 0
                    o += 4 + u32(o) + 12
        return n


    start, most = None, 0
    for o in range(pos, len(L) - 24):
        if u32(o) > most and u32(o + 4) < len(names) and names[u32(o + 4)].startswith('/') and u32(o + 12) < 500:
            n = definitions_at(o)
            if n:
                start, most = o, n
    if start is None:
        sys.exit('unrecognised sound project: ' + stem)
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

    events = [] if txt is not None else events_from_binary(L, names, start)
    PARAMETERS.update(re.findall(r'Parameter name\s+: (\S+)', txt or ''))
    for block in (txt or '').split('\nName            : ')[1:]:
        name = block.split('\n')[0].strip()
        m = re.search(r'GUID\s+: EVENTGUID_\S+ = \{([0-9a-f-]+)\}', block)
        if not m or 'Index           : /EVENTGROUP' not in block:
            continue
        at = L.find(uuid.UUID(m.group(1)).bytes_le)
        if at >= 0:
            events.append((at, name.lstrip('/'), block))
    if txt is not None:
        # Hamlet's listing is older than its project: names moved and events were added.
        # The project itself has the last word; the listing still knows the parameters best.
        listed = {at: (name, block) for at, name, block in events}
        own = events_from_binary(L, names, start)
        same = sum(at in listed and listed[at][0] == name for at, name, _ in own)
        print(stem, 'listed', len(events), 'in the project', len(own), 'same place and name', same)
        if len(own) >= len(events):
            events = [(at, name, listed[at][1] if at in listed and listed[at][0] == name else text) for at, name, text in own]
    events.sort()

    table, used_defs, used = {}, {}, set()
    for i, (p, name, block) in enumerate(events):
        end = events[i + 1][0] if i + 1 < len(events) else start
        instances, o = [], p + 162
        while o + 22 <= end:
            idx, first, span, mode, loop, count = struct.unpack_from('<HffIIi', L, o)
            if idx < len(defs) and (count == -1 or (count == 1 and o - p == 164)) and mode < 8 and loop < 8 and 0 <= first <= 1e5 and 0.001 < span <= 1e5:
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
    return banks, used_defs, used, table


banks, used_defs, used, table, home = [], {}, set(), {}, {}


def add_project(folder, stem, prefix=''):
    their_banks, their_defs, their_used, their_table = read_project(folder, stem)
    remap = {}
    for i, name in enumerate(their_banks):
        if name not in banks:
            banks.append(name)
            home[name] = folder
        remap[i] = banks.index(name)
    shift = 1 + max(used_defs, default=-1)
    for k, waves in their_defs.items():
        used_defs[k + shift] = [[remap[b], s, w] for b, s, w in waves]
    used.update((remap[b], s) for b, s in their_used)
    for name, entry in their_table.items():
        entry['i'] = [[i[0] + shift] + i[1:] for i in entry['i']]
        table[prefix + name] = entry


# every project the folders hold, once: scripts name its events "<project>/...",
# apart from the main one's
add_project(src, 'dontstarve')
done = {'dontstarve', 'wagstaff'}   # no script names a wagstaff/ event: a leftover project
for folder in [src, *extra]:
    for f in sorted(os.listdir(folder)):
        stem = f[:-4]
        if f.endswith('.fev') and stem not in done:
            done.add(stem)
            add_project(folder, stem, stem + '/')
    print('projects', ' '.join(sorted(done - {'wagstaff'})))

print('events', len(table), 'samples', len(used))

def load_setups():
    root = os.environ.get('VGMSTREAM_DIR')
    if not root:
        sys.exit('set VGMSTREAM_DIR to a vgmstream checkout (needed to rebuild the sound headers)')
    text = open(os.path.join(root, 'src/coding/libs/vorbis_codebooks_fsb.h')).read()
    found = {}
    for m in re.finditer(r'vcb_([0-9a-f]{8})\[\] = \{(.*?)\};', text, re.S):
        found[int(m.group(1), 16)] = bytes(int(v, 16) for v in re.findall(r'0x([0-9a-fA-F]{2})', m.group(2)))
    return found


def mode_sizes(setup):
    """Block size of each of the two modes, asked of libvorbis."""
    import ctypes
    from fsb5 import vorbis as v
    info, comment = v.VorbisInfo(), v.VorbisComment()
    for packet in (v.rebuild_id_header(2, 44100, 256, 2048), v.rebuild_comment_header(), v.rebuild_setup_header(setup)):
        v.vorbis.vorbis_synthesis_headerin(info, comment, packet)
    sizes = []
    for first in (0, 2, 4, 6):
        p = v.OggPacket()
        buf = ctypes.create_string_buffer(bytes([first, 0]), 2)
        p.packet = ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))
        p.bytes = 2
        sizes.append(v.vorbis.vorbis_packet_blocksize(info, p))
    assert sizes[:2] == sizes[2:], 'setup with more than two modes'
    return sizes[:2]


codebooks = load_setups()
setups = {}
opened = {}


def convert(bank_name, wanted):
    if bank_name not in opened:
        where = [home[bank_name], *extra, src]
        path = next(p for p in (os.path.join(d, bank_name + '.fsb') for d in where) if os.path.exists(p))
        opened[bank_name] = fsb5.FSB5(open(path, 'rb').read())
    bank = opened[bank_name]
    folder = os.path.join(out, bank_name)
    os.makedirs(folder, exist_ok=True)
    failed = 0
    for idx in wanted:
        sample = bank.samples[idx]
        meta = sample.metadata.get(fsb5.MetadataChunkType.VORBISDATA)
        if meta is None or meta.crc32 not in codebooks:
            failed += 1
            continue
        if meta.crc32 not in setups:
            setups[meta.crc32] = mode_sizes(codebooks[meta.crc32])
        with open(os.path.join(folder, '%d.vpk' % idx), 'wb') as f:
            f.write(struct.pack('<4sIBII', b'VPK1', meta.crc32, sample.channels, sample.frequency, sample.samples))
            f.write(sample.data)
    if failed:
        print(bank_name, len(wanted), 'failed %d' % failed, flush=True)


for b in sorted({b for b, _ in used}):
    convert(banks[b], sorted(s for bb, s in used if bb == b))

# only list samples that were actually written, so the other variants of a sound get picked
for key in list(used_defs):
    used_defs[key] = [w for w in used_defs[key] if os.path.exists(os.path.join(out, banks[w[0]], '%d.vpk' % w[1]))]
silent = 0
for e in table.values():
    had = bool(e['i'])
    e['i'] = [i for i in e['i'] if used_defs[i[0]]]
    silent += had and not e['i']
json.dump({'banks': banks, 'defs': used_defs, 'events': table,
           'setups': {str(k): [base64.b64encode(codebooks[k]).decode(), v] for k, v in setups.items()}},
          open(os.path.join(out, 'events.json'), 'w'), separators=(',', ':'))
have = sum(os.path.exists(os.path.join(out, banks[b], '%d.vpk' % s)) for b, s in used)
print('samples written %d of %d; events left silent: %d of %d' % (have, len(used), silent, len(table)))

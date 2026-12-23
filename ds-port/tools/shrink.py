"""Make a much smaller copy of a finished build.
Usage: shrink.py <build dir> <small dir> [work dir for reusable results]

Exact: animations, scripts, tables, fonts' metrics, colour cubes and other lookup art (LZMA).
Re-encoded: pictures (AVIF) and sound (Opus). Sounds no script can name are left out.
Set ART (0-100, default 54), and SOUND (a multiplier on the bitrates, default 1).
Needs numpy, pillow with AVIF, and ffmpeg with libopus."""
import gzip, hashlib, io, json, lzma, os, re, shutil, struct, subprocess, sys, zlib
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

src, dst = sys.argv[1:3]
work = sys.argv[3] if len(sys.argv) > 3 else dst + '.work'
ART, SOUND = int(os.environ.get('ART', 54)), float(os.environ.get('SOUND', 1))
CORES = os.cpu_count()


def raw(path):
    b = open(path, 'rb').read()
    return gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b


# ---------------------------------------------------------------- exact
def squeeze(b, kind=0):
    """Header of our own: 'LZ', 1, kind, raw size, LZMA settings, raw LZMA stream."""
    body, best = columns(b) if kind else b, None
    for lc, lp, pb in ((3, 0, 2), (0, 2, 2), (3, 0, 0)):
        c = lzma.compress(body, format=lzma.FORMAT_RAW, filters=[{
            'id': lzma.FILTER_LZMA1, 'preset': 9 | lzma.PRESET_EXTREME, 'dict_size': max(4096, min(1 << 27, len(body))), 'lc': lc, 'lp': lp, 'pb': pb}])
        if best is None or len(c) < len(best[1]):
            best = (pb * 45 + lp * 9 + lc, c)
    return struct.pack('<2sBBIB', b'LZ', 1, kind, len(b), best[0]) + best[1]


def columns(d):
    """anim.bin with the 40-byte element records pulled apart by column; see unpack.c."""
    word = lambda o: struct.unpack_from('<I', d, o)[0]
    heads, elements, p = [d[:24]], [], 24
    for _ in range(word(20)):
        q = p
        p += 4 + word(p) + 9
        frames = word(p)
        p += 4
        heads.append(d[q:p])
        for _ in range(frames):
            q = p
            p += 16
            p += 4 + 4 * word(p)
            n = word(p)
            p += 4
            heads.append(d[q:p])
            elements.append(d[p:p + 40 * n])
            p += 40 * n
    heads.append(d[p:])
    heads, e = b''.join(heads), b''.join(elements)
    out = bytearray(len(e))
    n = len(e) // 40
    for c in range(10):
        for b in range(4):
            out[4 * n * c + b:4 * n * (c + 1):4] = e[4 * c + b::40]
    return struct.pack('<I', len(heads)) + heads + bytes(out)


# ---------------------------------------------------------------- pictures
# read by their exact values, or drawn as colour ramps: these stay as they are
EXACT = re.compile(r'colour_cube|_cc\.tex|noise_?ramp|/fx/|ramp|minimap/|falloff')


def picture(path):
    from pictures import pixels, levels
    from PIL import Image
    b = raw(path)
    exact = EXACT.search(path)
    keep = squeeze(b) if exact or len(b) < 100000 else None
    if exact or keep and len(keep) < 700:
        return keep
    px = pixels(b)
    # interface art is shown at full size, so it gets a little more
    q = ART + (12 if re.search(r'/(images|bigportraits|fonts)/', path) else 0)
    s = io.BytesIO()
    im = Image.fromarray(px)
    if (px[:, :, 3] == 255).all():
        im = im.convert('RGB')
    im.save(s, 'AVIF', quality=q, speed=6, subsampling='4:2:0', max_threads=1)
    s = s.getvalue()
    return keep if keep and len(keep) <= len(s) else s


# ---------------------------------------------------------------- sound
FLIP = bytes(int('{:08b}'.format(i)[::-1], 2) for i in range(256))


def ogg_crc(page):
    """Ogg's checksum is zlib's with every byte and the result bit-reversed."""
    c = zlib.crc32(page.translate(FLIP), 0xffffffff) ^ 0xffffffff
    return int('{:032b}'.format(c)[::-1], 2)


def ogg(vpk, setups):
    """The Vorbis packets with Ogg pages around them again, as web/ogg.js does."""
    import base64
    crc, channels, rate, total = struct.unpack_from('<IBII', vpk, 4)
    setup, sizes = setups[str(crc)]
    packets, at, granule, previous = [], 17, 0, 0
    while at + 2 <= len(vpk):
        n, = struct.unpack_from('<H', vpk, at)
        at += 2
        if not n or n == 0xffff or at + n > len(vpk):
            break
        size = sizes[vpk[at] >> 1 & 1]
        if previous:
            granule += (previous + size) // 4
        previous = size
        packets.append((vpk[at:at + n], granule))
        at += n
    if packets and total < granule:
        packets[-1] = (packets[-1][0], total)
    head = b'\x01vorbis' + struct.pack('<IBIIIIBB', 0, channels, rate, 0, 0, 0, 0xb8, 1)
    out, seq = [], 0

    def page(group, flags):
        nonlocal seq
        lacing = b''.join(b'\xff' * (len(p) // 255) + bytes([len(p) % 255]) for p, _ in group)
        h = b'OggS\0' + bytes([flags]) + struct.pack('<qIII', group[-1][1], 1, seq, 0) + bytes([len(lacing)]) + lacing + b''.join(p for p, _ in group)
        out.append(h[:22] + struct.pack('<I', ogg_crc(h)) + h[26:])
        seq += 1
    page([(head, 0)], 2)
    page([(b'\x03vorbis' + b'\0' * 8 + b'\x01', 0), (base64.b64decode(setup), 0)], 0)
    group, segments = [], 0
    for p in packets:
        s = len(p[0]) // 255 + 1
        if segments + s > 255:
            page(group, 0)
            group, segments = [], 0
        group.append(p)
        segments += s
    if group:
        page(group, 4)
    return b''.join(out), channels, rate, total


def opus_packets(b):
    """The packets of an Ogg Opus file, its pre-skip, and its last granule position."""
    at, packets, part, granule = 0, [], b'', 0
    while at < len(b):
        g, n = struct.unpack_from('<q', b, at + 6)[0], b[at + 26]
        body = at + 27 + n
        for s in b[at + 27:at + 27 + n]:
            part += b[body:body + s]
            body += s
            if s < 255:
                packets.append(part)
                part = b''
        granule = max(granule, g)
        at = body
    return packets[2:], struct.unpack_from('<H', packets[0], 10)[0], granule


def loudness(b):
    import numpy as np
    r = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', '-', '-ar', '48000', '-f', 'f32le', '-'], input=b, capture_output=True).stdout
    return 10 * float(np.log10((np.frombuffer(r, np.float32) ** 2).sum() + 1e-9))


def sound(path, setups, kbps):
    o, channels, rate, total = ogg(open(path, 'rb').read(), setups)
    r = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-f', 'ogg', '-i', '-',
                        '-af', 'apad=pad_dur=0.03', '-c:a', 'libopus', '-b:a', str(round(kbps * SOUND * 1000)),
                        '-vbr', 'on', '-compression_level', '10', '-application', 'lowdelay', '-frame_duration', '20', '-f', 'opus', '-'], input=o, capture_output=True)
    if r.returncode or not r.stdout:
        raise RuntimeError(path + ' ' + r.stderr.decode()[-300:])
    # below about 32 kbps Opus narrows stereo, which guts sounds whose sides differ a lot: those get more
    if channels == 2 and kbps * SOUND < 34 and loudness(o) - loudness(r.stdout) > 0.4:
        return sound(path, setups, 36 / SOUND)
    # (the usual mode's speech half makes effects quieter and duller; low delay keeps the levels)
    packets, skip, end = opus_packets(r.stdout)
    length = round(total * 48000 / rate)
    body = b''.join((bytes([len(p)]) if len(p) < 252 else bytes([252 + (len(p) & 3), len(p) - 252 - (len(p) & 3) >> 2])) + p for p in packets)
    return struct.pack('<4sBHI', b'OPK1', channels, skip, length) + body


def nameable(game_lua, table):
    """Events a script could name: written out in full, or starting like a string that gets something appended."""
    whole, starts = set(), set()
    clean = lambda s: re.sub(r'^/?(dontstarve/)?', '', s.lower())
    for text in game_lua:
        for m in re.finditer(r'''(["'])([^"'\n]*/[^"'\n]*)\1(\s*\.\.)?''', text):
            s = clean(m.group(2))
            whole.add(s)
            if len(s) > 3 and (m.group(3) or s[-1] in '/_'):
                starts.add(s)
        # string.format("a/%s/b")
        for m in re.finditer(r'''["']([^"'\n%]*/[^"'\n%]*)%''', text):
            starts.add(clean(m.group(1)))
    starts.discard('')
    starts = tuple(starts)
    return {e for e in table if e.lower() in whole or e.lower().startswith(starts)}


# ---------------------------------------------------------------- the lot
def job(args):
    kind, path, extra, out = args
    b = open(path, 'rb').read()
    settings = '%s|%s|%s' % (kind, ART if kind == 'picture' else '', 'ld2 %s' % (extra[1] * SOUND) if kind == 'sound' else '')
    mark = hashlib.sha1(b + settings.encode() + (path.encode() if kind == 'picture' else b'')).hexdigest()
    cache = os.path.join(work, mark[:2], mark)
    if not os.path.exists(cache):
        r = picture(path) if kind == 'picture' else sound(path, *extra) if kind == 'sound' else squeeze(raw(path), 1 if kind == 'anim' else 0)
        os.makedirs(os.path.dirname(cache), exist_ok=True)
        with open(cache + '.%d' % os.getpid(), 'wb') as h:
            h.write(r)
        os.rename(cache + '.%d' % os.getpid(), cache)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    if os.path.exists(out):
        os.remove(out)
    os.link(cache, out)
    return kind, len(b), os.path.getsize(cache)


def main():
    table = json.load(open(os.path.join(src, 'data/sound/events.json')))
    listing = json.load(open(os.path.join(src, 'scripts.json')))
    blob = raw(os.path.join(src, 'scripts.bin'))
    keep = nameable((blob[o:o + n].decode('latin1') for name, o, n in listing if name.startswith('/game/')), table['events'])
    print('events', len(table['events']), 'nameable', len(keep))
    table['events'] = {k: v for k, v in table['events'].items() if k in keep}
    used = {str(i[0]) for v in table['events'].values() for i in v['i']}
    table['defs'] = {k: v for k, v in table['defs'].items() if k in used}
    # the same recording often sits in several banks: keep one
    first, seen = {}, {}
    for d in table['defs'].values():
        for x in d:
            if (x[0], x[1]) not in first:
                with open(os.path.join(src, 'data/sound', '%s/%d.vpk' % (table['banks'][x[0]], x[1])), 'rb') as h:
                    first[x[0], x[1]] = seen.setdefault(hashlib.sha1(h.read()).digest(), (x[0], x[1]))
            x[0], x[1] = first[x[0], x[1]]
    rates = {}
    for v in table['events'].values():
        music = 'music' in v['bus'] and 'amb' not in v['bus']
        for i in v['i']:
            for b, s, _ in table['defs'][str(i[0])]:
                rates[b, s] = rates.get((b, s), False) or music
    setups = table.pop('setups')
    table['opus'] = 1

    jobs, small = [], {}
    for root, dirs, files in os.walk(src):
        rel = os.path.relpath(root, src)
        for f in sorted(files):
            p, o = os.path.join(root, f), os.path.join(dst, rel, f)
            if f.endswith('.vpk') or 'fallback_full' in rel:   # (the page has no use for the fallback fonts)
                continue
            if f.endswith('.tex'):
                jobs.append(('picture', p, None, o))
            elif f == 'anim.bin':
                jobs.append(('anim', p, None, o))
            elif rel.startswith('data') and f != 'events.json' or f in ('scripts.bin', 'scripts.json'):
                jobs.append(('exact', p, None, o))
            elif rel == '.' and f not in ('vorbis.js', 'vorbis.wasm'):
                small[f] = p
    for (b, s), music in rates.items():
        name = '%s/%d' % (table['banks'][b], s)
        p = os.path.join(src, 'data/sound', name + '.vpk')
        with open(p, 'rb') as h:
            h.seek(8)
            channels, rate, length = struct.unpack('<BII', h.read(9))
        ambience = re.search('amb|stream|_LP', table['banks'][b], re.I)
        kbps = 56 if music and channels == 2 else 24 if channels == 2 and ambience else 40 if channels == 2 else 20 if ambience else 24
        now = os.path.getsize(p) * 8 / 1000 * rate / max(1, length)   # never spend more than about what is there
        kbps = round(max(8 * channels, min(kbps * min(1, max(rate, 20000) / 32000), 0.8 * now)), 1)
        jobs.append(('sound', p, (setups, kbps + 0.01 * (channels == 2 and kbps < 34)), os.path.join(dst, 'data/sound', name + '.opk')))
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    os.makedirs(dst)
    for f, p in small.items():
        shutil.copy(p, os.path.join(dst, f))
    # its own address stamp, so a browser never mixes files kept from the full build with these
    page = open(os.path.join(dst, 'index.html')).read()
    with open(os.path.join(dst, 'index.html'), 'w') as h:
        h.write(re.sub(r'(\?v=[0-9a-f]+)\b', r'\1s', page))
    with open(os.path.join(dst, 'data-sound.tmp'), 'w') as h:
        json.dump(table, h, separators=(',', ':'))
    jobs.append(('exact', os.path.join(dst, 'data-sound.tmp'), None, os.path.join(dst, 'data/sound/events.json')))
    jobs.sort(key=lambda j: -os.path.getsize(j[1]))
    totals = {}
    with ProcessPoolExecutor(CORES) as pool:
        for n, (kind, a, b) in enumerate(pool.map(job, jobs, chunksize=4)):
            t = totals.setdefault(kind, [0, 0, 0])
            t[0] += 1
            t[1] += a
            t[2] += b
            if n % 4000 == 0:
                print(n, 'of', len(jobs), flush=True)
    os.remove(os.path.join(dst, 'data-sound.tmp'))
    for kind, (n, a, b) in totals.items():
        print('%-8s %6d files %7.1f MB -> %6.1f MB' % (kind, n, a / 1e6, b / 1e6))
    print('total %.1f MB' % (sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(dst) for f in fs) / 1e6))


if __name__ == '__main__':
    main()

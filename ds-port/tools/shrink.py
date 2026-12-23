"""Make a much smaller copy of a finished build.
Usage: shrink.py <build dir> <small dir> [work dir for reusable results]

Exact: scripts, tables, fonts' metrics, colour cubes and other lookup art (LZMA).
Rounded to under half an art pixel: where animated parts are drawn. Re-encoded: pictures (AVIF) and sound (Opus). Sounds no script can name are left out.
Set ART (0-100, default 38), and SOUND (a multiplier on the bitrates, default 1).
Needs numpy, pillow with AVIF, and ffmpeg with libopus."""
import ctypes, gzip, hashlib, io, json, lzma, os, re, shutil, struct, subprocess, sys, zlib
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

src, dst = sys.argv[1:3]
work = sys.argv[3] if len(sys.argv) > 3 else dst + '.work'
ART, SOUND = int(os.environ.get('ART', 38)), float(os.environ.get('SOUND', 1))
CORES = os.cpu_count()


def raw(path):
    b = open(path, 'rb').read()
    return gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b


# ---------------------------------------------------------------- exact
def squeeze(b, kind=0):
    """Header of our own: 'LZ', 1, kind, raw size, LZMA settings, raw LZMA stream."""
    best = lz(columns(b) if kind == 1 else pieces(b) if kind == 3 else b)
    return struct.pack('<2sBBIB', b'LZ', 1, kind, len(b), best[0]) + best[1]


def lz(body):
    best = None
    for lc, lp, pb in ((3, 0, 2), (0, 2, 2), (3, 0, 0)):
        c = lzma.compress(body, format=lzma.FORMAT_RAW, filters=[{
            'id': lzma.FILTER_LZMA1, 'preset': 9 | lzma.PRESET_EXTREME, 'dict_size': max(4096, min(1 << 27, len(body))), 'lc': lc, 'lp': lp, 'pb': pb}])
        if best is None or len(c) < len(best[1]):
            best = (pb * 45 + lp * 9 + lc, c)
    return best


packer = None


def animation(b):
    """anim.bin with every position rounded to under half an art pixel (animpack.c), the rest exact."""
    global packer
    if not packer:
        packer = ctypes.CDLL(os.path.join(work, 'animpack.so'))
    out = ctypes.create_string_buffer(len(b) + 1000)
    n = packer.pack(b, len(b), out)
    if not n:
        return squeeze(b, 1)
    c = columns(b)
    heads, = struct.unpack_from('<I', c)
    size = (len(c) - 4 - heads) // 10
    p = 4 + heads
    body = c[:p + 3 * size] + c[p + 9 * size:]
    props, packed = lz(body)
    r = struct.pack('<2sBBIBII', b'LZ', 1, 2, len(b), props, len(body), len(packed)) + packed + out.raw[:n]
    exact = squeeze(b, 1)
    return r if len(r) < len(exact) else exact


def pieces(d):
    """build.bin with its records pulled apart by column; None if it is not made of whole six-cornered pieces."""
    import numpy as np
    word = lambda o: struct.unpack_from('<I', d, o)[0]
    p = 20 + word(16)
    n = word(p)
    p += 4
    for _ in range(n):
        p += 4 + word(p)
    head, symbols, frames = d[:p], [], []
    for _ in range(word(8)):
        n = word(p + 4)
        symbols.append(d[p:p + 8])
        frames.append(d[p + 8:p + 8 + 32 * n])
        p += 8 + 32 * n
    n = word(p)
    if n % 6 or p + 4 + 24 * n > len(d):
        return None
    apart = lambda b, words: np.frombuffer(b, '<u4').reshape(-1, words).T.tobytes()
    return head + b''.join(symbols) + apart(b''.join(frames), 8) + d[p:p + 4] + apart(d[p + 4:p + 4 + 24 * n], 36) + d[p + 4 + 24 * n:]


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
EXACT = re.compile(r'colour_cube|_cc\.tex|noise_?ramp|/fx/|ramp|falloff')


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
    q = ART + (14 if re.search(r'/(images|bigportraits|fonts|minimap)/', path) else 0)
    s = io.BytesIO()
    im = Image.fromarray(px)
    if (px[:, :, 3] == 255).all():
        im = im.convert('RGB')
    im.save(s, 'AVIF', quality=q, speed=6, subsampling='4:2:0', max_threads=1, advanced={'tune': 'iq'})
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


def loudness(b, floats=0):
    import numpy as np
    r = b if floats else subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', '-', '-ar', '48000', '-f', 'f32le', '-'], input=b, capture_output=True).stdout
    return 10 * float(np.log10((np.frombuffer(r, np.float32) ** 2).sum() + 1e-9))


LOOP, FADE = 28, 2     # seconds


def shorter(o, channels):
    """A piece of a long ambience loop, as loud as the whole, its end faded into its start so that it still loops."""
    import numpy as np
    x = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', '-', '-ar', '48000', '-f', 'f32le', '-'], input=o, capture_output=True).stdout
    x = np.frombuffer(x, np.float32).reshape(-1, channels)
    n, fade = LOOP * 48000, FADE * 48000
    power = np.concatenate([[0], np.cumsum((x ** 2).sum(1), dtype=np.float64)])
    starts = np.arange(0, len(x) - n - fade, 24000)
    mean = (power[starts + n] - power[starts]) / n
    s = starts[np.argmin(np.abs(np.log((mean + 1e-9) / (power[-1] / len(x) + 1e-9))))]
    y, t = x[s:s + n].copy(), (np.arange(fade) / fade * np.pi / 2)[:, None]
    y[:fade] = x[s:s + fade] * np.sin(t) + x[s + n:s + n + fade] * np.cos(t)
    return y


def sound(path, setups, kbps, trim):
    o, channels, rate, total = ogg(open(path, 'rb').read(), setups)
    source, length, extra = ['-f', 'ogg', '-i', '-', '-af', 'apad=pad_dur=0.03'], round(total * 48000 / rate), o
    if trim:
        y = shorter(o, channels)
        source, length = ['-f', 'f32le', '-ar', '48000', '-ac', str(channels), '-i', '-'], len(y)
        o, extra = y.tobytes(), y.tobytes() + y[:1440].tobytes()       # runs on into its start: opusdec.c blends the seam

    def code(rate):
        r = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', *source, '-c:a', 'libopus', '-b:a', str(round(rate * SOUND * 1000)),
                            '-vbr', 'constrained' if trim else 'on', '-compression_level', '10', '-application', 'lowdelay', '-frame_duration', '20', '-f', 'opus', '-'], input=extra, capture_output=True)
        if r.returncode or not r.stdout:
            raise RuntimeError(path + ' ' + r.stderr.decode()[-300:])
        return r.stdout
    # (the usual mode's speech half makes effects quieter and duller; low delay keeps the levels)
    b = code(kbps)
    # below about 32 kbps Opus narrows stereo, which guts sounds whose sides differ a lot: those get more
    if channels == 2 and kbps * SOUND < 34 and loudness(o, trim and channels) - loudness(b) > 0.5:
        b = code((33 if trim else 36) / SOUND)
    packets, skip, end = opus_packets(b)
    # every packet starts with the same byte, as a rule: keep it once
    same = len({p[0] for p in packets}) == 1
    head = struct.pack('<4sBHIB', b'OPK2', channels + 128 * trim, skip, length, packets[0][0]) if same else struct.pack('<4sBHI', b'OPK1', channels + 128 * trim, skip, length)
    packets = [p[1:] for p in packets] if same else packets
    return head + b''.join((bytes([len(p)]) if len(p) < 252 else bytes([252 + (len(p) & 3), len(p) - 252 - (len(p) & 3) >> 2])) + p for p in packets)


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


def unnamed(game_lua):
    """Animation folders whose name, and whose art's name, no script holds, whole or as the start of a built-up name."""
    text = '\n'.join(game_lua).lower()
    words = set(re.findall(r'[a-z0-9_\-]+', text))
    starts = tuple({m.group(1) for m in re.finditer(r'''["'](?:anim/)?([a-z0-9_\-]{3,})["']\s*\.\.''', text)} | {m.group(1) for m in re.finditer(r'([a-z0-9_\-]{3,})%[sd]', text)})
    ends = tuple({m.group(1) for m in re.finditer(r'''\.\.\s*["']([a-z0-9_\-]{3,})(?:\.zip)?["']''', text)})
    named = lambda n: n in words or n.startswith(starts) or n.endswith(ends)
    out = set()
    for root, _, files in os.walk(os.path.join(src, 'data')):
        if os.path.basename(os.path.dirname(root)) != 'anim' or named(os.path.basename(root).lower()):
            continue
        if 'build.bin' in files:
            b = raw(os.path.join(root, 'build.bin'))
            if named(b[20:20 + struct.unpack_from('<I', b, 16)[0]].decode('latin1').lower()):
                continue
        out.add(root)
    return out


# ---------------------------------------------------------------- the lot
def job(args):
    kind, path, extra, out = args
    b = open(path, 'rb').read()
    settings = '%s|%s|%s' % ({'anim': 'anim 256 4'}.get(kind, kind), 'iq%d' % ART if kind == 'picture' else '', 'ld6 %s %s' % (extra[1] * SOUND, extra[2] and (LOOP, FADE)) if kind == 'sound' else '')
    mark = hashlib.sha1(b + settings.encode() + (path.encode() if kind == 'picture' else b'')).hexdigest()
    cache = os.path.join(work, mark[:2], mark)
    if not os.path.exists(cache):
        r = picture(path) if kind == 'picture' else sound(path, *extra) if kind == 'sound' else animation(raw(path)) if kind == 'anim' else squeeze(raw(path), 3 if kind == 'build' and pieces(raw(path)) else 0)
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
    once = {i[0] for v in table['events'].values() for i in v['i'] if not i[3]}
    loops = {os.path.join(src, 'data/sound', '%s/%d.vpk' % (table['banks'][b], s)) for d, x in table['defs'].items() for b, s, _ in x}
    loops -= {os.path.join(src, 'data/sound', '%s/%d.vpk' % (table['banks'][b], s)) for d in once for b, s, _ in table['defs'][str(d)]}
    setups = table.pop('setups')
    table['opus'] = 1

    jobs, small = [], {}
    idle = unnamed((blob[o:o + n].decode('latin1') for name, o, n in listing if name.startswith('/game/')))
    print('unused art folders', len(idle))
    for root, dirs, files in os.walk(src):
        rel = os.path.relpath(root, src)
        if root in idle:
            continue
        for f in sorted(files):
            p, o = os.path.join(root, f), os.path.join(dst, rel, f)
            if f.endswith('.vpk') or 'fallback_full' in rel:   # (the page has no use for the fallback fonts)
                continue
            if f.endswith('.tex'):
                jobs.append(('picture', p, None, o))
            elif f == 'anim.bin':
                jobs.append(('anim', p, None, o))
            elif f == 'build.bin':
                jobs.append(('build', p, None, o))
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
        long = p in loops and not music and length / rate > LOOP + FADE + 4
        kbps = (56 if music else 22 if long else 26 if ambience else 36) if channels == 2 else 14 if ambience and not music else 22
        now = os.path.getsize(p) * 8 / 1000 * rate / max(1, length)   # never spend more than about what is there
        kbps = round(max(8 * channels, min(kbps * min(1, max(rate, 16000) / 32000), 0.8 * now)), 1)
        jobs.append(('sound', p, (setups, kbps, long), os.path.join(dst, 'data/sound', name + '.opk')))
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
    here = os.path.dirname(os.path.abspath(__file__))
    os.makedirs(work, exist_ok=True)
    subprocess.run([os.environ.get('CC', 'cc'), '-O2', '-shared', '-fPIC', '-o', os.path.join(work, 'animpack.so'), os.path.join(here, 'animpack.c'), '-lm'], check=True)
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

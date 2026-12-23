"""Check every gzipped art file in a build unpacks to exactly the original.
Usage: checkpack.py <game data dir> <build dir>"""
import gzip, json, os, sys, zipfile

data, out = sys.argv[1], sys.argv[2]
zips, checked, bad, raw_bytes, packed_bytes = {}, 0, [], 0, 0
for root, _, files in os.walk(os.path.join(out, 'data')):
    for f in files:
        p = os.path.join(root, f)
        with open(p, 'rb') as h:
            b = h.read()
        if b[:2] != b'\x1f\x8b':
            continue
        rel = os.path.relpath(p, os.path.join(out, 'data')).replace(os.sep, '/')
        src = os.path.join(data, rel)
        if os.path.isfile(src):
            want = open(src, 'rb').read()
        else:  # unpacked from <folder>.zip
            z = os.path.join(data, os.path.dirname(rel) + '.zip')
            if z not in zips:
                zips[z] = zipfile.ZipFile(z)
            want = zips[z].read(os.path.basename(rel))
        got = gzip.decompress(b)
        checked += 1
        raw_bytes += len(got)
        packed_bytes += len(b)
        if got != want:
            bad.append(rel)
# a file stored once for several names must match each of the originals
listing = os.path.join(out, 'data', 'alias.json')
for copy, kept in (json.load(open(listing)).items() if os.path.exists(listing) else []):
    rel = copy[len('data/'):]
    src = os.path.join(data, rel)
    if os.path.isfile(src):
        want = open(src, 'rb').read()
    else:
        z = os.path.join(data, os.path.dirname(rel) + '.zip')
        if z not in zips:
            zips[z] = zipfile.ZipFile(z)
        want = zips[z].read(os.path.basename(rel))
    with open(os.path.join(out, kept), 'rb') as h:
        got = h.read()
    if got[:2] == b'\x1f\x8b':
        got = gzip.decompress(got)
    checked += 1
    if got != want:
        bad.append(copy)
print('files checked: %d, different: %d, %d MB -> %d MB' % (checked, len(bad), raw_bytes // 1000000, packed_bytes // 1000000))
print(*bad[:10], sep='\n')
sys.exit(1 if bad else 0)

"""Check every built sound against vgmstream decoding the game's own bank.
Usage: checksound.py <game data/sound> <built data/sound> <vgmstream-cli> [DLC sound dir ...]   (needs node)"""
import os, sys, json, subprocess, tempfile, wave, io, struct
from concurrent.futures import ThreadPoolExecutor

src, built, cli = sys.argv[1:4]
folders = [src, *sys.argv[4:]]


def original(bank):
    return next(p for p in (os.path.join(d, bank + '.fsb') for d in folders) if os.path.exists(p))
here = os.path.dirname(os.path.abspath(__file__))
table = json.load(open(os.path.join(built, 'events.json')))
samples = sorted({(w[0], w[1]) for ws in table['defs'].values() for w in ws})
work = tempfile.mkdtemp(prefix='checksound-')
js = '''const fs=require('fs'),path=require('path');const {Ogg}=require(process.argv[1]);
const t=JSON.parse(fs.readFileSync(process.argv[2]+'/events.json'));
for (const l of fs.readFileSync(0,'utf8').split('\\n')) { if(!l) continue; const [bank,i]=l.split(' ');
  const b=fs.readFileSync(`${process.argv[2]}/${bank}/${i}.vpk`);
  fs.writeFileSync(`${process.argv[3]}/${bank}.${i}.ogg`, Ogg.fromPackets(b.buffer.slice(b.byteOffset,b.byteOffset+b.length), t.setups)); }'''
listing = ''.join('%s %d\n' % (table['banks'][b], i) for b, i in samples)
subprocess.run(['node', '-e', js, os.path.join(here, '..', 'web', 'ogg.js'), built, work], input=listing.encode(), check=True)


def pcm(args):
    r = subprocess.run([cli, '-i', '-p'] + args, capture_output=True)
    if r.returncode or len(r.stdout) < 44:
        return None
    with wave.open(io.BytesIO(r.stdout)) as w:
        return w.getnchannels(), w.getframerate(), w.readframes(w.getnframes())


def check(s):
    bank, i = table['banks'][s[0]], s[1]
    want = pcm(['-s', str(i + 1), original(bank)])
    got = pcm([os.path.join(work, '%s.%d.ogg' % (bank, i))])
    name = '%s/%d' % (bank, i)
    if want is None or got is None:
        return name, 'did not decode', 0
    if want[:2] != got[:2]:
        return name, 'format %s != %s' % (got[:2], want[:2]), 0
    a, b = want[2], got[2]
    frames = len(a) // (2 * want[0])
    if a == b:
        return name, 'same', frames
    n = min(len(a), len(b)) // 2
    worst = max((abs(x - y) for x, y in zip(struct.unpack('<%dh' % n, a[:2 * n]), struct.unpack('<%dh' % n, b[:2 * n]))), default=0)
    return name, 'differs: %d vs %d frames, largest step %d' % (len(b) // (2 * got[0]), frames, worst), frames


with ThreadPoolExecutor(8) as pool:
    results = list(pool.map(check, samples))
same = [r for r in results if r[1] == 'same']
print('%d samples, %d identical to vgmstream, %.1f minutes of audio' % (len(results), len(same), sum(r[2] for r in results) / 44100 / 60))
for r in [r for r in results if r[1] != 'same'][:15]:
    print(' ', r[0], r[1])
import shutil
shutil.rmtree(work)

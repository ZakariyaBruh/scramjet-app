"""KTEX to pixels, and pixels to AVIF, for the small build."""
import gzip, io, struct
import numpy as np
from PIL import Image


def levels(b):
    h, = struct.unpack_from('<I', b, 4)
    old = ((h >> 14) & 0x3ffff) == 0x3ffff
    comp, n = ((h >> 3) & 7, (h >> 9) & 15) if old else ((h >> 4) & 31, (h >> 13) & 31)
    out, off = [], 8 + 10 * n
    for i in range(n):
        w, hh, _, size = struct.unpack_from('<HHHI', b, 8 + 10 * i)
        out.append((w, hh, off, size))
        off += size
    return comp, out


def pixels(b, level=0):
    """The same RGBA the page's own decoder makes (premultiplied, as the game stores it)."""
    comp, ls = levels(b)
    w, h, off, size = ls[level]
    d = np.frombuffer(b, np.uint8, size, off)
    if comp == 4:
        return d.reshape(h, w, 4).copy()
    if comp == 5:
        return np.dstack([d[:w * h * 3].reshape(h, w, 3), np.full((h, w), 255, np.uint8)])
    bw, bh = (w + 3) // 4, (h + 3) // 4
    step = 8 if comp == 0 else 16
    d = d[:bw * bh * step].reshape(-1, step)
    c = d[:, step - 8:]
    c0, c1 = c[:, 0].astype(int) | c[:, 1].astype(int) << 8, c[:, 2].astype(int) | c[:, 3].astype(int) << 8

    def rgb(v):
        r, g, b = v >> 11 & 31, v >> 5 & 63, v & 31
        return np.stack([r << 3 | r >> 2, g << 2 | g >> 4, b << 3 | b >> 2], 1)
    a, e = rgb(c0), rgb(c1)
    pal = np.zeros((len(d), 4, 4), np.uint8)
    pal[:, 0, :3], pal[:, 1, :3] = a, e
    pal[:, :, 3] = 255
    four = (c0 > c1) | (comp != 0)
    pal[:, 2, :3] = np.where(four[:, None], (2 * a + e) // 3, (a + e) // 2)
    pal[:, 3, :3] = np.where(four[:, None], (a + 2 * e) // 3, 0)
    pal[~four, 3, 3] = 0
    bits = c[:, 4:8].copy().view('<u4')[:, 0]
    pick = (bits[:, None] >> (2 * np.arange(16, dtype=np.uint32))) & 3
    px = pal[np.arange(len(d))[:, None], pick]
    if comp == 2:
        a0, a1 = d[:, 0].astype(int), d[:, 1].astype(int)
        t = np.zeros((len(d), 8), int)
        t[:, 0], t[:, 1] = a0, a1
        big = a0 > a1
        for i in range(1, 7):
            t[:, i + 1] = ((7 - i) * a0 + i * a1) // 7
        for i in range(1, 5):
            t[:, i + 1] = np.where(big, t[:, i + 1], ((5 - i) * a0 + i * a1) // 5)
        t[:, 6], t[:, 7] = np.where(big, t[:, 6], 0), np.where(big, t[:, 7], 255)
        ab = np.zeros((len(d), 8), np.uint8)
        ab[:, :6] = d[:, 2:8]
        ab = ab.view('<u8')[:, 0]
        px[:, :, 3] = t[np.arange(len(d))[:, None], ((ab[:, None] >> (3 * np.arange(16, dtype=np.uint64))) & np.uint64(7)).astype(int)]
    elif comp == 1:
        n = d[:, :8]
        px[:, :, 3] = np.stack([n & 15, n >> 4], 2).reshape(len(d), 16) * 17
    return px.reshape(bh, bw, 4, 4, 4).transpose(0, 2, 1, 3, 4).reshape(bh * 4, bw * 4, 4)[:h, :w]


def read(path):
    raw = open(path, 'rb').read()
    return gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw

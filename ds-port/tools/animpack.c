/* Packs the positions in an anim.bin: every drawn element's 2x2 matrix and offset, rounded to
   1/256 and 1/4 of an art pixel, predicted from where the same part was in the frame before,
   and written with adaptive bits like LZMA's. unpack.c holds the reader; the model must match.
   Usage as a library: pack(anim.bin, size, out) -> bytes written, 0 if it cannot. */
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdint.h>
typedef uint8_t u8; typedef uint16_t u16; typedef uint32_t u32; typedef uint64_t u64;
static u64 low; static u32 range, cache_n; static u8 cache, *o;
static void shift(void) {
  if ((u32)low < 0xff000000u || (low >> 32)) {
    u8 c = cache; do { *o++ = c + (u8)(low >> 32); c = 0xff; } while (--cache_n); cache = (u8)(low >> 24);
  }
  cache_n++; low = (u32)low << 8 & 0xffffffffu;
}
#include "../web/animmodel.h"
static void bit(Bit *p, int b) {
  u32 bound = (range >> 12) * chance(p);
  if (!b) range = bound; else { low += bound; range -= bound; }
  learn(p, b);
  while (range < 0x1000000u) { range <<= 8; shift(); }
}
static void half(int b) { range >>= 1; if (b) low += range; while (range < 0x1000000u) { range <<= 8; shift(); } }
#ifdef STATS
double spent[6];
#define BEG double z = o - out + cache_n - log2(range) / 8
#define END spent[c] += o - out + cache_n - log2(range) / 8 - z
#else
#define BEG
#define END
#endif
static void put(Model *m, int ctx, int v) {
  u32 a = v < 0 ? -v : v; int n = 0, i, t = 1;
  while (a >> n) n++;
  for (i = 0; i < 5; i++) { int b = n >> (4 - i) & 1; bit(&m->size[ctx][t], b); t = t * 2 + b; }
  if (!n) return;
  bit(&m->sign[ctx], v < 0);
  for (i = n - 2, t = 1; i >= 0; i--) { int b = a >> i & 1; if (n - 2 - i < 3) { bit(&m->top[n][t], b); t = t * 2 + b; } else half(b); }
}
static u32 rd(const u8 *p) { u32 v; memcpy(&v, p, 4); return v; }
static int q(const u8 *p, int c) { float f; memcpy(&f, p, 4); return (int)lrintf(f * (c < 4 ? STEP_M : STEP_T)); }
u32 pack(const u8 *d, u32 size, u8 *out) {
  const u8 *p = d + 24; u32 anims = rd(d + 20), a, frame = 0; int c;
  low = 0; range = 0xffffffffu; cache = 0; cache_n = 1; o = out;
  reset();
  for (a = 0; a < anims; a++) {
    u32 nf, f; p += 4 + rd(p) + 9; nf = rd(p); p += 4;
    for (f = 0; f < nf; f++) {
      u32 ne, e; frame++; p += 16; p += 4 + 4 * rd(p); ne = rd(p); p += 4;
      for (e = 0; e < ne; e++, p += 40) {
        Part *t = find(rd(p), rd(p + 8), frame); int v[6], big = 0;
        for (c = 0; c < 6; c++) { int g; v[c] = q(p + 12 + 4 * c, c); g = guess(t, frame, c, v); BEG; put(&model[c], context(t, c, big), v[c] - g); END; big = carry(big, v[c] - g); }
        store(t, frame, v);
      }
    }
  }
  for (c = 0; c < 5; c++) shift();
  return used == PARTS ? 0 : o - out;
}

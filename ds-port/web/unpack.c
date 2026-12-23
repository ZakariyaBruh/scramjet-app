/* LZMA decoder, plus the undoing of the reordering the small build applies first.
   Plain wasm without a runtime; the page hands it one block of memory. Written from the
   format's public specification. */
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32;
#define EXPORT(n) __attribute__((export_name(n)))
extern u8 __heap_base;

static const u8 *in, *in_end;
static u32 range, code;
static int bad;

static inline void norm(void) {
  if (range < 0x1000000u) { range <<= 8; if (in >= in_end) bad = 1; code = code << 8 | (in < in_end ? *in : 0); in++; }
}
static inline int bit(u16 *p) {
  u32 bound;
  norm();
  bound = (range >> 11) * *p;
  if (code < bound) { range = bound; *p += (2048 - *p) >> 5; return 0; }
  range -= bound; code -= bound; *p -= *p >> 5; return 1;
}
static u32 tree(u16 *p, int bits) { u32 m = 1; int i; for (i = 0; i < bits; i++) m = m << 1 | bit(p + m); return m - (1u << bits); }
static u32 rtree(u16 *p, int bits) { u32 m = 1, v = 0; int i; for (i = 0; i < bits; i++) { u32 b = bit(p + m); m = m << 1 | b; v |= b << i; } return v; }

typedef struct { u16 choice, choice2, low[16][8], mid[16][8], high[256]; } Len;
static u16 is_match[12][16], is_rep[12], is_rep0[12], is_rep1[12], is_rep2[12], is_rep0_long[12][16];
static u16 pos_slot[4][64], pos_special[128], align_[16], lit[0x300 << 4];
static Len len_m, len_r;

static void fill(u16 *p, u32 bytes) { u32 i; for (i = 0; i < bytes / 2; i++) p[i] = 1024; }
static u32 length(Len *l, u32 ps) {
  if (!bit(&l->choice)) return tree(l->low[ps], 3);
  if (!bit(&l->choice2)) return 8 + tree(l->mid[ps], 3);
  return 16 + tree(l->high, 8);
}

/* returns 1 when exactly n bytes came out */
static int lzma(const u8 *src, u32 size, u8 *out, u32 n, int lc, int lp, int pb) {
  u32 pos = 0, state = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0, i;
  if (lc + lp > 4 || size < 5) return 0;
#define F(a) fill((u16 *)&a, sizeof a)
  F(is_match); F(is_rep); F(is_rep0); F(is_rep1); F(is_rep2); F(is_rep0_long); F(pos_slot); F(pos_special); F(align_); F(lit); F(len_m); F(len_r);
  in = src; in_end = src + size; bad = 0; range = 0xffffffffu; code = 0; in++;
  for (i = 0; i < 4; i++) code = code << 8 | *in++;
  while (pos < n && !bad) {
    u32 ps = pos & ((1u << pb) - 1), len;
    if (!bit(&is_match[state][ps])) {
      u32 prev = pos ? out[pos - 1] : 0, sym = 1;
      u16 *p = lit + 0x300 * (((pos & ((1u << lp) - 1)) << lc) + (prev >> (8 - lc)));
      if (state >= 7) {
        u32 m = out[pos - r0 - 1];
        do { u32 mb = m >> 7 & 1, b; m <<= 1; b = bit(p + ((1 + mb) << 8) + sym); sym = sym << 1 | b; if (mb != b) break; } while (sym < 256);
      }
      while (sym < 256) sym = sym << 1 | bit(p + sym);
      out[pos++] = (u8)sym;
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      continue;
    }
    if (bit(&is_rep[state])) {
      if (!bit(&is_rep0[state])) {
        if (!bit(&is_rep0_long[state][ps])) {
          if (r0 >= pos) return 0;
          state = state < 7 ? 9 : 11; out[pos] = out[pos - r0 - 1]; pos++; continue;
        }
      } else {
        u32 d;
        if (!bit(&is_rep1[state])) d = r1;
        else { if (!bit(&is_rep2[state])) d = r2; else { d = r3; r3 = r2; } r2 = r1; }
        r1 = r0; r0 = d;
      }
      len = length(&len_r, ps); state = state < 7 ? 8 : 11;
    } else {
      u32 slot;
      r3 = r2; r2 = r1; r1 = r0;
      len = length(&len_m, ps); state = state < 7 ? 7 : 10;
      slot = tree(pos_slot[len < 4 ? len : 3], 6);
      if (slot < 4) r0 = slot;
      else {
        int direct = (slot >> 1) - 1;
        r0 = (2 | (slot & 1)) << direct;
        if (slot < 14) r0 += rtree(pos_special + r0 - slot, direct);
        else {
          u32 v = 0; int k;
          for (k = direct - 4; k > 0; k--) { u32 t; norm(); range >>= 1; code -= range; t = 0 - (code >> 31); code += range & t; v = (v << 1) + t + 1; }
          r0 += v << 4; r0 += rtree(align_, 4);
        }
      }
      if (r0 == 0xffffffffu) return 0;
    }
    if (r0 >= pos) return 0;
    len += 2;
    if (len > n - pos) return 0;
    { u8 *d = out + pos; const u8 *s = d - r0 - 1; pos += len; while (len--) *d++ = *s++; }
  }
  return pos == n && !bad;
}

static u32 word(const u8 *p) { return p[0] | p[1] << 8 | p[2] << 16 | (u32)p[3] << 24; }

/* anim.bin: the records in order, then the ten words of every drawn element column by column */
static int columns(const u8 *s, u32 n, u8 *d) {
  u32 heads = word(s), all = (n - 4 - heads) / 40, at = 0, anims, a;
  const u8 *h = s + 4, *c = h + heads; u8 *o = d;
  #define COPY(k) { u32 k_ = (k); while (k_--) *o++ = *h++; }
  anims = word(h + 20); COPY(24);
  for (a = 0; a < anims; a++) {
    u32 nf, f; COPY(4 + word(h) + 9); nf = word(h); COPY(4);
    for (f = 0; f < nf; f++) {
      u32 ne, e, k; COPY(16); COPY(4 + 4 * word(h)); ne = word(h); COPY(4);
      if (at + ne > all) return 0;
      for (e = 0; e < ne; e++, at++) for (k = 0; k < 10; k++) { const u8 *q = c + 4 * (all * k + at); *o++ = q[0]; *o++ = q[1]; *o++ = q[2]; *o++ = q[3]; }
    }
  }
  COPY((u32)(s + 4 + heads - h));
  return at == all && (u32)(o - d) == n - 4;
}

/* ---- animations whose positions animpack.c wrote */
#include "animmodel.h"
static int abit(Bit *p) {
  u32 bound; int b;
  norm();
  bound = (range >> 12) * chance(p);
  if (code < bound) { range = bound; b = 0; } else { range -= bound; code -= bound; b = 1; }
  learn(p, b);
  return b;
}
static int number(Model *m, int ctx) {
  int n = 0, i, t = 1, neg; u32 a = 1;
  for (i = 0; i < 5; i++) t = t * 2 + abit(&m->size[ctx][t]);
  n = t - 32;
  if (!n) return 0;
  neg = abit(&m->sign[ctx]);
  for (i = n - 2, t = 1; i >= 0; i--) {
    int b;
    if (n - 2 - i < 3) { b = abit(&m->top[n][t]); t = t * 2 + b; }
    else { norm(); range >>= 1; b = code >= range; if (b) code -= range; }
    a = a << 1 | b;
  }
  return neg ? -(int)a : (int)a;
}
/* s: the exact parts (records, then four columns: art, its frame, layer, depth); moves: the coded positions */
static int motion(const u8 *s, u32 n, const u8 *moves, u32 size, u8 *d) {
  u32 heads = word(s), all = (n - 4 - heads) / 16, at = 0, anims, a, frame = 0, i;
  const u8 *h = s + 4, *c = h + heads; u8 *o = d;
  reset();
  in = moves + 1; in_end = moves + size; bad = 0; range = 0xffffffffu; code = 0;
  for (i = 0; i < 4; i++) code = code << 8 | *in++;
  anims = word(h + 20); COPY(24);
  for (a = 0; a < anims; a++) {
    u32 nf, f; COPY(4 + word(h) + 9); nf = word(h); COPY(4);
    for (f = 0; f < nf; f++) {
      u32 ne, e; frame++; COPY(16); COPY(4 + 4 * word(h)); ne = word(h); COPY(4);
      if (at + ne > all || bad) return 0;
      for (e = 0; e < ne; e++, at++, o += 40) {
        u32 *w = (u32 *)o; int k, v[6], big = 0; Part *t;      /* wasm allows unaligned words */
        for (k = 0; k < 4; k++) w[k < 3 ? k : 9] = word(c + 4 * (all * k + at));
        t = find(w[0], w[2], frame);
        for (k = 0; k < 6; k++) { int r = number(&model[k], context(t, k, big)); v[k] = guess(t, frame, k, v) + r; big = carry(big, r); ((float *)o)[3 + k] = (float)v[k] / (k < 4 ? STEP_M : STEP_T); }
        store(t, frame, v);
      }
    }
  }
  COPY((u32)(s + 4 + heads - h));
  return at == all && used != PARTS ? (int)(o - d) : 0;
}

/* records of so many words that were pulled apart word by word */
static u8 *zip(u8 *o, const u8 *s, u32 n, u32 words) {
  u32 i, k;
  for (i = 0; i < n; i++) for (k = 0; k < words; k++) { *(u32 *)o = word(s + 4 * (n * k + i)); o += 4; }
  return o;
}
/* build.bin: names, all symbols, their frames by column, then the art's six-cornered pieces by column */
static int pieces(const u8 *s, u32 size, u8 *d) {
  const u8 *h = s, *end = s + size, *sym, *fr; u8 *o = d; u32 ns, i, k, n, all = 0, at = 0, nv;
  ns = word(h + 8); COPY(16); COPY(4 + word(h)); n = word(h); COPY(4);
  for (i = 0; i < n; i++) COPY(4 + word(h));
  sym = h; fr = h + 8 * ns;
  for (i = 0; i < ns; i++) all += word(sym + 8 * i + 4);
  if (fr + 32 * all + 4 > end) return 0;
  for (i = 0; i < ns; i++) {
    h = sym + 8 * i; n = word(h + 4); COPY(8);
    for (; n--; at++) for (k = 0; k < 8; k++) { *(u32 *)o = word(fr + 4 * (all * k + at)); o += 4; }
  }
  h = fr + 32 * all; nv = word(h); COPY(4);
  if (h + 24 * nv > end) return 0;
  o = zip(o, h, nv / 6, 36); h += 24 * nv;
  COPY((u32)(end - h));
  return (u32)(o - d) == size;
}

EXPORT("base") u8 *base(void) { return &__heap_base; }
/* src: the packed file; tmp: room for the raw size + 4; out: likewise. Returns the result's place, or 0. */
EXPORT("run") u8 *run(const u8 *src, u32 size, u8 *tmp, u8 *out) {
  u32 n = word(src + 4), body, packed; int kind = src[3], p = src[8];
  if (kind == 2) {
    body = word(src + 9); packed = word(src + 13);
    if (body > n + 4 || packed > size - 17 || !lzma(src + 17, packed, tmp, body, p % 9, p / 9 % 5, p / 45)) return 0;
    return (u32)motion(tmp, body, src + 17 + packed, size - 17 - packed, out) == n ? out : 0;
  }
  if (kind == 3) return lzma(src + 9, size - 9, tmp, n, p % 9, p / 9 % 5, p / 45) && pieces(tmp, n, out) ? out : 0;
  if (!lzma(src + 9, size - 9, tmp, kind ? n + 4 : n, p % 9, p / 9 % 5, p / 45)) return 0;
  if (!kind) return tmp;
  return columns(tmp, n + 4, out) ? out : 0;
}

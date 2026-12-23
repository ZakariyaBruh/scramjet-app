/* What animpack.c and unpack.c both assume about how animated parts move. */
#define STEP_M 256
#define STEP_T 4
/* an adaptive bit that learns fast at first, as most files are small */
typedef struct { u16 p, n; } Bit;
static const u8 pace[] = { 1, 2, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 6 };
static u32 chance(Bit *b) { u32 c = b->p >> 4; return c < 16 ? 16 : c > 4080 ? 4080 : c; }   /* of a 0, in 4096; no closer to the ends, as the reader takes one byte per bit */
static void learn(Bit *b, int v) { int k = pace[b->n]; if (b->n < sizeof pace - 1) b->n++; if (v) b->p -= b->p >> k; else b->p += (65535 - b->p) >> k; }
typedef struct { Bit size[64][32], sign[64], top[32][8]; } Model;
typedef struct { u32 key1, key2, frame; int n, at[6], by[6], miss[6]; } Part;
#define PARTS 16384
static Model model[6];
static Part part[PARTS];
static u32 used;       /* PARTS: more parts than there is room for, the file is no good */
static void reset(void) {
  u32 i;
  Bit *p = (Bit *)model;
  used = 0;
  _Static_assert(sizeof(Model) % sizeof(Bit) == 0, "");
  for (i = 0; i < sizeof model / (sizeof(Bit)); i++) p[i] = (Bit){ 32768, 0 };
  for (i = 0; i < PARTS; i++) part[i] = (Part){ 0 };
}
/* the same art on the same layer, the nth time it is seen in this frame */
static Part *find(u32 k1, u32 k2, u32 frame) {
  int n = 0; u32 h = (k1 * 0x9e3779b1u ^ k2 * 0x85ebca6bu) >> 7;
  for (;;) {
    Part *t = &part[h++ & (PARTS - 1)];
    if (!t->frame) { if (++used > PARTS / 2) { used = PARTS; return &part[0]; } t->key1 = k1; t->key2 = k2; t->n = n; return t; }
    if (t->key1 == k1 && t->key2 == k2) { if (t->frame != frame) return t; n++; }
  }
}
/* v: the numbers of this part already known (matrix a b c d, then the offset). A part that only turns keeps
   d = a and c = -b, so half of its matrix follows from the other half. */
static int guess(Part *t, u32 frame, int c, const int *v) {
  int g = t->at[c] + (t->frame + 1 == frame ? t->by[c] : 0), k = c == 3 ? 0 : 1, a, b;
  if (c != 2 && c != 3) return g;
  a = v[k] - t->at[k]; b = t->at[c];
  if (!t->frame) return c == 3 ? v[0] : -v[1];
  if (!a) return b;
  if (!t->at[k]) return c == 3 ? b + a : b - a;
  return b + (int)((long long)b * a / t->at[k]);      /* same proportion as the number it goes with */
}
static int small(int v) { u32 a = v < 0 ? -v : v; return a == 0 ? 0 : a < 3 ? 1 : a < 12 ? 2 : 3; }
static int context(Part *t, int c, int big) { return (!t->frame ? 0 : 1 + small(t->miss[c]) + 4 * (t->by[c] != 0)) + 16 * big; }
static int carry(int big, int v) { int s = small(v); return s > big ? s : big; }
static void store(Part *t, u32 frame, const int *v) {
  int c, next = t->frame && t->frame + 1 == frame, miss[6];
  for (c = 0; c < 6; c++) miss[c] = v[c] - guess(t, frame, c, v);
  for (c = 0; c < 6; c++) { t->miss[c] = miss[c]; t->by[c] = next ? v[c] - t->at[c] : 0; t->at[c] = v[c]; }
  t->frame = frame;
}

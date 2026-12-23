// Opus decoder for browsers that cannot play Ogg Opus themselves (Safari before 18.4). Links libopus.
#include <opus.h>
#include <stdlib.h>
#include <string.h>

// data: length-prefixed packets as shrink.py writes them; toc: the first byte left off them all, or -1;
// loop: the sound runs on into its own start for a bit, which is blended in so that the loop has no seam. Returns interleaved floats at 48 kHz, frames in *got.
float *opus_all(const unsigned char *d, int n, int channels, int skip, int frames, int toc, int loop, int *got) {
  int err, at = 0, have = 0, room = skip + frames + 5760;
  OpusDecoder *o = opus_decoder_create(48000, channels, &err);
  static unsigned char whole[1500];
  float *pcm = malloc(sizeof(float) * room * channels), *out;
  if (!o || !pcm) return 0;
  while (at < n && have + 5760 <= room) {
    int size = d[at++], r;
    const unsigned char *p;
    if (size >= 252 && at < n) size += 4 * d[at++];
    if (at + size > n) break;
    if (toc >= 0) { if (size > 1400) break; whole[0] = toc; memcpy(whole + 1, d + at, size); p = whole; } else p = d + at;
    r = opus_decode_float(o, p, toc < 0 ? size : size + 1, pcm + have * channels, 5760, 0);
    if (r > 0) have += r;
    at += size;
  }
  opus_decoder_destroy(o);
  have -= skip;
  *got = have < 0 ? 0 : have < frames ? have : frames;
  out = malloc(sizeof(float) * (*got ? *got : 1) * channels);
  for (at = 0; at < *got * channels; at++) out[at] = pcm[skip * channels + at];
  for (at = 0; loop && at < 480 && frames + at < have; at++)
    for (n = 0; n < channels; n++) out[at * channels + n] += (pcm[(skip + frames + at) * channels + n] - out[at * channels + n]) * (1 - at / 480.f);
  free(pcm);
  return out;
}

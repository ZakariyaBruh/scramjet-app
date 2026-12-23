// Opus decoder for browsers that cannot play Ogg Opus themselves (Safari before 18.4). Links libopus.
#include <opus.h>
#include <stdlib.h>

// data: length-prefixed packets as shrink.py writes them. Returns interleaved floats at 48 kHz, frames in *got.
float *opus_all(const unsigned char *d, int n, int channels, int skip, int frames, int *got) {
  int err, at = 0, have = 0, room = skip + frames + 5760;
  OpusDecoder *o = opus_decoder_create(48000, channels, &err);
  float *pcm = malloc(sizeof(float) * room * channels), *out;
  if (!o || !pcm) return 0;
  while (at < n && have + 5760 <= room) {
    int size = d[at++], r;
    if (size >= 252 && at < n) size += 4 * d[at++];
    if (at + size > n) break;
    r = opus_decode_float(o, d + at, size, pcm + have * channels, 5760, 0);
    if (r > 0) have += r;
    at += size;
  }
  opus_decoder_destroy(o);
  have -= skip;
  *got = have < 0 ? 0 : have < frames ? have : frames;
  out = malloc(sizeof(float) * (*got ? *got : 1) * channels);
  for (at = 0; at < *got * channels; at++) out[at] = pcm[skip * channels + at];
  free(pcm);
  return out;
}

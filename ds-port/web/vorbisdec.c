// Vorbis decoder for browsers that cannot play Ogg Vorbis themselves (Safari before 18.4).
// stb_vorbis is public domain: Debian/Ubuntu package libstb-dev, or https://github.com/nothings/stb
#include "stb_vorbis.h"

int vorbis_decode(const unsigned char *data, int length, int *channels, int *rate, short **pcm) {
  return stb_vorbis_decode_memory(data, length, channels, rate, pcm);
}

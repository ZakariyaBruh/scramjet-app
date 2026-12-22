// The map screen: what has been explored, seen from above, turned to match the camera.
'use strict';
const MapView = (() => {
  let gl, tex = null, w = 0, h = 0, white = null, list = [], v = { x: 0, z: 0, heading: 45, zoom: 1, ox: 0, oy: 0 };
  const COLOURS = { 2: [150, 124, 92], 3: [128, 122, 110], 4: [146, 116, 78], 5: [176, 150, 72], 6: [96, 118, 64], 7: [66, 92, 62], 8: [96, 88, 100], 9: [190, 188, 180],
    10: [134, 100, 66], 11: [122, 70, 70], 12: [150, 150, 140] };
  function texture(width, height, px) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
    return t;
  }
  return {
    init(context) { gl = context; },
    fog(width, height, tiles) {
      w = width; h = height;
      const px = new Uint8Array(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        const t = tiles[i];
        if (!t) continue;
        const c = t === 1 ? [30, 32, 36] : COLOURS[t] || [100, 100, 90];
        px.set([c[0], c[1], c[2], 255], i * 4);
      }
      if (tex) gl.deleteTexture(tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      tex = texture(w, h, px);
    },
    icons(s) {
      list = s.split(';').filter(Boolean).map(i => { const [x, z, name, pri] = i.split(','); return { x: +x, z: +z, name, pri: +pri }; }).sort((a, b) => a.pri - b.pri);
    },
    view(s) { const [x, z, heading, zoom, ox, oy] = s.split(' ').map(Number); v = { x, z, heading, zoom, ox, oy }; },
    draw([cx, cy, W, H]) {
      if (!tex) return;
      if (!white) white = texture(1, 1, new Uint8Array([255, 255, 255, 255]));
      const full = [0, 0, 1, 0, 1, 1, 0, 1];
      Renderer.quad(white, [0, 0, W, 0, W, H, 0, H], full, 0xf0141210, 0);
      // same turn as the camera: screen right and screen up in world terms
      const a = v.heading * Math.PI / 180;
      let rx = -Math.sin(a), rz = Math.cos(a);
      const fx = -Math.cos(a), fz = -Math.sin(a);
      const scale = H / 720 * 2.4 * v.zoom;   // pixels per world unit
      const at = (x, z) => {
        const dx = x - v.x, dz = z - v.z;
        return [W / 2 + (dx * rx + dz * rz) * scale + v.ox, H / 2 + (dx * fx + dz * fz) * scale + v.oy];
      };
      const x0 = -w * 2 - 2, z0 = -h * 2 - 2, x1 = x0 + w * 4, z1 = z0 + h * 4;
      Renderer.quad(tex, [...at(x0, z0), ...at(x1, z0), ...at(x1, z1), ...at(x0, z1)], full, 0xffffffff, 0);
      const atlas = Assets.atlas('minimap/minimap_data.xml');
      const itex = atlas && Assets.texture(atlas.url);
      if (!itex) return;
      const size = 34 * H / 720;
      for (const i of list) {
        const el = atlas.elements.get(i.name);
        if (!el) continue;
        const [u1, u2, v1, v2] = el[0].uv;
        const [x, y] = at(i.x, i.z);
        if (x < -size || x > W + size || y < -size || y > H + size) continue;
        Renderer.quad(itex.tex, [x - size / 2, y - size / 2, x + size / 2, y - size / 2, x + size / 2, y + size / 2, x - size / 2, y + size / 2], [u1, v1, u2, v1, u2, v2, u1, v2], 0xffffffff, 0);
      }
    },
  };
})();

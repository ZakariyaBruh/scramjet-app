// The map screen: what has been explored, seen from above, turned to match the camera.
'use strict';
const MapView = (() => {
  let gl, tex = null, w = 0, h = 0, white = null, rooms = null, noise = new Map(), kinds = [], list = [], v = { x: 0, z: 0, heading: 45, zoom: 1, ox: 0, oy: 0 };
  function texture(width, height, px) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
    return t;
  }
  return {
    init(context) { gl = context; },
    layers(s) { noise = new Map(s.split(';').filter(Boolean).map(l => { const [k, n] = l.split(','); return [+k, 'data/' + Assets.norm(n)]; })); },
    fog(width, height, tiles) {
      w = width; h = height;
      if (tex) gl.deleteTexture(tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, w, h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, tiles);
      for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
      const there = new Set(tiles);
      kinds = [...noise].filter(([k]) => there.has(k));
    },
    icons(s) {
      list = s.split(';').filter(Boolean).map(i => { const [x, z, name, pri] = i.split(','); return { x: +x, z: +z, name, pri: +pri }; }).sort((a, b) => a.pri - b.pri);
    },
    view(s) { const [x, z, heading, zoom, ox, oy] = s.split(' ').map(Number); v = { x, z, heading, zoom, ox, oy }; },
    // Hamlet indoors: the rooms of this building or dungeon, laid out by their doors
    plan(s) {
      rooms = null;
      if (!s) return;
      rooms = { scale: 2.5, list: [], links: [], icons: [] };
      for (const line of s.split('\n')) {
        const f = line.split(' '), n = f.map(Number);
        if (f[0] === 'S') rooms.scale = n[1];
        else if (f[0] === 'R') rooms.list.push({ x: n[1], y: n[2], w: n[3], d: n[4], fw: n[5], fd: n[6], here: n[7] === 1, tex: f.slice(8).join(' ') });
        else if (f[0] === 'L') rooms.links.push({ x: n[1], y: n[2], dx: n[3], dy: n[4], look: n[5], w: n[6], d: n[7] });
        else if (f[0] === 'I') rooms.icons.push({ x: n[1], y: n[2], u: n[3], v: n[4], pri: n[5], name: f.slice(6).join(' ') });
      }
      rooms.icons.sort((a, b) => a.pri - b.pri);
    },
    drawPlan(W, H) {
      const full = [0, 0, 1, 0, 1, 1, 0, 1], k = H / 720 * rooms.scale * 3 * v.zoom;
      const gap = 9;   // between the walls of neighbouring rooms, in world units
      const big = rooms.list.reduce((m, r) => [Math.max(m[0], r.w), Math.max(m[1], r.d)], [1, 1]);
      const at = (x, y) => [W / 2 + x * (big[0] + gap) * k + v.ox, H / 2 + y * (big[1] + gap) * k + v.oy];
      const rect = (t, x, y, w, h, uv, col) => Renderer.quad(t, [x - w / 2, y - h / 2, x + w / 2, y - h / 2, x + w / 2, y + h / 2, x - w / 2, y + h / 2], uv || full, col === undefined ? 0xffffffff : col, 0);
      const dir = 'data/levels/textures/map_interior/';
      const frame = Assets.texture(dir + 'frame.tex');
      for (const r of rooms.list) {
        const t = Assets.texture('data/' + Assets.norm(r.tex), { repeat: true }), [x, y] = at(r.x, r.y);
        if (t) rect(t.tex, x, y, r.w * k, r.d * k, null, r.here ? 0xffffffff : 0xff909090);
        if (frame) rect(frame.tex, x, y, r.w * k * r.fw * 0.88, r.d * k * r.fd * 0.88);
      }
      for (const l of rooms.links) {
        const t = Assets.texture(dir + (l.look === 1 ? 'passage_blocked.tex' : l.look === 2 ? 'passage_unknown.tex' : 'passage.tex'));
        if (!t) continue;
        const [x, y] = at(l.x + l.dx / 2, l.y + l.dy / 2), len = 8 * k, wide = l.look === 2 ? len * 0.6 : len / 2;
        if (l.dx || l.look === 2) rect(t.tex, x, y, l.look === 2 ? wide : len, wide);
        else rect(t.tex, x, y, wide, len, [0, 1, 0, 0, 1, 0, 1, 1]);
      }
      const atlas = Assets.atlas('minimap/minimap_data.xml'), itex = atlas && Assets.texture(atlas.url);
      if (!itex) return;
      const size = 34 * H / 720;
      for (const i of rooms.icons) {
        const el = atlas.elements.get(i.name), r = rooms.list.find(q => q.x === i.x && q.y === i.y);
        if (!el || !r) continue;
        const [u1, u2, v1, v2] = el[0].uv, [x, y] = at(i.x, i.y);
        const c = t => Math.max(-0.5, Math.min(0.5, t));
        rect(itex.tex, x + c(i.u) * r.w * k, y + c(i.v) * r.d * k, size, size, [u1, v1, u2, v1, u2, v2, u1, v2]);
      }
    },
    draw([cx, cy, W, H]) {
      if (rooms) {
        if (!white) white = texture(1, 1, new Uint8Array([255, 255, 255, 255]));
        Renderer.quad(white, [0, 0, W, 0, W, H, 0, H], [0, 0, 1, 0, 1, 1, 0, 1], 0xf0141210, 0);
        MapView.drawPlan(W, H);
        return;
      }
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
      Renderer.mapTerrain(tex, w, h, [...at(x0, z0), ...at(x1, z0), ...at(x1, z1), ...at(x0, z1)], kinds);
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

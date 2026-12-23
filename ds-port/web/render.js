// WebGL painter for the draw list produced by engine/render.lua.
'use strict';

const Renderer = (() => {
  let gl, canvas, W = 1, H = 1;
  let spriteProg, groundProg, cubeProg, roomProg, mapProg;
  const strings = [null];
  let texts = [];

  function compile(vs, fs, attribs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    attribs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i).name.replace('[0]', '');
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u, n: attribs.length };
  }
  function use(prog) {
    gl.useProgram(prog.p);
    for (let i = 0; i < 4; i++) i < prog.n ? gl.enableVertexAttribArray(i) : gl.disableVertexAttribArray(i);
  }

  // ---------------------------------------------------------------- sprite batch
  const MAXV = 6 * 4096;
  const vbuf = new ArrayBuffer(MAXV * 24), vf = new Float32Array(vbuf), vu = new Uint32Array(vbuf);
  let nv = 0, curTex = null, spriteVbo;
  function flush() {
    if (!nv) return;
    gl.bindTexture(gl.TEXTURE_2D, curTex);
    gl.bindBuffer(gl.ARRAY_BUFFER, spriteVbo);
    gl.bufferData(gl.ARRAY_BUFFER, vu.subarray(0, nv * 6), gl.STREAM_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 8);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 24, 16);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 24, 20);
    gl.drawArrays(gl.TRIANGLES, 0, nv);
    nv = 0;
  }
  function setTex(t) { if (t !== curTex || nv + 6 > MAXV) { flush(); curTex = t; } }
  const c255 = v => v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0;
  const pack = (r, g, b, a) => (c255(r) | (c255(g) << 8) | (c255(b) << 16) | (c255(a) << 24)) >>> 0;
  function vert(x, y, u, v, mult, add) {
    const o = nv * 6;
    vf[o] = x; vf[o + 1] = y; vf[o + 2] = u; vf[o + 3] = v; vu[o + 4] = mult; vu[o + 5] = add;
    nv++;
  }
  // corners: bottom-left, bottom-right, top-right, top-left
  function quad(tex, p, uv, mult, add) {
    setTex(tex);
    for (const i of [0, 1, 2, 0, 2, 3]) vert(p[i * 2], p[i * 2 + 1], uv[i * 2], uv[i * 2 + 1], mult, add);
  }

  // ---------------------------------------------------------------- camera
  const cam = { eye: [0, 30, -30], f: [0, -.7, .7], r: [1, 0, 0], u: [0, 1, 0], fov: 35, amb: [1, 1, 1], tan: .3 };
  const pt = [0, 0, 0];
  function project(x, y, z) {
    const vx = x - cam.eye[0], vy = y - cam.eye[1], vz = z - cam.eye[2];
    const d = vx * cam.f[0] + vy * cam.f[1] + vz * cam.f[2];
    const k = (H / 2) / cam.tan / Math.max(d, 0.1);
    pt[0] = W / 2 + (vx * cam.r[0] + vy * cam.r[1] + vz * cam.r[2]) * k;
    pt[1] = H / 2 + (vx * cam.u[0] + vy * cam.u[1] + vz * cam.u[2]) * k;
    pt[2] = d;
    return pt;
  }
  function groundHit(sx, sy) {
    const k = cam.tan / (H / 2), a = (sx - W / 2) * k, b = (sy - H / 2) * k;
    const dx = cam.f[0] + cam.r[0] * a + cam.u[0] * b, dy = cam.f[1] + cam.r[1] * a + cam.u[1] * b, dz = cam.f[2] + cam.r[2] * a + cam.u[2] * b;
    const t = dy < -0.02 ? Math.min(-cam.eye[1] / dy, 140) : 140;
    return [cam.eye[0] + dx * t, cam.eye[2] + dz * t];
  }

  let lights = [], snow = 0, snowTex = 0;
  const tints = new Float32Array(12);
  function lightAt(x, z) {
    let r = cam.amb[0], g = cam.amb[1], b = cam.amb[2];
    if (shade) { const k = daylightAt(x, z); r *= k; g *= k; b *= k; }
    for (const l of lights) {
      const dx = x - l[0], dz = z - l[1], d2 = dx * dx + dz * dz, rr = l[2] * l[2];
      if (d2 < rr) {
        const k = Math.max(0, Math.pow(l[3], Math.pow(Math.sqrt(d2) / l[7], l[8])) - 0.05) / 0.95;
        r += l[4] * k; g += l[5] * k; b += l[6] * k;
      }
    }
    return [Math.min(r, 1), Math.min(g, 1), Math.min(b, 1)];
  }

  // ---------------------------------------------------------------- ground
  // which of the 48 transition pieces to use for a set of same-type neighbours (N,NE,E,SE,S,SW,W,NW)
  const PIECE = new Map();
  ('05:01110000 02:00000111 03:11000001 04:11000111 06:01110111 07:11110001 08:11110111 09:00011100 10:00011111 ' +
   '11:11011101 12:11011111 13:01111100 14:01111111 15:11111101 16:11111111 18:00000001 19:01000000 20:01000001 ' +
   '21:00010000 22:00010001 23:01010000 24:01010001 25:00000100 26:00000101 27:01000100 28:01000101 29:00010100 ' +
   '30:00010101 31:01010100 32:01010101 33:11010001 34:01110100 35:00011101 36:01000111 37:11010101 38:01110101 ' +
   '39:01011101 40:01010111 41:11000101 42:01010001 43:01011100 44:00010111 45:11010111 46:11110101 47:01011111 48:01111101')
    .split(' ').forEach(s => {
      const [name, bits] = s.split(':');
      const m = parseInt([...bits].reverse().join(''), 2);
      if (!PIECE.has(m)) PIECE.set(m, name);
    });

  const CH = 16, NOISE_REPEAT = 24;
  let map = null;
  function setMap(header, tiles) {
    const [size, layerLine, roadLine] = header.split('\n');
    const [w, h] = size.split(' ').map(Number);
    if (map) for (const c of map.chunks.values()) for (const l of c.layers) if (l) gl.deleteBuffer(l.buf);
    const layers = (layerLine || '').split(';').filter(Boolean).map(s => {
      const [tile, atlas, noise] = s.split(',');
      return { tile: +tile, atlas, noise: 'data/' + Assets.norm(noise) };
    });
    const order = new Int16Array(256).fill(-1);
    layers.forEach((l, i) => order[l.tile] = i);
    const roads = (roadLine || '').split(';').filter(Boolean).map(r => {
      const [noise, pts] = r.split(':');
      return { noise, pts: (pts || '').split(',').filter(Boolean).map(p => p.split(' ').map(Number)) };
    });
    map = { w, h, tiles: tiles.slice(), layers, order, roads, chunks: new Map(), roadBuf: null };
  }

  function buildChunk(cx, cy) {
    const atl = map.layers.map(l => Assets.atlas(l.atlas));
    if (atl.some(a => !a)) return null;
    const { w, h, tiles, layers, order } = map;
    const tileAt = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 1 : tiles[y * w + x];
    const out = layers.map(() => []);
    const present = new Set();
    for (let y = cy * CH - 1; y <= cy * CH + CH; y++) for (let x = cx * CH - 1; x <= cx * CH + CH; x++) present.add(tileAt(x, y));
    layers.forEach((layer, li) => {
      const t = layer.tile;
      if (!present.has(t)) return;
      const a = atl[li], verts = out[li];
      for (let y = cy * CH; y < Math.min(h, (cy + 1) * CH); y++) {
        for (let x = cx * CH; x < Math.min(w, (cx + 1) * CH); x++) {
          const c = tileAt(x, y);
          let name = null;
          if (c === t) name = '01';
          else if (order[c] < li) {
            const n = tileAt(x, y + 1) === t, e = tileAt(x + 1, y) === t, s = tileAt(x, y - 1) === t, wl = tileAt(x - 1, y) === t;
            const ne = n || e || tileAt(x + 1, y + 1) === t, se = s || e || tileAt(x + 1, y - 1) === t;
            const sw = s || wl || tileAt(x - 1, y - 1) === t, nw = n || wl || tileAt(x - 1, y + 1) === t;
            const m = n | (ne << 1) | (e << 2) | (se << 3) | (s << 4) | (sw << 5) | (wl << 6) | (nw << 7);
            if (m) name = PIECE.get(m);
          }
          if (!name) continue;
          const vars = a.elements.get(name);
          if (!vars) continue;
          const [u1, u2, v1, v2] = vars[((x * 7 + y * 13) >>> 0) % vars.length].uv;
          const x0 = (x - w / 2) * 4 - 2, z0 = (y - h / 2) * 4 - 2, x1 = x0 + 4, z1 = z0 + 4;
          verts.push(x0, z0, u1, v1, x1, z0, u2, v1, x1, z1, u2, v2, x0, z0, u1, v1, x1, z1, u2, v2, x0, z1, u1, v2);
        }
      }
    });
    return {
      layers: out.map(v => {
        if (!v.length) return null;
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
        return { buf, n: v.length / 4 };
      }),
    };
  }

  // camera and lights, for a program that lights the world itself
  function lit(prog) {
    use(prog);
    const u = prog.u;
    gl.uniform3fv(u.eye, cam.eye);
    gl.uniform3fv(u.fwd, cam.f);
    gl.uniform3fv(u.rgt, cam.r);
    gl.uniform3fv(u.upv, cam.u);
    gl.uniform2f(u.scale, 1 / (cam.tan * W / H), 1 / cam.tan);
    gl.uniform3fv(u.ambient, cam.amb);
    const L = new Float32Array(64), C = new Float32Array(64);
    // the sixteen lights that matter most to what is on screen
    const near = lights.slice().sort((a, b) => (Math.hypot(a[0] - cam.eye[0], a[1] - cam.eye[2]) - a[2]) - (Math.hypot(b[0] - cam.eye[0], b[1] - cam.eye[2]) - b[2])).slice(0, 16);
    near.forEach((l, i) => { L.set([l[0], l[1], l[7], l[3]], i * 4); C.set([l[4], l[5], l[6], l[8]], i * 4); });
    gl.uniform4fv(u.lpos, L);
    gl.uniform4fv(u.lcol, C);
    if (u.shade) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, shade ? shadeTex : null);
      gl.uniform1i(u.shade, 3);
      gl.uniform4f(u.under, shade ? shade.cx : 0, shade ? shade.cz : 0, 1 / SHADE_SPAN, shade ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
    }
  }
  function groundUniforms() {
    lit(groundProg);
    const u = groundProg.u;
    gl.uniform1i(u.atlas, 0);
    gl.uniform1i(u.noise, 1);
    const over = snow > 0 && snowTex && Assets.texture('data/' + Assets.norm(strings[snowTex]), { repeat: true, mipmap: true });
    if (over) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, over.tex);
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.uniform1f(u.cover, 1);
    gl.uniform1i(u.over, 2);
    gl.uniform1f(u.snow, over ? snow : 0);
    gl.uniform4fv(u.tint, tints);
  }

  function drawGround(band, time) {
    if (!map) return;
    const pts = [groundHit(0, 0), groundHit(W, 0), groundHit(W, H), groundHit(0, H)];
    const tx = v => (v / 4 + map.w / 2), ty = v => (v / 4 + map.h / 2);
    const x0 = Math.max(0, Math.floor((tx(Math.min(...pts.map(p => p[0]))) - 1) / CH));
    const x1 = Math.min(Math.ceil(map.w / CH) - 1, Math.floor((tx(Math.max(...pts.map(p => p[0]))) + 1) / CH));
    const y0 = Math.max(0, Math.floor((ty(Math.min(...pts.map(p => p[1]))) - 1) / CH));
    const y1 = Math.min(Math.ceil(map.h / CH) - 1, Math.floor((ty(Math.max(...pts.map(p => p[1]))) + 1) / CH));
    const visible = [], keys = [];
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const key = cy * 1000 + cx;
      let c = map.chunks.get(key);
      if (!c) { c = buildChunk(cx, cy); if (c) map.chunks.set(key, c); }
      if (c) { visible.push(c); keys.push([key, c]); }
    }
    drawBelow(keys, band, time);
    groundUniforms();
    map.layers.forEach((layer, li) => {
      if (!visible.some(c => c.layers[li])) return;
      const a = Assets.atlas(layer.atlas);
      const tex = a && Assets.texture(a.url);
      const noise = Assets.texture(layer.noise, { repeat: true, mipmap: true });
      if (!tex || !noise) return;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, noise.tex);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex.tex);
      gl.uniform1f(groundProg.u.repeat, layer.noise.includes('square') ? 4 : NOISE_REPEAT);
      for (const c of visible) {
        const l = c.layers[li];
        if (!l) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, l.buf);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
        gl.drawArrays(gl.TRIANGLES, 0, l.n);
      }
    });
    drawRoads();
    drawFlood();
  }

  // Standing water: the same piece-by-neighbour scheme as the ground, on cells half as wide.
  let water = null;
  function setFlood(header, cells) {
    if (water && water.buf) gl.deleteBuffer(water.buf);
    water = null;
    if (!cells.length) return;
    const [place, atlas, noise] = header.split('\n');
    const [x0, y0, n] = place.split(' ').map(Number);
    water = { x0, y0, n, atlas, noise: 'data/' + Assets.norm(noise), cells, buf: null, count: 0 };
  }
  function drawFlood() {
    if (!water || !map) return;
    const a = Assets.atlas(water.atlas), tex = a && Assets.texture(a.url), noise = Assets.texture(water.noise, { repeat: true, mipmap: true });
    if (!tex || !noise) return;
    if (!water.buf) {
      const { x0, y0, n, cells } = water, v = [];
      const wet = (x, y) => x >= 0 && y >= 0 && x < n && y < n && cells[y * n + x] === 1;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        let name = '01';
        if (!wet(x, y)) {
          const N = wet(x, y + 1), E = wet(x + 1, y), S = wet(x, y - 1), W_ = wet(x - 1, y);
          const m = N | ((N || E || wet(x + 1, y + 1)) << 1) | (E << 2) | ((S || E || wet(x + 1, y - 1)) << 3) |
            (S << 4) | ((S || W_ || wet(x - 1, y - 1)) << 5) | (W_ << 6) | ((N || W_ || wet(x - 1, y + 1)) << 7);
          name = m && PIECE.get(m);
        }
        const vars = name && a.elements.get(name);
        if (!vars) continue;
        const cx = x + x0, cy = y + y0, [u1, u2, v1, v2] = vars[((cx * 7 + cy * 13) >>> 0) % vars.length].uv;
        const l = (cx - map.w) * 2 - 2, t = (cy - map.h) * 2 - 2, r = l + 2, b = t + 2;
        v.push(l, t, u1, v1, r, t, u2, v1, r, b, u2, v2, l, t, u1, v1, r, b, u2, v2, l, b, u1, v2);
      }
      water.buf = gl.createBuffer();
      water.count = v.length / 4;
      gl.bindBuffer(gl.ARRAY_BUFFER, water.buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, noise.tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex.tex);
    gl.uniform1f(groundProg.u.repeat, NOISE_REPEAT);
    gl.uniform1f(groundProg.u.snow, 0);
    gl.uniform1f(groundProg.u.cover, 0.9);
    gl.bindBuffer(gl.ARRAY_BUFFER, water.buf);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
    gl.drawArrays(gl.TRIANGLES, 0, water.count);
    gl.uniform1f(groundProg.u.cover, 1);
  }

  // A road is a solid middle with a ragged strip down each side; the edge texture is
  // clear on its left and solid white on its right, the cobbles come from the noise.
  function buildRoads() {
    const groups = new Map();
    for (const { noise, pts: road } of map.roads) {
      if (!groups.has(noise)) groups.set(noise, []);
      const v = groups.get(noise), P = i => road[Math.max(0, Math.min(road.length - 1, i))];
      const line = [];
      for (let i = 0; i < road.length - 1; i++) {
        for (let s = i ? 1 : 0; s <= 8; s++) {
          const t = s / 8, t2 = t * t, t3 = t2 * t, p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
          line.push([0, 1].map(k => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3)));
        }
      }
      let last = null, dist = 0;
      for (let i = 0; i < line.length; i++) {
        const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], q = line[i];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
        if (i) dist += Math.hypot(q[0] - line[i - 1][0], q[1] - line[i - 1][1]);
        const half = 1.2 + 0.2 * Math.sin(dist * 0.37), edge = 0.75 + 0.2 * Math.sin(dist * 0.91);
        const at = d => [q[0] + nx * d, q[1] + nz * d];
        const cross = [at(-half - edge), at(-half), at(half), at(half + edge)], tv = dist / 3;
        if (last) {
          [[0, 1, 0, 0.99], [1, 2, 0.99, 0.99], [2, 3, 0.99, 0]].forEach(([l, r, ul, ur]) => {
            v.push(...last.cross[l], ul, last.tv, ...last.cross[r], ur, last.tv, ...cross[r], ur, tv,
              ...last.cross[l], ul, last.tv, ...cross[r], ur, tv, ...cross[l], ul, tv);
          });
        }
        last = { cross, tv };
      }
    }
    return [...groups].map(([noise, v]) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      return { noise, buf, n: v.length / 4 };
    });
  }

  function drawRoads() {
    const edge = Assets.texture('data/images/roadedge.tex', { repeat: true, mipmap: true });
    if (!edge) return;
    if (!map.roadBuf) map.roadBuf = buildRoads();
    for (const { noise, buf, n } of map.roadBuf) {
      const tex = Assets.texture(`data/images/${noise}.tex`, { repeat: true, mipmap: true });
      if (!tex) continue;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, tex.tex);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, edge.tex);
      gl.uniform1f(groundProg.u.repeat, 8);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
      gl.drawArrays(gl.TRIANGLES, 0, n);
    }
  }

  // ---------------------------------------------------------------- below and around the ground
  // Rows of waves (clouds, round Hamlet's islands) stand below the land on a grid that
  // stays put in the world; cliffs hang from the land's edge between them.
  const SEA = -4, ROWS = 20;
  const phase = Array.from({ length: ROWS }, () => Math.random() * 6.283);
  const drift = { x: null, z: 0, across: 0, ahead: 0 };
  const isWater = t => t === 48 || t === 52 || (t >= 55 && t <= 64);
  function edges(c, cx, cy) {
    if (c.edges) return c.edges;
    const { w, h, tiles } = map, out = c.edges = [];
    const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 1 : tiles[y * w + x];
    for (let y = cy * CH; y < Math.min(h, (cy + 1) * CH); y++) for (let x = cx * CH; x < Math.min(w, (cx + 1) * CH); x++) {
      const t = at(x, y);
      if (t <= 1 || t >= 128 || (isWater(t) && t !== 64)) continue;
      const X = (x - w / 2) * 4, Z = (y - h / 2) * 4;
      if (at(x + 1, y) === 1) out.push([X + 2, Z - 2, X + 2, Z + 2, 1, 0, t === 64]);
      if (at(x - 1, y) === 1) out.push([X - 2, Z + 2, X - 2, Z - 2, -1, 0, t === 64]);
      if (at(x, y + 1) === 1) out.push([X + 2, Z + 2, X - 2, Z + 2, 0, 1, t === 64]);
      if (at(x, y - 1) === 1) out.push([X - 2, Z - 2, X + 2, Z - 2, 0, -1, t === 64]);
    }
    return out;
  }
  function drawBelow(visible, band, time) {
    const fl = Math.hypot(cam.f[0], cam.f[2]) || 1, fx = cam.f[0] / fl, fz = cam.f[2] / fl;
    const rl = Math.hypot(cam.r[0], cam.r[2]) || 1, rx = cam.r[0] / rl, rz = cam.r[2] / rl;
    const items = [];
    const cliff = Assets.atlas('levels/tiles/falloff.xml'), face = cliff && Assets.texture(cliff.url);
    const fall = visible.some(([, c]) => c.edges && c.edges.some(e => e[6])) && Assets.texture('data/levels/textures/water_fall_mangrove_opaque.tex', { repeat: true, mipmap: true });
    if (face) for (const [key, c] of visible) {
      for (const e of edges(c, key % 1000, Math.floor(key / 1000))) {
        if (e[4] * fx + e[5] * fz > -0.05) continue;   // turned away from us
        items.push({ d: ((e[0] + e[2]) / 2 - cam.eye[0]) * fx + ((e[1] + e[3]) / 2 - cam.eye[2]) * fz, e });
      }
    }
    let row = null;
    if (band) {
      if (drift.x === null || Math.hypot(cam.eye[0] - drift.x, cam.eye[2] - drift.z) > 200) { drift.x = cam.eye[0]; drift.z = cam.eye[2]; }
      const dx = cam.eye[0] - drift.x, dz = cam.eye[2] - drift.z;
      drift.x = cam.eye[0]; drift.z = cam.eye[2];
      drift.across += dx * rx + dz * rz;
      drift.ahead += dx * fx + dz * fz;
      const tex = Assets.texture('data/' + Assets.norm(strings[band.tex]), { repeat: true });
      if (tex) {
        const n = Math.floor(drift.ahead / band.step), part = drift.ahead - n * band.step;
        for (let k = 0; k < ROWS + 1; k++) items.push({ d: 5.7 + k * band.step - part, row: (((k + n) % ROWS) + ROWS) % ROWS });
        row = { tex, col: pack(cam.amb[0], cam.amb[1], cam.amb[2], 1) };
      }
    }
    if (!items.length) return;
    items.sort((a, b) => b.d - a.d);
    spriteState();
    const q = [], uv = [];
    const put = (i, x, y, z) => { const p = project(x, y, z); q[i * 2] = p[0]; q[i * 2 + 1] = p[1]; };
    for (const it of items) {
      if (it.e) {
        const [x0, z0, x1, z1, , , wet] = it.e, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, l = lightAt(mx, mz);
        if (it.d < 1) continue;
        if (wet) {
          if (!fall) continue;
          put(0, x0, -2, z0); put(1, x1, -2, z1); put(2, x1, 0, z1); put(3, x0, 0, z0);
          const u = (x0 + z0) / 4;
          setTex(fall.tex);
          for (const [speed, a] of [[0.8, 1], [1.2, 0.5]]) {
            const v = time * speed % 1, top = pack(l[0] * a, l[1] * a, l[2] * a, a), low = pack(0, 0, 0, 0);
            const p = [[0, u, v, low], [1, u + 1, v, low], [2, u + 1, v + 0.5, top], [3, u, v + 0.5, top]];
            for (const i of [0, 1, 2, 0, 2, 3]) vert(q[p[i][0] * 2], q[p[i][0] * 2 + 1], p[i][1], p[i][2], p[i][3], 0);
          }
        } else {
          put(0, x0, -4, z0); put(1, x1, -4, z1); put(2, x1, 0, z1); put(3, x0, 0, z0);
          const name = '0' + (1 + (Math.abs(Math.round(mx * 7 + mz * 13)) % 6));
          const [u1, u2, v1, v2] = cliff.elements.get(name)[0].uv;
          quad(face.tex, q, [u1, v1, u2, v1, u2, v2, u1, v2], pack(l[0], l[1], l[2], 1), 0);
        }
      } else {
        const p = phase[it.row] + time * 3, ox = Math.sin(p + 0.23) * -0.5, oy = Math.sin(p) * 0.25;
        const cx = cam.eye[0] + fx * it.d, cz = cam.eye[2] + fz * it.d, hw = band.w / 2;
        const corner = (i, side, up) => put(i, cx + rx * (side * hw + ox) + cam.u[0] * up, SEA + cam.u[1] * up, cz + rz * (side * hw + ox) + cam.u[2] * up);
        corner(0, -1, oy - 1); corner(1, 1, oy - 1); corner(2, 1, oy + band.h - 1); corner(3, -1, oy + band.h - 1);
        const u = drift.across / band.u, u1 = u - hw / band.u, u2 = u + hw / band.u;
        quad(row.tex.tex, q, [u1, 0.02, u2, 0.02, u2, 0.98, u1, 0.98], row.col, 0);
      }
    }
    flush();
  }

  // Leaf shade in the jungle: the leaves are drawn, seen from above, into a small map that
  // says how much daylight is left; the ground and everything standing on it reads it.
  const SHADE = 512, SHADE_SPAN = 128;
  let shade = null, shadeFbo = null, shadeTex = null, leafMask = null;
  function textureTarget(size) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return [t, f];
  }
  function flat(size, draw) {   // draw() in a square of its own, corners -1..1
    use(spriteProg);
    gl.uniform2f(spriteProg.u.size, 2, 2);
    gl.uniform1i(spriteProg.u.tex, 0);
    curTex = null;
    gl.viewport(0, 0, size, size);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    draw();
    flush();
  }
  function castShade(tex, leaves) {
    shade = null;
    const t = leaves.length && Assets.texture('data/' + Assets.norm(strings[tex]), { mipmap: true });
    if (!t) return;
    if (!shadeFbo) {
      const [mt, mf] = textureTarget(64), px = new Uint8Array(64 * 64 * 4);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      flat(64, () => quad(t.tex, [0, 2, 2, 2, 2, 0, 0, 0], full, 0xffffffff, 0));
      gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px);
      leafMask = new Float32Array(64 * 64);
      for (let i = 0; i < leafMask.length; i++) leafMask[i] = px[i * 4 + 3] / 255;
      gl.deleteFramebuffer(mf); gl.deleteTexture(mt);
      [shadeTex, shadeFbo] = textureTarget(SHADE);
    }
    const k = -cam.eye[1] / Math.min(cam.f[1], -0.1), cx = cam.eye[0] + cam.f[0] * k, cz = cam.eye[2] + cam.f[2] * k;
    const left = 1 - leaves[0][4];
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadeFbo);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const at = [];
    flat(SHADE, () => {
      const q = [], col = pack(left, left, left, 1);
      for (const [x, z, turn, size] of leaves) {
        const r = turn * Math.PI / 180, c = Math.cos(r) * size, n = Math.sin(r) * size;
        at.push([x, z, Math.cos(r) / size, Math.sin(r) / size, size * 1.42]);
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([i, j], m) => {
          q[m * 2] = 1 + (x + i * c - j * n - cx) * 2 / SHADE_SPAN;
          q[m * 2 + 1] = 1 - (z + i * n + j * c - cz) * 2 / SHADE_SPAN;
        });
        quad(t.tex, q, full, col, 0);
      }
    });
    shade = { cx, cz, left, leaves: at };
  }
  function daylightAt(x, z) {
    let open = 1;
    for (const [lx, lz, c, s, r] of shade.leaves) {
      const dx = x - lx, dz = z - lz;
      if (dx > r || dx < -r || dz > r || dz < -r) continue;
      const u = (dx * c + dz * s + 1) * 32, v = (dz * c - dx * s + 1) * 32;
      if (u >= 0 && v >= 0 && u < 64 && v < 64) open *= 1 - leafMask[(v | 0) * 64 + (u | 0)];
    }
    return shade.left + (1 - shade.left) * open;
  }

  // The map screen's ground: each kind of turf with the pattern the game gives it there.
  let mapBuf = null;
  function mapTerrain(tiles, w, h, p, kinds) {
    flush();
    use(mapProg);
    const u = mapProg.u;
    if (!mapBuf) mapBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, mapBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([p[0], p[1], 0, 0, p[2], p[3], 1, 0, p[4], p[5], 1, 1, p[0], p[1], 0, 0, p[4], p[5], 1, 1, p[6], p[7], 0, 1]), gl.STREAM_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
    gl.uniform2f(u.screen, W, H);
    gl.uniform2f(u.size, w, h);
    gl.uniform1f(u.repeat, 64);
    gl.uniform1i(u.tiles, 0);
    gl.uniform1i(u.noise, 1);
    for (const [kind, name] of kinds) {
      const t = Assets.texture(name, { repeat: true, mipmap: true });
      if (!t) continue;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tiles);
      gl.uniform1f(u.kind, kind);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    spriteState();
  }

  // A Hamlet room: a floor and three walls, which lean back like everything else that stands.
  let roomBuf = null;
  function drawRoom(r) {
    const { x, z, w, h, d } = r, top = h * 0.95, lean = top * 0.5;
    const xb = x - d / 2, xf = x + d / 2, zl = z - w / 2, zr = z + w / 2;
    const strip = (a, b, c, e, u, v) => [...a, 0, 0, ...b, u, 0, ...c, u, v, ...a, 0, 0, ...c, u, v, ...e, 0, v];
    const verts = [
      ...strip([xf, 0, zl], [xf, 0, zr], [xb, 0, zr], [xb, 0, zl], w / d, 1),
      ...strip([xb, 0, zl], [xb, 0, zr], [xb - lean, top, zr], [xb - lean, top, zl], w / h, 1),
      ...strip([xf, 0, zl], [xb, 0, zl], [xb - lean, top, zl], [xf - lean, top, zl], d / h, 1),
      ...strip([xb, 0, zr], [xf, 0, zr], [xf - lean, top, zr], [xb - lean, top, zr], d / h, 1),
    ];
    lit(roomProg);
    gl.activeTexture(gl.TEXTURE0);
    if (!roomBuf) roomBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, roomBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STREAM_DRAW);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.uniform1i(roomProg.u.tex, 0);
    [[r.floor, 0, 6], [r.walls, 6, 18]].forEach(([name, first, n]) => {
      const t = Assets.texture('data/' + Assets.norm(strings[name]), { repeat: true, mipmap: true });
      if (!t) return;
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.drawArrays(gl.TRIANGLES, first, n);
    });
  }

  // ---------------------------------------------------------------- animations
  const specs = new Map();
  function spec(id) {
    let s = specs.get(id);
    if (!s) {
      const [build, hidden, over, extra] = strings[id].split('|');
      s = {
        build,
        hidden: new Set(hidden ? hidden.split(',').map(Assets.hash) : []),
        over: new Map((over ? over.split(',') : []).map(o => {
          const [sym, rest] = o.split('=');
          const [b, src] = rest.split(':');
          if (b.endsWith('.xml')) return [Assets.hash(sym), { icon: src, atlas: b }];
          return [Assets.hash(sym), { build: b, sym: Assets.hash(src) }];
        })),
        extra: extra ? extra.split(',') : [],
      };
      specs.set(id, s);
    }
    return s;
  }
  const BITS8 = [1, 16, 2, 32, 4, 128, 8, 64];
  function pickVariant(variants, faces, rel) {
    const a = ((rel % 360) + 360) % 360;
    let bit;
    if (faces >= 6) bit = BITS8[Math.round(a / 45) % 8];
    else if (faces === 4) bit = [1, 2, 4, 8][Math.round(a / 90) % 4];
    else if (faces === 2) bit = (a > 90 && a < 270) ? 4 : 1;
    else bit = 8;
    let v = variants.find(x => x.facing & bit);
    if (!v && bit >= 16) { bit = a < 90 || a > 270 ? 1 : 4; v = variants.find(x => x.facing & bit); }
    if (!v) v = variants[0];
    // side art is drawn facing right and mirrored for the left
    const m = v.facing;
    const flip = m !== 255 && ((bit === 4 && (m & 1)) || (bit === 32 && (m & 16)) || (bit === 128 && (m & 64)));
    return { v, flip };
  }
  function lookup(r) {
    const variants = Assets.anim(strings[r.bank], strings[r.anim]);
    if (!variants) return null;
    const { v, flip } = r.ui ? { v: variants.find(x => x.facing & 8) || variants[0], flip: false } : pickVariant(variants, r.faces, r.rel);
    const n = v.frames.length;
    if (!n) return null;
    let f = Math.floor(Math.max(0, r.t) * v.fps + 1e-4);
    f = r.loop ? f % n : Math.min(n - 1, f);
    return { elements: v.frames[f], flip };
  }
  function symbolFrame(build, symHash, num) {
    const frames = build.symbols.get(symHash);
    if (!frames) return null;
    let best = null;
    for (const f of frames) if (f.num <= num) best = f; else break;
    return best && num < best.num + best.dur ? best : (best || frames[0]);
  }

  const corner = new Float32Array(2);
  const SHARP = 0.62;   // screen pixels per art pixel above which the half-size copy would look soft
  function drawAnim(r) {
    const frame = lookup(r);
    if (!frame) return;
    const s = spec(r.spec);
    const main = Assets.build(s.build);
    if (!main) return;
    const sxm = frame.flip ? -r.scalex : r.scalex;
    const ground = r.orient === 1 && !r.ui;
    let mr = r.m[0], mg = r.m[1], mb = r.m[2];
    const ma = r.m[3];
    if (!r.ui) {
      const l = lightAt(r.wx, r.wz), glow = Math.min(1, r.a[3]);
      mr *= l[0] + Math.max(0, 1 - l[0]) * glow; mg *= l[1] + Math.max(0, 1 - l[1]) * glow; mb *= l[2] + Math.max(0, 1 - l[2]) * glow;
    }
    const mult = pack(mr * ma, mg * ma, mb * ma, ma);
    const add = pack(r.a[0], r.a[1], r.a[2], 0);
    const unit = r.ui ? r.k / 150 : r.k / 150;
    const kx = unit * sxm, ky = unit * r.scaley;
    const cr = r.rot ? Math.cos(-r.rot * Math.PI / 180) : 1, sr = r.rot ? Math.sin(-r.rot * Math.PI / 180) : 0;
    // ground-hugging art lies on the floor plane
    let gx = 0, gz = 0, hx = 0, hz = 0;
    if (ground) {
      const rl = Math.hypot(cam.r[0], cam.r[2]) || 1, fl = Math.hypot(cam.f[0], cam.f[2]) || 1;
      gx = cam.r[0] / rl; gz = cam.r[2] / rl; hx = cam.f[0] / fl; hz = cam.f[2] / fl;
    }
    for (const el of frame.elements) {
      if (s.hidden.has(el.layer)) continue;
      let build = main, sym = el.sym;
      const o = s.over.get(sym);
      if (o && o.icon) {   // an inventory picture stands in for the symbol, 256 units square
        const at = Assets.atlas(o.atlas), pic = at && at.elements.get(o.icon), t = pic && Assets.texture(at.url);
        if (!t || ground) continue;
        const [u1, u2, v1, v2] = pic[0].uv;
        setTex(t.tex);
        if (nv + 6 > MAXV) flush();
        for (const [px, py, u, v] of [[-128, -128, u1, v2], [128, -128, u2, v2], [128, 128, u2, v1], [-128, -128, u1, v2], [128, 128, u2, v1], [-128, 128, u1, v1]]) {
          const lx = (el.a * px + el.c * py + el.tx) * kx, ly = -(el.b * px + el.d * py + el.ty) * ky;
          vert(r.sx + lx * cr - ly * sr, r.sy + lx * sr + ly * cr, u, v, mult, add);
        }
        continue;
      }
      if (o) { build = Assets.build(o.build); sym = o.sym; if (!build) continue; }
      else for (const x of s.extra) { const b = Assets.build(x); if (b && b.symbols.has(sym)) build = b; }
      const sf = symbolFrame(build, sym, el.frame);
      if (!sf || !sf.count) continue;
      const verts = build.verts;
      const atlasIndex = Math.round(verts[sf.start * 6 + 5]);
      const scale = Math.max(Math.abs(el.a), Math.abs(el.d)) * Math.abs(ky);
      const tex = Assets.texture(`data/anim/${build.folder}/atlas-${atlasIndex}.tex`, { half: true, sharp: !ground && scale > SHARP });
      if (!tex) continue;
      setTex(tex.tex);
      if (nv + sf.count > MAXV) flush();
      for (let i = sf.start; i < sf.start + sf.count; i++) {
        const vx = verts[i * 6], vy = verts[i * 6 + 1];
        const ax = el.a * vx + el.c * vy + el.tx, ay = el.b * vx + el.d * vy + el.ty;
        let X, Y;
        if (ground) {
          const lx = ax * sxm / 150, ly = -ay * r.scaley / 150;
          const p = project(r.wx + gx * lx + hx * ly, r.wy, r.wz + gz * lx + hz * ly);
          X = p[0]; Y = p[1];
        } else {
          const lx = ax * kx, ly = -ay * ky;
          X = r.sx + lx * cr - ly * sr; Y = r.sy + lx * sr + ly * cr;
        }
        vert(X, Y, verts[i * 6 + 3], verts[i * 6 + 4], mult, add);
      }
    }
  }
  // where a named symbol sits in an entity's current frame, in screen pixels from its origin
  function symbolOffset(r, symHash) {
    const frame = lookup(r);
    if (!frame) return null;
    const el = frame.elements.find(e => e.sym === symHash);
    if (!el) return null;
    const k = r.k / 150;
    return [el.tx * k * (frame.flip ? -r.scalex : r.scalex), -el.ty * k * r.scaley];
  }

  // ---------------------------------------------------------------- UI pieces
  const full = [0, 0, 1, 0, 1, 1, 0, 1];
  const boxPts = new Float32Array(8);
  function box(x0, y0, x1, y1) { boxPts.set([x0, y0, x1, y0, x1, y1, x0, y1]); return boxPts; }
  function drawImage(id, x, y, w, h, rot, r, g, b, a, ha, va, blend) {
    const s = strings[id].slice(4);
    const bar = s.indexOf('|');
    const atlas = Assets.atlas(s.slice(0, bar));
    if (!atlas) return;
    const els = atlas.elements.get(s.slice(bar + 1));
    if (!els) return;
    const tex = Assets.texture(atlas.url);
    if (!tex) return;
    const [u1, u2, v1, v2] = els[0].uv;
    const x0 = ha === 1 ? 0 : ha === 2 ? -w : -w / 2, y0 = va === 2 ? 0 : va === 1 ? -h : -h / 2;
    const p = box(x0, y0, x0 + w, y0 + h);
    const c = rot ? Math.cos(-rot * Math.PI / 180) : 1, sn = rot ? Math.sin(-rot * Math.PI / 180) : 0;
    for (let i = 0; i < 8; i += 2) {
      const px = p[i], py = p[i + 1];
      p[i] = x + px * c - py * sn; p[i + 1] = y + px * sn + py * c;
    }
    quad(tex.tex, p, [u1, v1, u2, v1, u2, v2, u1, v2], pack(r * a, g * a, b * a, a), blend === 2 ? 0xff000000 : 0);
  }
  function drawText(idx, fontId, x, y, size, squeeze, r, g, b, a) {
    const font = Assets.font(strings[fontId].slice(5).replace(/^.*\//, '').replace(/\.zip$/, ''));
    if (!font) return;
    const tex = Assets.texture(font.url);
    if (!tex) return;
    const str = texts[idx - 1];
    if (str === undefined) return;   // a frame cut short by a script error
    const k = size / font.size, kx = k * squeeze;
    let width = 0;
    const glyphs = [];
    for (const ch of str) {
      const gch = font.chars.get(ch.codePointAt(0)) || font.chars.get(63);
      if (gch) { glyphs.push(gch); width += gch.adv * kx; }
    }
    let cx = x - width / 2;
    const top = y + font.line * k / 2;
    const col = pack(r * a, g * a, b * a, a);
    for (const c of glyphs) {
      const x0 = cx + c.xo * kx, y1 = top - c.yo * k;
      const u0 = c.x / font.w, u1 = (c.x + c.w) / font.w, v1 = 1 - c.y / font.h, v0 = 1 - (c.y + c.h) / font.h;
      quad(tex.tex, box(x0, y1 - c.h * k, x0 + c.w * kx, y1), [u0, v0, u1, v0, u1, v1, u0, v1], col, 0);
      cx += c.adv * kx;
    }
  }

  // ---------------------------------------------------------------- colour grading
  let fbo = null, fboTex = null, fboW = 0, fboH = 0, quadBuf;
  function target() {
    if (fboW !== W || fboH !== H) {
      if (fbo) { gl.deleteFramebuffer(fbo); gl.deleteTexture(fboTex); }
      fboTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, fboTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
      fboW = W; fboH = H;
    }
    return fbo;
  }
  function grade(src, dst, t) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    use(cubeProg);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, src);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, dst);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.uniform1i(cubeProg.u.scene, 0);
    gl.uniform1i(cubeProg.u.cubeA, 1);
    gl.uniform1i(cubeProg.u.cubeB, 2);
    gl.uniform1f(cubeProg.u.t, t);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    curTex = null;
  }

  // ---------------------------------------------------------------- particles
  // Sizes in the game's envelopes are about a quarter of a world unit.
  const PARTICLE_UNIT = 0.25;
  const emitters = new Map();       // entity -> { def, owner, list }
  const fxDefs = new Map();
  let fxClock = 0;
  function fxDef(id) {
    let d = fxDefs.get(id);
    if (!d) {
      const [, tex, blend, uw, uh, drag, ax, ay, az, depth, bloom, max, rotates, colour, scale] = strings[id].split('|');
      const keys = s => s ? s.split(',').map(k => k.split(' ').map(Number)) : [];
      d = { tex: 'data/' + Assets.norm(tex), add: +blend === 2, uw: +uw, uh: +uh, drag: +drag, ax: +ax, ay: +ay, az: +az, depth: depth === '1',
        bloom: bloom === '1', max: +max, rotates: rotates === '1', colour: keys(colour), scale: keys(scale) };
      fxDefs.set(id, d);
    }
    return d;
  }
  // value of an envelope ([time, v1, v2, ...] keys) at t
  function at(keys, t, fallback) {
    if (!keys.length) return fallback;
    let a = keys[0];
    for (const b of keys) {
      if (b[0] >= t) {
        const k = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 1;
        return b.slice(1).map((v, i) => a[i + 1] + (v - a[i + 1]) * Math.max(0, k));
      }
      a = b;
    }
    return a.slice(1);
  }
  function spawnParticles(batches, byGuid, time) {
    for (const b of batches) {
      let [x, y, z] = b.at, owner = b.guid;
      const p = b.follow && byGuid.get(b.follow);
      if (b.follow) {
        const o = p && symbolOffset(p, Assets.hash(strings[b.sym]));
        if (!o) continue;                     // the thing carrying it is not on screen
        const right = o[0] / p.k + b.fx / 150, up = (o[1] / p.k - b.fy / 150) / (cam.u[1] || 1);
        x = p.wx + cam.r[0] * right; y = p.wy + up; z = p.wz + cam.r[2] * right;
        owner = b.follow;
      }
      let e = emitters.get(b.guid);
      if (!e) emitters.set(b.guid, e = { list: [] });
      e.def = fxDef(b.def);
      e.owner = byGuid.has(owner) && e.def.max <= 1000 ? owner : null;
      for (const n of b.born) {
        if (e.list.length >= e.def.max) e.list.shift();
        e.list.push({ born: time, life: n[0], x: x + n[1], y: y + n[2], z: z + n[3], vx: n[4], vy: n[5], vz: n[6], angle: n[7], spin: n[8], u: n[9], v: n[10] });
      }
    }
  }
  function stepParticles(time) {
    const dt = Math.max(0, Math.min(0.1, time - fxClock));
    const jumped = time < fxClock || time - fxClock > 5;
    fxClock = time;
    for (const [guid, e] of emitters) {
      const d = e.def, keep = jumped ? 0 : 1 - Math.min(1, d.drag * dt);
      e.list = e.list.filter(p => {
        if (jumped) return false;
        p.vx = (p.vx + d.ax * dt) * keep; p.vy = (p.vy + d.ay * dt) * keep; p.vz = (p.vz + d.az * dt) * keep;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.angle += p.spin * dt;
        return time - p.born < p.life && !(d.depth && p.y < 0);
      });
      if (!e.list.length) emitters.delete(guid);
    }
  }
  function drawParticles(owner) {
    for (const e of emitters.values()) {
      if (e.owner !== owner) continue;
      const d = e.def, tex = Assets.texture(d.tex);
      if (!tex) continue;
      const add = d.add ? pack(0, 0, 0, 1) : 0;
      for (const p of e.list) {
        const age = Math.max(0, Math.min(1, (fxClock - p.born) / p.life));
        const q = project(p.x, p.y, p.z);
        if (q[2] < 1 || q[0] < -60 || q[0] > W + 60 || q[1] < -60 || q[1] > H + 60) continue;
        const k = (H / 2) / cam.tan / q[2] * PARTICLE_UNIT / 2, cx = q[0], cy = q[1];
        const [sx, sy] = at(d.scale, age, [1, 1]);
        let [r, g, b, a] = at(d.colour, age, [1, 1, 1, 1]);
        if (!d.bloom) { const l = lightAt(p.x, p.z); r *= l[0]; g *= l[1]; b *= l[2]; }
        const rad = d.rotates ? -p.angle * Math.PI / 180 : 0, c = Math.cos(rad), s = Math.sin(rad);
        const w = sx * k, h = sy * k, quadAt = [];
        for (const [dx, dy] of [[-w, -h], [w, -h], [w, h], [-w, h]]) quadAt.push(cx + dx * c - dy * s, cy + dx * s + dy * c);
        quad(tex.tex, quadAt, [p.u, p.v, p.u + d.uw, p.v, p.u + d.uw, p.v + d.uh, p.u, p.v + d.uh], pack(r * a, g * a, b * a, a), add);
      }
    }
  }

  // ---------------------------------------------------------------- frame
  function spriteState() {
    use(spriteProg);
    gl.uniform2f(spriteProg.u.size, W, H);
    gl.uniform1i(spriteProg.u.tex, 0);
    gl.activeTexture(gl.TEXTURE0);
    curTex = null;
  }

  function readAnim(F, i) {
    return {
      ui: F[i] === 1, sx: F[i + 1], sy: F[i + 2], k: F[i + 3], depth: F[i + 4], bank: F[i + 5], anim: F[i + 6], t: F[i + 7], loop: F[i + 8] === 1,
      spec: F[i + 9], scalex: F[i + 10], scaley: F[i + 11], rel: F[i + 12], faces: F[i + 13], orient: F[i + 14], layer: F[i + 15], sort: F[i + 16], final: F[i + 17],
      m: [F[i + 18], F[i + 19], F[i + 20], F[i + 21]], a: [F[i + 22], F[i + 23], F[i + 24], F[i + 25]], wx: F[i + 26], wy: F[i + 27], wz: F[i + 28], rot: 0,
      worldRot: F[i + 29], guid: F[i + 30], follow: F[i + 31], followSym: F[i + 32], fx: F[i + 33], fy: F[i + 34],
    };
  }
  const LEN = { 9: 6, 10: 6, 11: 1 + 7, 12: 2, 0: 36, 1: 36, 2: 5, 3: 14, 4: 11, 5: 5, 6: 10, 7: 10, 8: 12 };

  function draw(F, n, mapView) {
    const head = F;
    const ingame = head[1] === 1;
    cam.eye = [head[2], head[3], head[4]];
    cam.f = [head[5], head[6], head[7]];
    cam.r = [head[8], head[9], head[10]];
    cam.u = [head[11], head[12], head[13]];
    cam.fov = head[14];
    cam.tan = Math.tan(cam.fov * Math.PI / 360);
    cam.amb = [head[15], head[16], head[17]];
    snow = head[22]; snowTex = head[23];
    for (let i = 0; i < 12; i++) tints[i] = head[24 + i];
    const cubeSrc = head[18], cubeDst = head[19], cubeT = head[20];

    lights = [];
    const world = [], ui = [], shadows = [];
    let minimap = null, batch = null, band = null, room = null, leafTex = 0;
    const leaves = [];
    const batches = [];
    for (let i = LEN[0]; i < n;) {
      const kind = F[i];
      if (kind === 1) {
        const r = readAnim(F, i + 1);
        (r.ui ? ui : world).push(r);
      } else if (kind === 2) shadows.push([F[i + 1], F[i + 2], F[i + 3], F[i + 4]]);
      else if (kind === 3 || kind === 4) ui.push(i);
      else if (kind === 5) { minimap = [F[i + 1], F[i + 2], F[i + 3], F[i + 4]]; ui.push({ minimap }); }
      else if (kind === 6) lights.push([F[i + 1], F[i + 2], F[i + 9], F[i + 4], F[i + 5], F[i + 6], F[i + 7], F[i + 3], F[i + 8]]);   // x, z, reach, intensity, rgb, radius, exponent
      else if (kind === 7) {
        batch = { def: F[i + 1], at: [F[i + 2], F[i + 3], F[i + 4]], guid: F[i + 5], follow: F[i + 6], sym: F[i + 7], fx: F[i + 8], fy: F[i + 9], born: [] };
        batches.push(batch);
      } else if (kind === 8) batch.born.push(F.slice(i + 1, i + 12));
      else if (kind === 9) band = { tex: F[i + 1], u: F[i + 2], step: F[i + 3], w: F[i + 4], h: F[i + 5] };
      else if (kind === 10) leaves.push([F[i + 1], F[i + 2], F[i + 3], F[i + 4], F[i + 5]]);
      else if (kind === 11) room = { walls: F[i + 1], floor: F[i + 2], x: F[i + 3], z: F[i + 4], w: F[i + 5], h: F[i + 6], d: F[i + 7] };
      else if (kind === 12) leafTex = F[i + 1];
      else break;
      i += LEN[kind];
    }

    const a = cubeSrc ? Assets.texture('data/' + Assets.norm(strings[cubeSrc])) : null;
    const b = cubeDst ? Assets.texture('data/' + Assets.norm(strings[cubeDst])) : null;
    const graded = ingame && a && b;
    castShade(leafTex, leaves);
    gl.bindFramebuffer(gl.FRAMEBUFFER, graded ? target() : null);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (ingame) {
      if (room) drawRoom(room);
      else drawGround(band, head[21]);
      spriteState();
      // followers borrow a point on their parent's sprite
      const byGuid = new Map();
      for (const r of world) byGuid.set(r.guid, r);
      for (const r of world) {
        if (!r.follow) continue;
        const p = byGuid.get(r.follow);
        const o = p && symbolOffset(p, Assets.hash(strings[r.followSym]));
        if (o) {
          const k = p.k / 150;
          r.sx = p.sx + o[0] + r.fx * k; r.sy = p.sy + o[1] - r.fy * k;
          r.depth = p.depth - 0.01;
        }
      }
      world.sort((p, q) => (p.layer - q.layer) || (p.sort - q.sort) || (q.depth - p.depth) || (p.final - q.final) || (p.guid - q.guid));
      spawnParticles(batches, byGuid, head[21]);
      stepParticles(head[21]);
      let i = 0;
      while (i < world.length && world[i].layer < 3) drawAnim(world[i++]);
      const sh = Assets.texture('data/images/shadow.tex');
      if (sh) {
        const dim = 0.45 * Math.max(cam.amb[0], 0.25);
        const col = pack(0, 0, 0, dim);
        for (const [x, z, w, h] of shadows) {
          const p = [];
          for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const rl = Math.hypot(cam.r[0], cam.r[2]) || 1, fl = Math.hypot(cam.f[0], cam.f[2]) || 1;
            const q = project(x + cam.r[0] / rl * dx * w / 2 + cam.f[0] / fl * dz * h / 2, 0, z + cam.r[2] / rl * dx * w / 2 + cam.f[2] / fl * dz * h / 2);
            p.push(q[0], q[1]);
          }
          quad(sh.tex, p, full, col, 0);
        }
      }
      // flames are drawn right after what carries them, weather over everything
      while (i < world.length) { const r = world[i++]; drawAnim(r); drawParticles(r.guid); }
      drawParticles(null);
      flush();
    }
    if (graded) grade(a.tex, b.tex, cubeT);

    spriteState();
    for (const u of ui) {
      if (typeof u === 'number') {
        if (F[u] === 3) drawImage(F[u + 1], F[u + 2], F[u + 3], F[u + 4], F[u + 5], F[u + 6], F[u + 7], F[u + 8], F[u + 9], F[u + 10], F[u + 11], F[u + 12], F[u + 13]);
        else drawText(F[u + 1], F[u + 2], F[u + 3], F[u + 4], F[u + 5], F[u + 6], F[u + 7], F[u + 8], F[u + 9], F[u + 10]);
      } else if (u.minimap) { flush(); if (mapView) mapView(u.minimap); }
      else { u.rot = u.worldRot; drawAnim(u); }
    }
    flush();
    Assets.endFrame();
  }

  function init(c) {
    canvas = c;
    gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL is not available');
    spriteProg = compile(
      'attribute vec2 pos; attribute vec2 uv; attribute vec4 mult; attribute vec4 add; uniform vec2 size;' +
      'varying vec2 vuv; varying vec4 vm; varying vec4 va;' +
      'void main(){ vuv=uv; vm=mult; va=add; gl_Position=vec4(pos/size*2.0-1.0,0.0,1.0); }',
      'precision mediump float; uniform sampler2D tex; varying vec2 vuv; varying vec4 vm; varying vec4 va;' +
      'void main(){ vec4 c=texture2D(tex,vuv)*vm; c.rgb+=va.rgb*c.a; if(va.a>0.5) c.a=0.0; gl_FragColor=c; }',
      ['pos', 'uv', 'mult', 'add']);
    groundProg = compile(
      'attribute vec2 pos; attribute vec2 uv; uniform vec3 eye,fwd,rgt,upv; uniform vec2 scale;' +
      'varying vec2 vuv; varying vec2 vw;' +
      'void main(){ vuv=uv; vw=pos; vec3 v=vec3(pos.x,0.0,pos.y)-eye; float d=dot(v,fwd);' +
      ' gl_Position=vec4(dot(v,rgt)*scale.x, dot(v,upv)*scale.y, 0.0, d); }',
      'precision highp float; uniform sampler2D atlas, noise, over, shade; uniform vec4 under; uniform float repeat, snow, cover; uniform vec3 ambient; uniform vec4 tint[3];' +
      'uniform vec4 lpos[16]; uniform vec4 lcol[16]; varying vec2 vuv; varying vec2 vw;' +
      'void main(){ vec4 c=texture2D(atlas,vuv); if(c.a<0.004) discard; vec3 n=texture2D(noise,vw/repeat).rgb;' +
      ' vec3 l=ambient; if(under.w>0.0) l*=texture2D(shade,(vw-under.xy)*under.z+0.5).rgb;' +
      ' for(int i=0;i<16;i++){ vec4 p=lpos[i]; if(p.w<=0.0) continue; vec2 d=vw-p.xy; float q=length(d)/max(p.z,0.001);' +
      ' float t=pow(p.w,pow(q,lcol[i].w)); l+=lcol[i].rgb*(max(0.0,t-0.05)/0.95); }' +
      ' vec3 g=c.rgb*n; if(snow>0.0){ vec3 m=clamp(texture2D(over,vw/24.0).rgb*snow,0.0,1.0);' +
      '  g=mix(g,tint[0].rgb,m.r*tint[0].a); g=mix(g,tint[1].rgb,m.g*tint[1].a); g=mix(g,tint[2].rgb,m.b*tint[2].a); }' +
      ' gl_FragColor=vec4(g*clamp(l,0.0,1.0)*c.a, c.a*cover); }',
      ['pos', 'uv']);
    roomProg = compile(
      'attribute vec3 pos; attribute vec2 uv; uniform vec3 eye,fwd,rgt,upv; uniform vec2 scale; varying vec2 vuv; varying vec2 vw;' +
      'void main(){ vuv=uv; vw=pos.xz; vec3 v=pos-eye; float d=dot(v,fwd); gl_Position=vec4(dot(v,rgt)*scale.x, dot(v,upv)*scale.y, 0.0, d); }',
      'precision highp float; uniform sampler2D tex; uniform vec3 ambient; uniform vec4 lpos[16]; uniform vec4 lcol[16]; varying vec2 vuv; varying vec2 vw;' +
      'void main(){ vec4 c=texture2D(tex,vuv); vec3 l=ambient; for(int i=0;i<16;i++){ vec4 p=lpos[i]; if(p.w<=0.0) continue; vec2 d=vw-p.xy; float q=length(d)/max(p.z,0.001);' +
      ' float t=pow(p.w,pow(q,lcol[i].w)); l+=lcol[i].rgb*(max(0.0,t-0.05)/0.95); } gl_FragColor=vec4(c.rgb*clamp(l,0.0,1.0),c.a); }',
      ['pos', 'uv']);
    mapProg = compile(
      'attribute vec2 pos; attribute vec2 uv; uniform vec2 screen; varying vec2 vuv;' +
      'void main(){ vuv=uv; gl_Position=vec4(pos.x/screen.x*2.0-1.0, 1.0-pos.y/screen.y*2.0, 0.0, 1.0); }',
      'precision highp float; uniform sampler2D tiles, noise; uniform vec2 size; uniform float kind, repeat; varying vec2 vuv;' +
      'float is(vec2 c){ return abs(texture2D(tiles,(c+0.5)/size).r*255.0-kind)<0.5 ? 1.0 : 0.0; }' +
      'void main(){ vec2 t=vuv*size-0.5, c=floor(t), f=t-c;' +
      ' float a=mix(mix(is(c),is(c+vec2(1,0)),f.x),mix(is(c+vec2(0,1)),is(c+vec2(1,1)),f.x),f.y);' +
      ' if(a<=0.0) discard; vec3 n=texture2D(noise,vuv*size*4.0/repeat).rgb*vec3(0.886,0.733,0.447); gl_FragColor=vec4(n*a,a); }',
      ['pos', 'uv']);
    cubeProg = compile(
      'attribute vec2 pos; varying vec2 vuv; void main(){ vuv=pos*0.5+0.5; gl_Position=vec4(pos,0.0,1.0); }',
      'precision mediump float; uniform sampler2D scene, cubeA, cubeB; uniform float t; varying vec2 vuv;' +
      'vec3 look(sampler2D cube, vec3 c){ float b=c.b*31.0; float s0=floor(b); float s1=min(s0+1.0,31.0);' +
      ' float x=c.r*31.0+0.5; float y=(31.0-c.g*31.0+0.5)/32.0;' +
      ' vec3 a=texture2D(cube,vec2((s0*32.0+x)/1024.0,y)).rgb; vec3 d=texture2D(cube,vec2((s1*32.0+x)/1024.0,y)).rgb; return mix(a,d,b-s0); }' +
      'void main(){ vec3 c=clamp(texture2D(scene,vuv).rgb,0.0,1.0); gl_FragColor=vec4(mix(look(cubeA,c),look(cubeB,c),t),1.0); }',
      ['pos']);
    spriteVbo = gl.createBuffer();
    quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    return gl;
  }

  return {
    init, draw, setMap, setFlood,
    resize(w, h) { W = w; H = h; },
    setString(i, s) { strings[i] = s; specs.delete(i); },
    resetStrings() { strings.length = 1; specs.clear(); map = null; water = null; emitters.clear(); fxDefs.clear(); },
    beginFrame() { texts = []; },
    addText(s) { texts.push(s); return texts.length; },
    quad, box, flush, project, mapTerrain,
    get map() { return map; },
    get particles() { let n = 0; for (const e of emitters.values()) n += e.list.length; return n; },
  };
})();

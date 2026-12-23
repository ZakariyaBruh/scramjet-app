// Loaders for the game's own file formats: KTEX textures, build.bin, anim.bin, atlases, fonts.
'use strict';

const Assets = (() => {
  let gl = null;
  const textures = new Map();   // url -> {tex, w, h, used} or {pending}
  let texBytes = 0, frameNo = 0;
  const TEX_BUDGET = 260 * 1024 * 1024;
  const fileCache = new Map();
  let shared = {};              // files the build stored once, under another name

  // where a file really is: a DLC's copy stands in for the base game's, and
  // identical copies are stored once
  function where(url) {
    const at = inDlc(url);
    return shared[at] || at;
  }
  function inDlc(url) {
    const moved = index && index.overlay;
    if (!moved || !url.startsWith('data/')) return url;
    const rel = url.slice(5);
    const dlc = moved[/^(anim|fonts)\//.test(rel) ? rel.slice(0, rel.lastIndexOf('/')) : rel];
    return dlc ? `data/${dlc}/${rel}` : url;
  }
  // The small build packs exact files harder than gzip can; unpack.c undoes it.
  let squeezer = null;
  async function unLZ(b) {
    if (!squeezer) squeezer = fetch('unpack.wasm' + (window.BUILD || '')).then(r => r.arrayBuffer()).then(a => WebAssembly.compile(a));
    const size = new DataView(b.buffer, b.byteOffset).getUint32(4, true);
    // a fresh copy each time a big file comes along, as wasm memory never shrinks
    const make = () => squeezer.then(m => WebAssembly.instantiate(m, {}));
    const vm = size > 4e6 ? await make() : await (unLZ.vm || (unLZ.vm = make()));
    const { memory, base, run } = vm.exports;
    const at = (base() + 15) & ~15, tmp = (at + b.length + 15) & ~15, out = (tmp + size + 19) & ~15, end = b[3] ? out + size : out;
    if (end > memory.buffer.byteLength) memory.grow(Math.ceil((end - memory.buffer.byteLength) / 65536));
    new Uint8Array(memory.buffer).set(b, at);
    const p = run(at, b.length, tmp, out);
    if (!p) throw new Error('damaged file');
    return new Uint8Array(memory.buffer, p, size).slice();
  }
  // The build stores art and scripts gzipped under their own names; this unpacks them
  // to the original bytes (needs Safari 16.4 or newer).
  async function unpack(r) {
    const b = new Uint8Array(await r.arrayBuffer());
    if (b[0] === 0x4c && b[1] === 0x5a && b[2] === 1) return unLZ(b);
    if (b[0] !== 0x1f || b[1] !== 0x8b) return b;
    const plain = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(plain).arrayBuffer());
  }
  async function fetchBytes(url) {
    const r = await fetch(where(url));
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return unpack(r);
  }

  // ---------------------------------------------------------------- KTEX
  function ktexInfo(b) {
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const h = d.getUint32(4, true);
    const old = ((h >>> 14) & 0x3ffff) === 0x3ffff;
    const comp = old ? (h >>> 3) & 7 : (h >>> 4) & 31;
    const nmips = old ? (h >>> 9) & 15 : (h >>> 13) & 31;
    const mips = [];
    let off = 8 + 10 * nmips;
    for (let i = 0; i < nmips; i++) {
      const p = 8 + 10 * i;
      const m = { w: d.getUint16(p, true), h: d.getUint16(p + 2, true), size: d.getUint32(p + 6, true), off };
      off += m.size;
      mips.push(m);
    }
    return { comp, mips };
  }

  function rgb565(c, out, i) {
    const r = (c >> 11) & 31, g = (c >> 5) & 63, b = c & 31;
    out[i] = (r << 3) | (r >> 2); out[i + 1] = (g << 2) | (g >> 4); out[i + 2] = (b << 3) | (b >> 2);
  }
  // DXT1/3/5 to RGBA: iPad GPUs cannot sample these directly
  function decodeDXT(src, w, h, comp) {
    const out = new Uint8Array(w * h * 4);
    const col = new Uint8Array(16), al = new Uint8Array(16), a = new Uint8Array(8);
    let p = 0;
    for (let by = 0; by < h; by += 4) {
      for (let bx = 0; bx < w; bx += 4) {
        if (comp === 1) {
          for (let i = 0; i < 16; i++) al[i] = ((src[p + (i >> 1)] >> ((i & 1) * 4)) & 15) * 17;
          p += 8;
        } else if (comp === 2) {
          const a0 = src[p], a1 = src[p + 1];
          a[0] = a0; a[1] = a1;
          if (a0 > a1) for (let i = 1; i < 7; i++) a[i + 1] = ((7 - i) * a0 + i * a1) / 7;
          else { for (let i = 1; i < 5; i++) a[i + 1] = ((5 - i) * a0 + i * a1) / 5; a[6] = 0; a[7] = 255; }
          let bits = src[p + 2] | (src[p + 3] << 8) | (src[p + 4] << 16);
          for (let i = 0; i < 8; i++) al[i] = a[(bits >> (3 * i)) & 7];
          bits = src[p + 5] | (src[p + 6] << 8) | (src[p + 7] << 16);
          for (let i = 0; i < 8; i++) al[8 + i] = a[(bits >> (3 * i)) & 7];
          p += 8;
        }
        const c0 = src[p] | (src[p + 1] << 8), c1 = src[p + 2] | (src[p + 3] << 8);
        rgb565(c0, col, 0); rgb565(c1, col, 4);
        col[3] = col[7] = col[11] = col[15] = 255;
        if (c0 > c1 || comp !== 0) {
          for (let k = 0; k < 3; k++) { col[8 + k] = (2 * col[k] + col[4 + k]) / 3; col[12 + k] = (col[k] + 2 * col[4 + k]) / 3; }
        } else {
          for (let k = 0; k < 3; k++) { col[8 + k] = (col[k] + col[4 + k]) / 2; col[12 + k] = 0; }
          col[15] = 0;
        }
        const bits = (src[p + 4] | (src[p + 5] << 8) | (src[p + 6] << 16) | (src[p + 7] << 24)) >>> 0;
        p += 8;
        for (let y = 0; y < 4; y++) {
          if (by + y >= h) break;
          for (let x = 0; x < 4; x++) {
            if (bx + x >= w) break;
            const i = y * 4 + x, c = ((bits >>> (2 * i)) & 3) * 4, o = ((by + y) * w + bx + x) * 4;
            out[o] = col[c]; out[o + 1] = col[c + 1]; out[o + 2] = col[c + 2];
            out[o + 3] = comp === 0 ? col[c + 3] : al[i];
          }
        }
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- AVIF (the small build's pictures)
  const isPicture = b => b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;   // "ftyp"
  let decoding = 0;
  const waiting = [];
  // a full-size picture is up to 16 MB while it is being unpacked, so only a few at a time
  async function decodePicture(b) {
    if (decoding >= 4) await new Promise(go => waiting.push(go));
    decoding++;
    // the colours are stored multiplied by alpha already: they must arrive untouched
    try { return await createImageBitmap(new Blob([b], { type: 'image/avif' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
    catch (e) { nextPicture(); throw e; }
  }
  function nextPicture() { decoding--; const go = waiting.shift(); if (go) go(); }

  let halver = null;
  function halve(tex, w, h) {      // average each 2x2 block, on the GPU
    if (!halver) {
      const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
      const prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 v; void main(){ v = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }'));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, 'precision mediump float; varying highp vec2 v; uniform sampler2D t; void main(){ gl_FragColor = texture2D(t, v); }'));
      gl.bindAttribLocation(prog, 0, 'p');
      gl.linkProgram(prog);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      halver = { prog, vbo, fb: gl.createFramebuffer(), t: gl.getUniformLocation(prog, 't') };
    }
    const small = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, small);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w >> 1, h >> 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const had = { prog: gl.getParameter(gl.CURRENT_PROGRAM), fb: gl.getParameter(gl.FRAMEBUFFER_BINDING), view: gl.getParameter(gl.VIEWPORT), vbo: gl.getParameter(gl.ARRAY_BUFFER_BINDING),
      unit: gl.getParameter(gl.ACTIVE_TEXTURE), blend: gl.isEnabled(gl.BLEND), depth: gl.isEnabled(gl.DEPTH_TEST), scissor: gl.isEnabled(gl.SCISSOR_TEST), cull: gl.isEnabled(gl.CULL_FACE),
      on: gl.getVertexAttrib(0, gl.VERTEX_ATTRIB_ARRAY_ENABLED), attr: ['BUFFER_BINDING', 'ARRAY_SIZE', 'ARRAY_TYPE', 'ARRAY_NORMALIZED', 'ARRAY_STRIDE'].map(k => gl.getVertexAttrib(0, gl['VERTEX_ATTRIB_' + (k === 'BUFFER_BINDING' ? 'ARRAY_' + k : k)])),
      off: gl.getVertexAttribOffset(0, gl.VERTEX_ATTRIB_ARRAY_POINTER) };
    gl.bindFramebuffer(gl.FRAMEBUFFER, halver.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, small, 0);
    gl.viewport(0, 0, w >> 1, h >> 1);
    for (const k of ['BLEND', 'DEPTH_TEST', 'SCISSOR_TEST', 'CULL_FACE']) gl.disable(gl[k]);
    gl.useProgram(halver.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(halver.t, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, halver.vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, had.fb);
    gl.viewport(...had.view);
    gl.useProgram(had.prog);
    if (had.attr[0]) { gl.bindBuffer(gl.ARRAY_BUFFER, had.attr[0]); gl.vertexAttribPointer(0, had.attr[1], had.attr[2], had.attr[3], had.attr[4], had.off); }
    if (!had.on) gl.disableVertexAttribArray(0);
    gl.bindBuffer(gl.ARRAY_BUFFER, had.vbo);
    if (had.blend) gl.enable(gl.BLEND);
    if (had.depth) gl.enable(gl.DEPTH_TEST);
    if (had.scissor) gl.enable(gl.SCISSOR_TEST);
    if (had.cull) gl.enable(gl.CULL_FACE);
    gl.activeTexture(had.unit);
    gl.deleteTexture(tex);
    return small;
  }
  async function load(url, opts) {
    const b = await fetchBytes(url);
    if (!isPicture(b)) return () => upload(b, opts);
    const p = await decodePicture(b);
    return () => {
      try {
        const w = p.width, h = p.height;
        let t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const soft = !!opts.half && !opts.sharp && Math.max(w, h) >= 512;
        if (soft) t = halve(t, w, h);
        gl.bindTexture(gl.TEXTURE_2D, t);
        return finish(t, soft ? w >> 1 : w, soft ? h >> 1 : h, opts, soft, w, h);
      } finally { p.close(); nextPicture(); }
    };
  }
  function finish(t, w, h, opts, soft, fullW, fullH) {
    const pot = !(w & (w - 1)) && !(h & (h - 1));
    const wrap = opts.repeat && pot ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    const mip = opts.mipmap && pot;
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return { tex: t, soft, w: fullW, h: fullH, bytes: w * h * 4 * (mip ? 1.34 : 1) };
  }

  function upload(b, opts) {
    const { comp, mips } = ktexInfo(b);
    let level = 0;
    // world sprites are drawn well below native size, so the second mip is plenty and costs a quarter
    if (opts.half && !opts.sharp && mips.length > 1 && Math.max(mips[0].w, mips[0].h) >= 512) level = 1;
    const m = mips[level];
    const data = b.subarray(m.off, m.off + m.size);
    let px = data;
    if (comp <= 2) px = decodeDXT(data, m.w, m.h, comp);
    else if (comp === 5) {   // RGB8
      px = new Uint8Array(m.w * m.h * 4);
      for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { px[i] = data[j]; px[i + 1] = data[j + 1]; px[i + 2] = data[j + 2]; px[i + 3] = 255; }
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, m.w, m.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return finish(t, m.w, m.h, opts, level === 1, mips[0].w, mips[0].h);
  }

  // returns the texture if it is ready, otherwise starts loading it and returns null
  function texture(url, opts = {}) {
    let e = textures.get(url);
    if (e) {
      e.used = frameNo;
      if (e.soft && opts.sharp && !e.busy) {   // seen from close by: swap in the full-size picture
        e.busy = true;
        pending++;
        load(url, opts).then(make => {
          const fresh = make();
          if (textures.get(url) !== e) { gl.deleteTexture(fresh.tex); return; }
          gl.deleteTexture(e.tex);
          texBytes -= e.bytes;
          Object.assign(e, fresh);
          texBytes += e.bytes;
        }).catch(() => {}).finally(() => { pending--; e.busy = false; });
      }
      return e.tex ? e : null;
    }
    e = { used: frameNo };
    textures.set(url, e);
    pending++;
    load(url, opts).then(make => {
      const fresh = make();
      if (textures.get(url) !== e) { gl.deleteTexture(fresh.tex); return; }   // the world changed meanwhile
      Object.assign(e, fresh);
      texBytes += e.bytes;
    })
      .catch(err => console.warn(String(err)))
      .finally(() => pending--);
    return null;
  }

  function endFrame() {
    frameNo++;
    if (texBytes < TEX_BUDGET) return;
    const old = [...textures].filter(([, e]) => e.tex && e.used < frameNo - 90).sort((a, b) => a[1].used - b[1].used);
    for (const [url, e] of old) {
      gl.deleteTexture(e.tex);
      texBytes -= e.bytes;
      textures.delete(url);
      if (texBytes < TEX_BUDGET * 0.75) break;
    }
  }
  let pending = 0;

  // ---------------------------------------------------------------- animation data
  function hash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c >= 65 && c <= 90) c += 32;
      h = (c + (h << 6) + (h << 16) - h) >>> 0;
    }
    return h;
  }
  class Reader {
    constructor(b) { this.b = b; this.d = new DataView(b.buffer, b.byteOffset, b.byteLength); this.p = 0; }
    u8() { return this.d.getUint8(this.p++); }
    u32() { const v = this.d.getUint32(this.p, true); this.p += 4; return v; }
    f() { const v = this.d.getFloat32(this.p, true); this.p += 4; return v; }
    str() { const n = this.u32(); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(this.b[this.p++]); return s; }
  }
  function parseBuild(b) {
    const r = new Reader(b);
    r.p = 8;
    const nsym = r.u32();
    r.u32();
    const name = r.str();
    const atlases = [];
    const na = r.u32();
    for (let i = 0; i < na; i++) atlases.push(r.str());
    const symbols = new Map();
    for (let s = 0; s < nsym; s++) {
      const h = r.u32(), n = r.u32(), frames = [];
      for (let i = 0; i < n; i++) {
        const num = r.u32(), dur = r.u32(), x = r.f(), y = r.f(), w = r.f(), hh = r.f(), start = r.u32(), count = r.u32();
        frames.push({ num, dur, x, y, w, h: hh, start, count });
      }
      symbols.set(h, frames);
    }
    const nv = r.u32();
    const verts = new Float32Array(nv * 6);
    for (let i = 0; i < nv * 6; i++) verts[i] = r.f();
    return { name, atlases: atlases.length, symbols, verts };
  }
  function parseAnim(b) {
    const r = new Reader(b);
    r.p = 8;
    r.u32(); r.u32(); r.u32();
    const n = r.u32();
    const list = [];
    for (let i = 0; i < n; i++) {
      const name = r.str(), facing = r.u8(), root = r.u32(), fps = r.f(), nf = r.u32(), frames = [];
      for (let j = 0; j < nf; j++) {
        r.p += 16;
        const nev = r.u32();
        r.p += 4 * nev;
        const ne = r.u32(), el = new Array(ne);
        for (let k = 0; k < ne; k++) {
          el[k] = { sym: r.u32(), frame: r.u32(), layer: r.u32(), a: r.f(), b: r.f(), c: r.f(), d: r.f(), tx: r.f(), ty: r.f(), z: r.f() };
        }
        el.sort((p, q) => q.z - p.z);
        frames.push(el);
      }
      list.push({ name: name.toLowerCase(), facing, root, fps, frames });
    }
    const names = new Map();
    if (r.p < b.length) {
      const m = r.u32();
      for (let i = 0; i < m; i++) { const h = r.u32(); names.set(h, r.str().toLowerCase()); }
    }
    for (const a of list) a.bank = names.get(a.root) || String(a.root);
    return list;
  }

  let index = { anims: {}, builds: {} };
  const builds = new Map(), animFiles = new Map();
  function loadOnce(map, key, url, parse) {
    let e = map.get(key);
    if (!e) {
      e = { data: null };
      map.set(key, e);
      pending++;
      fetchBytes(url).then(b => e.data = parse(b)).catch(err => console.warn(String(err))).finally(() => pending--);
    }
    return e.data;
  }
  function build(name) {
    const folder = index.builds[name.toLowerCase()];
    if (!folder) return null;
    const d = loadOnce(builds, folder, `data/anim/${folder}/build.bin`, parseBuild);
    if (d) d.folder = folder;
    return d;
  }
  // every facing variant of one animation, or null while loading
  function anim(bank, name) {
    const per = index.anims[bank.toLowerCase()];
    const folders = per && per[name.toLowerCase()];
    if (!folders) return null;
    const out = [];
    for (const f of folders) {
      const d = loadOnce(animFiles, f, `data/anim/${f}/anim.bin`, parseAnim);
      if (!d) return null;
      for (const a of d) if (a.name === name.toLowerCase() && a.bank === bank.toLowerCase()) out.push(a);
    }
    return out.length ? out : null;
  }

  // ---------------------------------------------------------------- UI atlases and fonts
  const atlases = new Map(), fonts = new Map();
  // (the DLC's own atlases name their textures under a virtual "DLC/" folder)
  const norm = p => p.replace(/^\.\.\//, '').replace(/^data\//, '').replace(/^DLC\//, '');
  function xml(map, key, url, parse) {
    let e = map.get(key);
    if (!e) {
      e = { data: null };
      map.set(key, e);
      pending++;
      fetchBytes(url).then(b => new TextDecoder().decode(b)).then(t => e.data = parse(new DOMParser().parseFromString(t, 'text/xml')))
        .catch(err => console.warn(url, err)).finally(() => pending--);
    }
    return e.data;
  }
  function atlas(path) {
    const p = norm(path);
    return xml(atlases, p, 'data/' + p, doc => {
      const tex = norm(doc.querySelector('Texture').getAttribute('filename'));
      const dir = p.slice(0, p.lastIndexOf('/') + 1);
      const els = new Map();
      for (const e of doc.querySelectorAll('Element')) {
        const name = e.getAttribute('name');
        const uv = ['u1', 'u2', 'v1', 'v2'].map(k => +e.getAttribute(k));
        if (!els.has(name)) els.set(name, []);
        els.get(name).push({ uv, variant: e.getAttribute('variant') || '' });
      }
      return { url: 'data/' + (tex.includes('/') ? tex : dir + tex), elements: els };
    });
  }
  function font(name) {
    return xml(fonts, name, `data/fonts/${name}/font.fnt`, doc => {
      const info = doc.querySelector('info'), common = doc.querySelector('common');
      const chars = new Map();
      for (const c of doc.querySelectorAll('char')) {
        const g = k => +c.getAttribute(k);
        chars.set(g('id'), { x: g('x'), y: g('y'), w: g('width'), h: g('height'), xo: g('xoffset'), yo: g('yoffset'), adv: g('xadvance') });
      }
      return { size: Math.abs(+info.getAttribute('size')), line: +common.getAttribute('lineHeight'), w: +common.getAttribute('scaleW'), h: +common.getAttribute('scaleH'), chars, url: `data/fonts/${name}/font.tex` };
    });
  }

  return {
    init(context, idx, copies) { gl = context; index = idx; shared = copies || {}; },
    // a switched-on DLC brings its own index, and its copy of a file wins
    use(idx) {
      if (idx === index) return;
      index = idx;
      for (const e of textures.values()) if (e.tex) gl.deleteTexture(e.tex);
      textures.clear(); texBytes = 0; atlases.clear(); fonts.clear(); builds.clear(); animFiles.clear();
    },
    texture, build, anim, atlas, font, hash, norm, endFrame, unpack,
    get pending() { return pending; },
    get textureBytes() { return texBytes; },
  };
})();

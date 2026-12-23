// Page glue: boots Lua, keeps saves, runs the loop and turns input into game controls.
'use strict';
const BUILD = window.BUILD || '';   // set by the build: changes whenever the code does

(() => {
  const canvas = document.getElementById('game');
  const overlay = document.getElementById('overlay');
  const say = (t) => { overlay.textContent = t; overlay.style.display = t ? 'flex' : 'none'; };
  const C = { PRIMARY: 0, SECONDARY: 1, ATTACK: 2, INSPECT: 3, ACTION: 4, UP: 5, DOWN: 6, LEFT: 7, RIGHT: 8, ZOOM_IN: 9, ZOOM_OUT: 10, ROT_L: 11, ROT_R: 12, PAUSE: 13, MAP: 14, ACCEPT: 29, CANCEL: 30 };
  let M, L = 0, params = null, resetTo = null, info = '', genResult = '', seed = (Date.now() % 100000) | 0;
  const saves = new Map();
  const log = [];
  window.__ds = { log, get info() { return info; }, errors: [], stats: { frames: 0, ms: 0, lua: 0 }, get particles() { return Renderer.particles; } };

  // ---------------------------------------------------------------- saves
  let db = null;
  function openSaves() {
    return new Promise(resolve => {
      const rq = indexedDB.open('dontstarve-port', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('saves');
      rq.onerror = () => resolve();
      rq.onsuccess = () => {
        db = rq.result;
        const cur = db.transaction('saves').objectStore('saves').openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (!c) return resolve();
          saves.set(c.key, c.value);
          c.continue();
        };
        cur.onerror = () => resolve();
      };
    });
  }
  function persist(name, data) {
    if (!db) return;
    const s = db.transaction('saves', 'readwrite').objectStore('saves');
    data === null ? s.delete(name) : s.put(data, name);
  }

  // ---------------------------------------------------------------- Lua bridge
  const latin1 = (ptr, len) => {
    let s = '';
    for (let i = 0; i < len; i += 8192) s += String.fromCharCode.apply(null, M.HEAPU8.subarray(ptr + i, ptr + Math.min(len, i + 8192)));
    return s;
  };
  const utf8 = new TextDecoder();
  const toBytes = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
  const fromUtf8 = s => utf8.decode(toBytes(s));
  function cstr(s) {
    const p = M._malloc(s.length + 1);
    for (let i = 0; i < s.length; i++) M.HEAPU8[p + i] = s.charCodeAt(i) & 255;
    M.HEAPU8[p + s.length] = 0;
    return p;
  }
  function retString(state, s) {
    const p = cstr(s);
    M._br_return_string(state, p, s.length);
    M._free(p);
  }
  function fail(state, what) {
    const msg = M.UTF8ToString(M._br_error());
    window.__ds.errors.push(msg);
    console.error(what, msg, '\n' + log.slice(-10).join('\n'));
    return msg;
  }
  function run(state, code, name) {
    const a = cstr(code), b = cstr(name);
    const r = M._br_run(state, a, b);
    M._free(a); M._free(b);
    if (r) throw new Error(fail(state, name));
  }
  function call(fn, ...args) {
    if (!L || broken > 20) return;
    const p = cstr(fn);
    const r = M._br_call(L, p, args.length, args[0] || 0, args[1] || 0, args[2] || 0, args[3] || 0);
    M._free(p);
    if (r) { broken++; const m = fail(L, fn); if (broken > 20) say('The game hit a repeating error:\n' + m); }
  }
  let broken = 0;
  const quote = s => { let n = 1; while (s.includes(']' + '='.repeat(n) + ']')) n++; const eq = '='.repeat(n); return `[${eq}[\n${s}]${eq}]`; };

  function hostCall(state, name, aPtr, alen, bPtr, blen) {
    const a = latin1(aPtr, alen);
    switch (name) {
      case 'str': Renderer.setString(+a, latin1(bPtr, blen)); break;
      case 'text': M._br_return_number(state, Renderer.addText(fromUtf8(a))); break;
      case 'map': {
        const [size, layers, roads] = a.split('\n');
        Renderer.setMap(`${size}\n${layers}\n${roads}`, M.HEAPU8.slice(bPtr, bPtr + blen));
        break;
      }
      case 'log': log.push(a.slice(0, 400)); if (log.length > 300) log.splice(0, 100); break;
      case 'load': { const v = saves.get(a); if (v !== undefined) retString(state, v); break; }
      case 'save': { const v = latin1(bPtr, blen); saves.set(a, v); persist(a, v); break; }
      case 'erase': saves.delete(a); persist(a, null); break;
      case 'time': M._br_return_number(state, Math.floor(performance.now())); break;
      case 'sound': Sound.event(a.split('\n')); break;
      case 'visit': if (/^https?:\/\//.test(a)) window.open(a, '_blank', 'noopener'); break;
      case 'reset': resetTo = a; break;
      case 'dlc': Assets.use(indexes[a] || indexes['']); break;
      case 'info': info = a; break;
      case 'result': genResult = latin1(aPtr, alen); break;
      case 'generate': retString(state, generate(a)); break;
      case 'flood': Renderer.setFlood(a, M.HEAPU8.slice(bPtr, bPtr + blen)); break;
      case 'mapfog': { const [w, h] = a.split(' ').map(Number); MapView.fog(w, h, M.HEAPU8.slice(bPtr, bPtr + blen)); break; }
      case 'maplayers': MapView.layers(a); break;
      case 'mapicons': MapView.icons(a); break;
      case 'mapplan': MapView.plan(a); break;
      case 'mapview': MapView.view(a); break;
    }
  }
  function generate(genparam) {
    genResult = '';
    const g = M._br_new();
    try {
      // the generator gives up now and then by design; try again with another seed
      for (let tries = 0; tries < 3 && !genResult; tries++) {
        run(g, `assert(loadfile("/engine/genworld.lua"))(${quote(genparam)}, ${seed++})`, 'worldgen');
      }
    } catch (e) {
      genResult = 'error: ' + e.message;
    }
    M._br_close(g);
    return genResult || 'error: world generation failed';
  }

  // ---------------------------------------------------------------- boot
  async function loadScripts() {
    const list = JSON.parse(new TextDecoder().decode(await Assets.unpack(await fetch('scripts.json' + BUILD))));
    const bin = await Assets.unpack(await fetch('scripts.bin' + BUILD));
    const made = new Set();
    for (const [path, off, len] of list) {
      const dir = path.slice(0, path.lastIndexOf('/'));
      if (!made.has(dir)) { M.FS.mkdirTree(dir); made.add(dir); }
      M.FS.writeFile(path, bin.subarray(off, off + len));
    }
    M.FS.chdir('/game/data');
  }
  function boot() {
    L = M._br_new();
    run(L, `WEB_PARAMS = ${params ? quote(params) : 'nil'}\nassert(loadfile("/engine/web.lua"))()`, 'boot');
    resizeGame();
    call('web_start');
  }
  let booting = false, indexes = {};
  function reboot() {
    params = resetTo;
    resetTo = null;
    booting = true;
    say('Loading…');
    setTimeout(() => {
      M._br_close(L);
      Sound.stopAll();
      L = 0;
      Renderer.resetStrings();
      held.clear();
      queue.length = 0;
      boot();
      say('');
      booting = false;
      last = 0;
    }, 30);
  }

  // ---------------------------------------------------------------- screen
  let W = 1280, H = 720;
  function resizeGame() {
    const dpr = Math.min(window.devicePixelRatio || 1, +(localStorage.dsScale || 1.5));
    W = Math.round(canvas.clientWidth * dpr);
    H = Math.round(canvas.clientHeight * dpr);
    canvas.width = W; canvas.height = H;
    Renderer.resize(W, H);
    if (L) call('web_resize', W, H);
  }

  // ---------------------------------------------------------------- input
  // Each entry is one game frame's worth of input, so hover can update between move and press.
  const queue = [];
  const held = new Set();
  const press = (c, down) => { if (down === held.has(c)) return; down ? held.add(c) : held.delete(c); call('web_control', c, down ? 1 : 0); };
  const later = (...fns) => queue.push(fns);
  const toGame = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (r.bottom - e.clientY) * H / r.height]; };
  const pointer = (x, y) => () => call('web_pointer', x, y);
  // the game itself treats PRIMARY as "accept" in its menus, so one control per button
  const button = (b, control, down) => () => { call('web_button', b, down ? 1 : 0); press(control, down); };

  const touches = new Map();
  canvas.addEventListener('pointerdown', e => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    Sound.unlock();
    const [x, y] = toGame(e);
    if (e.pointerType === 'mouse') {
      const b = e.button === 2 ? 1 : 0;
      later(pointer(x, y), button(1000 + b, b ? C.SECONDARY : C.PRIMARY, true));
      touches.set(e.pointerId, { mouse: true, b });
      return;
    }
    const t = { x, y, x0: x, y0: y, down: false, done: false };
    later(pointer(x, y));
    // holding still is the right click
    t.timer = setTimeout(() => {
      if (t.done || t.down) return;
      t.done = true;
      if (navigator.vibrate) navigator.vibrate(20);
      later(pointer(t.x, t.y), button(1001, C.SECONDARY, true));
      later(button(1001, C.SECONDARY, false));
    }, 420);
    touches.set(e.pointerId, t);
  });
  canvas.addEventListener('pointermove', e => {
    const [x, y] = toGame(e);
    const t = touches.get(e.pointerId);
    if (e.pointerType === 'mouse') { later(pointer(x, y)); return; }
    if (!t) return;
    t.x = x; t.y = y;
    if (!t.done && !t.down && Math.hypot(x - t.x0, y - t.y0) > 18) {
      clearTimeout(t.timer);
      t.down = true;
      later(button(1000, C.PRIMARY, true));
    }
    later(pointer(x, y));
  });
  function release(e) {
    const t = touches.get(e.pointerId);
    if (!t) return;
    touches.delete(e.pointerId);
    if (t.mouse) { later(button(1000 + t.b, t.b ? C.SECONDARY : C.PRIMARY, false)); return; }
    clearTimeout(t.timer);
    if (t.done) return;
    t.done = true;
    if (!t.down) later(pointer(t.x, t.y), button(1000, C.PRIMARY, true));
    later(button(1000, C.PRIMARY, false));
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  let wheel = 0;
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    wheel += e.deltaY;
    if (Math.abs(wheel) > 60) { const c = wheel > 0 ? C.ZOOM_OUT : C.ZOOM_IN; wheel = 0; later(() => press(c, true)); later(() => press(c, false)); }
  }, { passive: false });

  const KEYS = {
    KeyW: [C.UP], KeyS: [C.DOWN], KeyA: [C.LEFT], KeyD: [C.RIGHT], ArrowUp: [C.UP], ArrowDown: [C.DOWN], ArrowLeft: [C.LEFT], ArrowRight: [C.RIGHT],
    Space: [C.ACTION], KeyF: [C.ATTACK], KeyM: [C.MAP], Tab: [C.MAP], Escape: [C.PAUSE, C.CANCEL], KeyQ: [C.ROT_L], KeyE: [C.ROT_R], Equal: [C.ZOOM_IN], Minus: [C.ZOOM_OUT], Enter: [C.ACCEPT],
    Digit1: [15], Digit2: [16], Digit3: [17], Digit4: [18], Digit5: [19], Digit6: [20], Digit7: [21], Digit8: [22], Digit9: [23], Digit0: [24],
  };
  for (const down of [true, false]) {
    window.addEventListener(down ? 'keydown' : 'keyup', e => {
      const k = KEYS[e.code];
      if (!k) return;
      e.preventDefault();
      if (e.repeat) return;
      if (down) Sound.unlock();
      // Escape opens the pause menu in play and backs out of anything else
      const list = e.code === 'Escape' ? [info.startsWith('HUD|') && down || held.has(C.PAUSE) ? C.PAUSE : C.CANCEL] : k;
      for (const c of list) later(() => press(c, down));
    });
  }

  // ---------------------------------------------------------------- touch buttons
  const pad = document.getElementById('pad');
  const toggle = document.getElementById('toggle');
  const touchDevice = matchMedia('(pointer: coarse)').matches;
  let showPad = localStorage.dsPad ? localStorage.dsPad === '1' : touchDevice;
  let inPlay = false;
  // the game buttons only belong on screens where Wilson can be controlled
  const applyPad = () => {
    pad.style.display = showPad && inPlay ? 'block' : 'none';
    toggle.style.display = inPlay ? 'flex' : 'none';
    toggle.classList.toggle('off', !showPad);
  };
  applyPad();
  toggle.addEventListener('pointerdown', e => { e.preventDefault(); showPad = !showPad; localStorage.dsPad = showPad ? '1' : '0'; applyPad(); });
  for (const b of pad.querySelectorAll('[data-c]')) {
    const c = +b.dataset.c;
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('on'); Sound.unlock(); later(() => press(c, true)); });
    for (const ev of ['pointerup', 'pointercancel']) b.addEventListener(ev, () => { b.classList.remove('on'); later(() => press(c, false)); });
  }
  const stick = document.getElementById('stick'), nub = document.getElementById('nub');
  let stickId = null;
  function stickMove(dx, dy) {
    nub.style.transform = `translate(${dx * 55}px, ${-dy * 55}px)`;
    later(() => {
      call('web_analog', C.RIGHT, Math.max(0, dx)); call('web_analog', C.LEFT, Math.max(0, -dx));
      call('web_analog', C.UP, Math.max(0, dy)); call('web_analog', C.DOWN, Math.max(0, -dy));
    });
  }
  function stickAt(e) {
    const r = stick.getBoundingClientRect();
    let dx = (e.clientX - r.left - r.width / 2) / (r.width / 2.6), dy = (r.top + r.height / 2 - e.clientY) / (r.height / 2.6);
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    if (m < 0.18) dx = dy = 0;
    stickMove(dx, dy);
  }
  stick.addEventListener('pointerdown', e => { e.preventDefault(); stickId = e.pointerId; stick.setPointerCapture(e.pointerId); Sound.unlock(); stickAt(e); });
  stick.addEventListener('pointermove', e => { if (e.pointerId === stickId) stickAt(e); });
  for (const ev of ['pointerup', 'pointercancel']) stick.addEventListener(ev, e => { if (e.pointerId === stickId) { stickId = null; stickMove(0, 0); } });

  // ---------------------------------------------------------------- loop
  let last = 0, acc = 0, ticks = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!L || booting || document.hidden) return;
    if (!last) last = now - 34;
    acc += Math.min(0.25, (now - last) / 1000);
    last = now;
    let steps = Math.floor(acc * 30 + 0.02);
    if (steps < 1) return;
    acc = Math.max(0, acc - steps / 30);
    steps = Math.min(steps, 2);   // slow devices play in slow motion rather than spiral
    const batch = queue.shift();
    if (batch) for (const f of batch) f();
    // drain pointer movement so it never lags behind the finger
    while (queue.length > 6) for (const f of queue.shift()) f();
    const t0 = performance.now();
    Renderer.beginFrame();
    call('web_frame', steps);
    const t1 = performance.now();
    const n = M._br_nframe(), p = M._br_frame() >> 2;
    if (n) Renderer.draw(M.HEAPF32.subarray(p, p + n), n, MapView.draw);
    if (window.__ds.capture) { window.__ds.capture = false; window.__ds.dump = Array.from(M.HEAPF32.subarray(p, p + Math.min(n, 400))).map(v => +v.toFixed(2)).join(' ') + ' | n=' + n + ' pending=' + Assets.pending; }
    const s = window.__ds.stats;
    s.frames++; s.lua += t1 - t0; s.ms += performance.now() - t0;
    if ((ticks += steps) >= 8) {
      ticks = 0;
      call('web_info');
      const play = info.startsWith('HUD|1') || info.startsWith('MapScreen|1');
      if (play !== inPlay) { inPlay = play; applyPad(); if (!play) stickMove(0, 0); }
    }
    if (resetTo !== null) reboot();
  }

  async function start() {
    if (!window.DecompressionStream) { say('This needs iPadOS / Safari 16.4 or newer.'); return; }
    say('Loading…');
    // Browsers may keep an old copy of this page. Asking afresh also replaces that copy, so one reload is enough.
    const fresh = await fetch('index.html', { cache: 'no-cache' }).then(r => r.ok ? r.text() : '').catch(() => '');
    const now = (fresh.match(/BUILD = "([^"]*)"/) || [])[1];
    if (now && now !== BUILD && sessionStorage.getItem('reloaded') !== now) { sessionStorage.setItem('reloaded', now); location.reload(); return; }
    Renderer.init(canvas);
    const getIndex = name => fetch(name + BUILD, { cache: 'no-cache' }).then(r => r.ok ? Assets.unpack(r) : null).then(b => b && JSON.parse(new TextDecoder().decode(b))).catch(() => null);
    const [vm, index, rog, sw, ham, copies] = await Promise.all([LuaVM({ hostCall, locateFile: f => f + BUILD }), getIndex('data/index.json'), getIndex('data/index1.json'), getIndex('data/index2.json'), getIndex('data/index3.json'), getIndex('data/alias.json'), openSaves(), Sound.init()])
      .then(v => v.slice(0, 6));
    indexes = { '': index, 1: rog, 2: sw, 3: ham };
    M = vm;
    Assets.init(canvas.getContext('webgl'), index, copies);
    MapView.init(canvas.getContext('webgl'));
    await loadScripts();
    resizeGame();
    saves.delete('engine_dlc');   // a fresh page opens on the newest expansion's menu; the save slots remember their own
    boot();
    say('');
    window.addEventListener('resize', resizeGame);
    document.addEventListener('visibilitychange', () => { if (document.hidden) call('web_save'); Sound.pause(document.hidden); last = 0; });
    for (const ev of ['touchend', 'mouseup', 'keydown']) window.addEventListener(ev, () => Sound.unlock(), { passive: true });
    window.__ds.call = call;
    window.__ds.memory = () => ({ wasm: Math.round(M.HEAPU8.length / 1048576), textures: Math.round(Assets.textureBytes / 1048576) });
    window.__ds.lua = code => { run(L, code, 'eval'); return log.slice(-40).join(''); };
    requestAnimationFrame(frame);
  }
  start().catch(e => { console.error(e); say('Could not start: ' + e.message); });
})();

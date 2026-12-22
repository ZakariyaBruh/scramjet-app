// Plays the game's sound events with Web Audio, from the table made by build_audio.py.
'use strict';
(() => {
  let ctx = null, master = null, table = null;
  const buses = new Map();
  const loaded = new Map();            // file -> { promise, buffer, bytes, used }
  const playing = new Map();           // "entity|handle" -> loop state
  const shots = new Map();             // event -> how many are sounding
  let bytes = 0, clock = 0;
  const BUDGET = 56 * 1048576;

  function context() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.connect(ctx.destination);
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    }
    return ctx;
  }

  function load(file) {
    let s = loaded.get(file);
    if (!s) {
      s = { used: 0, bytes: 0, buffer: null };
      s.promise = fetch(file).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status)))
        .then(a => new Promise((ok, no) => ctx.decodeAudioData(a, ok, no)))
        .then(b => { s.buffer = b; s.bytes = b.length * b.numberOfChannels * 4; bytes += s.bytes; trim(); return b; })
        .catch(() => null);
      loaded.set(file, s);
    }
    s.used = ++clock;
    return s.promise;
  }
  function trim() {
    if (bytes <= BUDGET) return;
    for (const [file, s] of [...loaded].sort((a, b) => a[1].used - b[1].used)) {
      if (bytes <= BUDGET * 0.75 || s.used === clock) break;
      if (s.buffer) { bytes -= s.bytes; loaded.delete(file); }   // sources keep their own reference
    }
  }

  function pick(def) {
    const waves = table.defs[def];
    let n = Math.random() * waves.reduce((a, w) => a + w[2], 0);
    for (const w of waves) if ((n -= w[2]) <= 0) return w;
    return waves[0];
  }
  const fileFor = w => `data/sound/${table.banks[w[0]]}/${w[1]}.mp3`;

  function level(ev, vol, dist) {
    let g = ev.v * vol;
    let path = '';
    for (const part of ev.bus.split('/')) {
      path = path ? `${path}/${part}` : part;
      if (buses.has(path)) g *= buses.get(path);
    }
    if (ev.far > ev.near && ev.far < 1000) g *= Math.max(0, Math.min(1, (ev.far - dist) / (ev.far - ev.near)));
    return g;
  }

  // start one layer of an event; loops remember their source so they can be stopped
  function layer(ev, inst, gain, loop, state) {
    const [def, , , loops] = inst;
    return load(fileFor(pick(def))).then(buffer => {
      if (!buffer || (state && (state.dead || !state.wanted.has(inst)))) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = loop && !!loops;
      src.connect(gain);
      src.start();
      if (state) state.sources.set(inst, src);
    });
  }

  // which layers should sound, given the event's parameter
  function layers(ev, values) {
    if (!ev.param) return ev.i;
    const [name, lo, hi] = ev.param;
    const at = hi > lo ? ((values[name] ?? lo) - lo) / (hi - lo) : 0;
    const on = ev.i.filter(([, first, span]) => at >= first - 1e-3 && at <= first + span + 1e-3);
    return on.length ? on : ev.i.slice(0, 1);
  }
  function refresh(state) {
    const want = new Set(layers(state.ev, state.values));
    for (const [inst, src] of state.sources) if (!want.has(inst)) { src.stop(ctx.currentTime + 0.3); state.sources.delete(inst); }
    const fresh = [...want].filter(i => !state.wanted.has(i));
    state.wanted = want;
    for (const inst of fresh) layer(state.ev, inst, state.gain, true, state);
  }
  function setGain(state) {
    state.gain.gain.setTargetAtTime(level(state.ev, state.vol, state.dist), ctx.currentTime, 0.08);
  }
  function stop(key) {
    const state = playing.get(key);
    if (!state) return;
    playing.delete(key);
    state.dead = true;
    state.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
    for (const src of state.sources.values()) src.stop(ctx.currentTime + 0.2);
  }

  function event([kind, path, guid, name, value, dist]) {
    if (!context() || !table) return;
    const key = `${guid}|${name}`;
    const v = +value, d = +dist || 0;
    if (kind === 'bus') {
      buses.set(path, v);
      for (const s of playing.values()) setGain(s);
    } else if (kind === 'play') {
      const short = path.replace(/^\//, '').replace(/^dontstarve\//, '');
      const ev = table.events[short];
      if (!ev || !ev.i.length) { window.Sound.unknown.add(path); return; }
      window.Sound.started++;
      if (name) {
        stop(key);
        const gain = ctx.createGain();
        gain.gain.value = level(ev, v, d);
        gain.connect(master);
        const state = { ev, gain, vol: v, dist: d, values: {}, wanted: new Set(), sources: new Map() };
        playing.set(key, state);
        refresh(state);
      } else {
        const g = level(ev, v, d);
        const n = shots.get(short) || 0;
        if (g < 0.01 || n >= 4 || ctx.state !== 'running') return;
        const gain = ctx.createGain();
        gain.gain.value = g;
        gain.connect(master);
        shots.set(short, n + 1);
        setTimeout(() => shots.set(short, shots.get(short) - 1), 250);
        for (const inst of layers(ev, {})) layer(ev, inst, gain, false, null);
      }
    } else {
      const state = playing.get(key);
      if (!state) return;
      if (kind === 'stop') return stop(key);
      if (kind === 'param') { state.values[path] = v; refresh(state); return; }
      if (kind === 'volume') state.vol = v;
      if (kind === 'distance') state.dist = d;
      setGain(state);
    }
  }

  window.Sound = {
    unknown: new Set(),
    started: 0,
    get state() { return ctx ? ctx.state : 'none'; },
    get megabytes() { return Math.round(bytes / 1048576); },
    init: () => fetch('data/sound/events.json').then(r => r.ok ? r.json() : null).then(t => { table = t; }).catch(() => {}),
    event,
    unlock() { if (context() && ctx.state !== 'running') ctx.resume(); },
    pause(hidden) { if (ctx) hidden ? ctx.suspend() : ctx.resume(); },
    stopAll() { if (ctx) for (const key of [...playing.keys()]) stop(key); },
  };
})();

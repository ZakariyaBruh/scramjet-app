import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GameLibrary, basename } from "./unity/library";
import { SceneBuilder, type RootEntry } from "./builder";
import type { SerializedFile } from "./unity/serialized";
import { LightPool } from "./lightpool";
import { PlayMode } from "./game/play";
import { buildWorld, resolveRun } from "./game/world";
import { loadItems } from "./game/items";
import { loadHandArt } from "./game/hands";
import { loadGameText } from "./game/text";
import { loadGameTables, planGamemode, playableGamemodes, type GameTables } from "./game/generation";
import { READ_BUDGET } from "./unity/serialized";

// lowmem.js (loaded before this script) patches WebGL and picks low-memory mode.
interface LowMemState { on: boolean; scale: number; source: string; astc?: boolean; converted?: number; set(v: boolean): void }
const lowmem: LowMemState = (window as unknown as { LowMem?: LowMemState }).LowMem ??
  { on: false, scale: 1, source: "none", set() { /* not loaded */ } };
if (lowmem.on) {
  READ_BUDGET.inMemoryLimit = 32 * 1024 * 1024; // bigger files are read in 8 MB windows
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const logEl = $("log");
const log = (msg: string) => { logEl.textContent = (logEl.textContent + "\n" + msg).trim().split("\n").slice(-30).join("\n"); logEl.scrollTop = 1e9; };

// ---------- renderer ----------
const canvas = $<HTMLCanvasElement>("c");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowmem.on, powerPreference: "high-performance" });
// Low-memory mode draws at 75% of the page size; otherwise cap at 2x.
renderer.setPixelRatio(lowmem.on ? lowmem.scale : Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0c0e);
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 5000);
camera.position.set(6, 4, 8);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
const hemi = new THREE.HemisphereLight(0xdfe6ff, 0x30281c, 2);
const headlamp = new THREE.PointLight(0xfff1d6, 2 * 30, 0, 1.2);
const lightPool = new LightPool(8);
scene.add(hemi, camera, lightPool.group);
camera.add(headlamp);

// With lowmem on an ASTC-only GPU (iPads), "s3tc" is lowmem's DXT->ASTC conversion.
// ?soft=1 decodes every block format in software, as on a GPU without them (for testing).
const soft = /[?&]soft=1/.test(location.search);
const caps = {
  s3tc: !soft && !!renderer.extensions.get("WEBGL_compressed_texture_s3tc"),
  bptc: !soft && !!renderer.extensions.get("EXT_texture_compression_bptc"),
  lowmem: lowmem.on,
};

// ---------- low-memory switch ----------
{
  const box = $<HTMLInputElement>("lowmem");
  box.checked = lowmem.on;
  const how = lowmem.source === "device" ? "picked for this device" : lowmem.source === "address" ? "set by the address" :
    lowmem.source === "saved" ? "your saved choice" : "lowmem.js not loaded";
  $("lowmemNote").textContent = lowmem.on
    ? `On (${how}): 75% resolution, textures capped at 1024 px${lowmem.astc ? ", DXT converted to ASTC" : ""}.`
    : `Off (${how}).`;
  box.addEventListener("change", () => lowmem.set(box.checked));
  if (lowmem.on) $<HTMLInputElement>("levelCount").value = "3";
}

/** Free a built scene's GPU memory and start the next build from empty caches. */
async function release(group: THREE.Object3D | undefined) {
  if (!group) return;
  scene.remove(group);
  const textures = new Set<THREE.Texture>();
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of [o.material].flat() as THREE.MeshLambertMaterial[]) {
      for (const t of [m.map, m.lightMap, m.emissiveMap]) if (t) textures.add(t);
      m.dispose();
    }
  });
  textures.forEach((t) => t.dispose());
  if (lib) {
    builder = new SceneBuilder(lib, caps);
    await lib.trim();
  }
}

/** Scale baked light with the brightness slider. */
function applyExposure(group: THREE.Object3D | undefined) {
  const v = Number($<HTMLInputElement>("bright").value) / 2;
  group?.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.MeshBasicMaterial[]) if (m.userData.baked) m.lightMapIntensity = Math.PI * v;
  });
}

function resize() {
  const { clientWidth: w, clientHeight: h } = canvas.parentElement!;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas.parentElement!);

// WASD/QE fly: moves camera and orbit target together.
const keys = new Set<string>();
addEventListener("keydown", (e) => { if (!(e.target instanceof HTMLInputElement)) keys.add(e.key.toLowerCase()); });
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => keys.clear());
let flySpeed = 5;
const clock = new THREE.Timer();
renderer.setAnimationLoop(() => {
  clock.update(); const dt = Math.min(clock.getDelta(), 0.1);
  if (play) {
    play.update(dt);
    lightPool.update(camera.position, performance.now());
    renderer.render(scene, camera);
    return;
  }
  lightPool.update(controls.target, performance.now());
  const move = new THREE.Vector3();
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
  const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
  if (keys.has("w")) move.add(fwd);
  if (keys.has("s")) move.sub(fwd);
  if (keys.has("d")) move.add(right);
  if (keys.has("a")) move.sub(right);
  if (keys.has("e")) move.y += 1;
  if (keys.has("q")) move.y -= 1;
  if (move.lengthSq()) {
    move.normalize().multiplyScalar(flySpeed * dt * (keys.has("shift") ? 4 : 1));
    camera.position.add(move);
    controls.target.add(move);
  }
  controls.update();
  renderer.render(scene, camera);
  const info = renderer.info.render;
  statsEl.textContent = current ? `${current.label} · ${info.calls} draws · ${(info.triangles / 1000).toFixed(0)}k tris` : "";
});

// Double-click to focus on what's under the cursor.
const ray = new THREE.Raycaster();
canvas.addEventListener("dblclick", (e) => {
  if (!current) return;
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const hit = ray.intersectObject(current.group, true).find((h) => h.object.visible);
  if (!hit) return;
  const delta = hit.point.clone().sub(controls.target);
  controls.target.copy(hit.point);
  camera.position.add(delta.multiplyScalar(0.6));
  log(`focus: ${hit.object.name}`);
});

// ---------- view options ----------
const statsEl = $("stats");
$<HTMLInputElement>("bright").addEventListener("input", (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  hemi.intensity = v;
  headlamp.intensity = v * 30;
  lightPool.brightness = v / 2;
  applyExposure(current?.group);
  applyExposure(playWorld);
});
$<HTMLInputElement>("wire").addEventListener("change", (e) => {
  const on = (e.target as HTMLInputElement).checked;
  current?.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat()) (m as THREE.MeshLambertMaterial).wireframe = on;
  });
});
$<HTMLInputElement>("hidden").addEventListener("change", (e) => {
  const show = (e.target as HTMLInputElement).checked;
  current?.group.traverse((o) => {
    if (o.userData.inactive === undefined) o.userData.inactive = !o.visible;
    o.visible = show || !o.userData.inactive;
  });
});
$("togglePanel").addEventListener("click", () => $("panel").classList.toggle("collapsed"));

// ---------- loading ----------
let lib: GameLibrary | undefined;
let builder: SceneBuilder | undefined;
let current: { group: THREE.Group; label: string } | undefined;
let busy = false;

async function useFiles(list: FileList | null) {
  if (!list || list.length === 0) return;
  const files = [...list].filter((f) => !basename(f.name).startsWith("."));
  lib = new GameLibrary(files.map((f) => ({ name: f.name, blob: f })));
  builder = new SceneBuilder(lib, caps);
  const scenes = lib.sceneNames();
  if (scenes.length === 0 && lib.assetFileNames().length === 0) {
    log("No Unity scene or asset files found in that selection. Pick the White Knuckle_Data folder.");
    return;
  }
  log(`Loaded ${files.length} files. GPU textures: DXT ${caps.s3tc ? (lowmem.astc ? "via ASTC" : "yes") : "no (software)"}, ` +
    `BC6H/BC7 ${caps.bptc ? "yes" : "software"}. Low-memory mode ${lowmem.on ? "on" : "off"}.`);
  for (const need of ["sharedassets2.assets", "sharedassets2.assets.ress"]) {
    if (!lib.has(need)) log(`Note: ${need} not selected; objects that use it won't appear.`);
  }

  const labels = await sceneLabels(lib);
  const ul = $("scenes");
  ul.replaceChildren();
  scenes.forEach((name, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<span></span><small>${name}</small>`;
    li.querySelector("span")!.textContent = labels[i] ?? name;
    li.addEventListener("click", () => loadScene(name, labels[i] ?? name, li));
    ul.append(li);
  });

  const sel = $<HTMLSelectElement>("assetFile");
  sel.replaceChildren(...lib.assetFileNames().map((n) => new Option(n, n)));
  if (lib.has("sharedassets2.assets")) sel.value = "sharedassets2.assets";

  $("pick").hidden = true;
  $("browse").hidden = false;
  $("view").hidden = false;
  $("playBox").hidden = false;
  void fillModes();
}

async function sceneLabels(lib: GameLibrary): Promise<string[]> {
  try {
    const ggm = await lib.open("globalgamemanagers");
    const info = ggm && [...ggm.objectsOfClass(141)][0];
    const bs = info && (await ggm.read(info.pathID));
    return (bs?.scenes ?? bs?.m_Scenes ?? []).map((p: string) => p.split("/").pop()!.replace(/\.unity$/, ""));
  } catch (e) {
    console.warn("build settings", e);
    return [];
  }
}

function setActive(li: HTMLElement) {
  document.querySelectorAll(".list li.active").forEach((n) => n.classList.remove("active"));
  li.classList.add("active");
}

async function show(file: SerializedFile, label: string, root?: bigint) {
  if (!builder || busy) return;
  busy = true;
  const t0 = performance.now();
  try {
    log(`Building ${label}…`);
    await release(current?.group);
    current = undefined;
    const { group, stats, lights } = await builder!.build(file, root, log);
    applyExposure(group);
    lightPool.adopt(lights);
    current = { group, label };
    scene.add(group);
    if ($<HTMLInputElement>("hidden").checked) $("hidden").dispatchEvent(new Event("change"));
    frame(group);
    log(`${label}: ${stats.objects} objects, ${stats.renderers} meshes drawn` +
      (stats.missingMeshes ? `, ${stats.missingMeshes} meshes unavailable` : "") +
      (stats.lightmapped ? `, ${stats.lightmapped} with baked light` : "") +
      ` (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (e) {
    log(`Failed: ${(e as Error).message}`);
    console.error(e);
  } finally {
    busy = false;
  }
}

function frame(group: THREE.Object3D) {
  // Frame the bulk of the geometry: ignore outliers like sky domes and fog planes
  // by taking the 10th–90th percentile of mesh centres on each axis.
  group.updateMatrixWorld(true);
  const centres: THREE.Vector3[] = [];
  group.traverseVisible((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    centres.push(o.geometry.boundingSphere!.center.clone().applyMatrix4(o.matrixWorld));
  });
  if (centres.length === 0) return;
  const pct = (axis: "x" | "y" | "z", q: number) => {
    const v = centres.map((c) => c[axis]).sort((a, b) => a - b);
    return v[Math.min(v.length - 1, Math.floor(q * v.length))];
  };
  const box = new THREE.Box3(
    new THREE.Vector3(pct("x", 0.1), pct("y", 0.1), pct("z", 0.1)),
    new THREE.Vector3(pct("x", 0.9), pct("y", 0.9), pct("z", 0.9)),
  );
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const r = Math.max(sphere.radius, 1.5);
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).add(new THREE.Vector3(0.6, 0.45, 0.8).normalize().multiplyScalar(r * 2.4));
  camera.near = Math.max(r / 2000, 0.01);
  camera.far = Math.max(r * 60, 2000);
  camera.updateProjectionMatrix();
  flySpeed = Math.max(r / 8, 2);
}

async function loadScene(name: string, label: string, li: HTMLElement) {
  const file = await lib!.open(name);
  if (!file) return;
  setActive(li);
  await show(file, label);
}

let roots: RootEntry[] = [];
$("listPrefabs").addEventListener("click", async () => {
  if (!lib || !builder) return;
  const name = $<HTMLSelectElement>("assetFile").value;
  const btn = $<HTMLButtonElement>("listPrefabs");
  btn.disabled = true;
  try {
    const file = await lib.open(name);
    if (!file) return;
    log(`Scanning ${name}…`);
    roots = await builder.listRoots(file, (d, t) => log(`  ${d}/${t} transforms`));
    log(`${roots.length} prefabs in ${name}`);
    renderPrefabs(file);
  } catch (e) {
    log(`Failed: ${(e as Error).message}`);
  } finally {
    btn.disabled = false;
  }
});

function renderPrefabs(file: SerializedFile) {
  const filter = $<HTMLInputElement>("filter");
  filter.hidden = false;
  const draw = () => {
    const q = filter.value.toLowerCase();
    const ul = $("prefabs");
    const shown = roots.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 400);
    ul.replaceChildren(...shown.map((r) => {
      const li = document.createElement("li");
      li.innerHTML = `<span></span><small>${r.children || ""}</small>`;
      li.querySelector("span")!.textContent = r.name;
      li.addEventListener("click", () => { setActive(li); show(file, r.name, r.transformID); });
      return li;
    }));
  };
  filter.oninput = draw;
  draw();
}

$<HTMLInputElement>("folder").addEventListener("change", (e) => useFiles((e.target as HTMLInputElement).files));
$<HTMLInputElement>("files").addEventListener("change", (e) => useFiles((e.target as HTMLInputElement).files));
log("Waiting for game files.");

// ---------- play mode ----------
let play: PlayMode | undefined;
let viewerLighting: { hemi: number; lamp: number } | undefined;
let playWorld: THREE.Group | undefined;

let tables: GameTables | undefined;

/** List the game's own modes (from its M_Gamemode assets) for the climb. */
async function fillModes() {
  tables = undefined;
  $("playSetup").hidden = true;
  $("playPrep").hidden = false;
  const file = lib?.has("sharedassets2.assets") ? await lib.open("sharedassets2.assets") : undefined;
  if (!file || !builder) { $("playPrep").textContent = "Needs sharedassets2.assets."; return; }
  try {
    const b = builder;
    tables = await loadGameTables(file, (p) => b.scriptName(file, p));
  } catch (e) {
    $("playPrep").textContent = `Could not read the game's modes: ${(e as Error).message}`;
    return;
  }
  const modes = playableGamemodes(tables);
  const rank = (m: { m_Name: string; isEndless: number; modeType: number }) =>
    m.m_Name === "GM_Campaign" ? 0 : m.m_Name === "GM_Tutorial" ? 1 : m.m_Name === "GM_Training_Sector" ? 2 : m.isEndless ? 3 : 4;
  modes.sort((a, b) => rank(a) - rank(b) || a.gamemodeName.trim().localeCompare(b.gamemodeName.trim()));
  const sel = $<HTMLSelectElement>("mode");
  const groups = ["Campaign", "Training", "Training", "Endless", "Challenges"];
  const optgroups = new Map<string, HTMLOptGroupElement>();
  sel.replaceChildren();
  for (const m of modes) {
    const g = groups[rank(m)];
    if (!optgroups.has(g)) { const og = document.createElement("optgroup"); og.label = g; optgroups.set(g, og); sel.append(og); }
    optgroups.get(g)!.append(new Option(m.gamemodeName.trim(), String(m.__pathID)));
  }
  $("playSetup").hidden = modes.length === 0;
  $("playPrep").hidden = modes.length > 0;
  if (!modes.length) $("playPrep").textContent = "No game modes found.";
}

$("startPlay").addEventListener("click", async () => {
  if (!lib || !builder || busy) return;
  const file = await lib.open("sharedassets2.assets");
  if (!file) return;
  const mode = tables?.gamemodes.get(BigInt($<HTMLSelectElement>("mode").value || "0"));
  if (!tables || !mode) return;
  const count = Number($<HTMLInputElement>("levelCount").value) || 6;
  const seed = Number($<HTMLInputElement>("seed").value) || Math.floor(Math.random() * 1e9);
  const plan = await resolveRun(file, planGamemode(tables, mode, count, seed), seed);
  if (!plan.length) { log("That mode has no levels in these files."); return; }
  busy = true;
  const btn = $<HTMLButtonElement>("startPlay");
  btn.disabled = true;
  try {
    log(`${mode.gamemodeName.trim()}: ${plan.map((p) => p.name + (p.flipped ? " (mirrored)" : "")).join(" → ")}`);
    await release(current?.group);
    current = undefined;
    await release(playWorld);
    playWorld = undefined;
    const world = await buildWorld(builder!, file, plan, log);
    playWorld = world.group;
    applyExposure(playWorld);
    scene.add(world.group);
    lightPool.adopt(world.lights);
    controls.enabled = false;
    viewerLighting = { hemi: hemi.intensity, lamp: headlamp.intensity };
    // The game's levels are mostly lit by their baked lightmaps; keep only a dim
    // fill and a short-range lamp so unbaked pieces stay readable.
    hemi.intensity = 0.25;
    headlamp.intensity = 2.5;
    headlamp.distance = 12;
    headlamp.decay = 1.5;
    lightPool.brightness = 1;
    const art = await loadHandArt(builder!, file).catch(() => undefined);
    if (!art) log("Hand sprites not found (needs resources.assets); using markers.");
    const text = await loadGameText(lib!).catch(() => undefined);
    const res = await lib!.open("resources.assets").catch(() => undefined);
    const items = await loadItems(builder!, file, world, res ? [file, res] : [file]).catch((e) => {
      log(`Items not loaded: ${(e as Error).message}`);
      return [];
    });
    if (items.length) log(`${items.length} items in these levels.`);
    play = new PlayMode(world, camera, canvas, canvas.parentElement!, scene, { onExit: stopPlay, art, text, mode, items });
    log(`Climb started (seed ${seed}). ${play.collision.handholdCount} handhold triangles.`);
    $("panel").classList.add("collapsed");
  } catch (e) {
    log(`Failed: ${(e as Error).message}`);
    console.error(e);
  } finally {
    busy = false;
    btn.disabled = false;
  }
});

function stopPlay() {
  play?.dispose();
  play = undefined;
  void release(playWorld);
  playWorld = undefined;
  scene.fog = null;
  controls.enabled = true;
  headlamp.distance = 0;
  headlamp.decay = 1.2;
  if (viewerLighting) { hemi.intensity = viewerLighting.hemi; headlamp.intensity = viewerLighting.lamp; }
  camera.fov = 70;
  camera.updateProjectionMatrix();
  $("panel").classList.remove("collapsed");
  log("Left the climb.");
}

// Dev hook for automated checks.
(window as unknown as { __wk: unknown }).__wk = { get play() { return play; }, camera };

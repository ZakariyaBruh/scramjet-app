// Chains level prefabs end to end: each level's entrance is placed on the previous
// level's exit, matching how the game assembles a run at load time.

import * as THREE from "three";
import { SceneBuilder, readLevelMarkers, type ColliderInfo, type RootEntry, type ScriptInfo } from "../builder";
import type { SerializedFile } from "../unity/serialized";
import { Rng, readScript, spawnChance, type PlannedLevel } from "./generation";

export interface PlacedLevel {
  name: string;
  root: THREE.Object3D;
  entrance: THREE.Object3D;
  exit: THREE.Object3D;
  flipped: boolean;
  info?: PlannedLevel;
  showIntro: boolean;
  intro: string;
  /** M_Level.saveName: set on save points (safe rooms). */
  saveName: string;
  /** Every script on the level's objects (items, spawners, denizens...). */
  scripts: ScriptInfo[];
}

export interface World {
  group: THREE.Group;
  levels: PlacedLevel[];
  colliders: ColliderInfo[];
  lights: THREE.Light[];
}

/** Level roots (prefabs with an M_Level script), grouped by region prefix like "M1_Silos". */
export function levelRegions(roots: RootEntry[]): Map<string, RootEntry[]> {
  const out = new Map<string, RootEntry[]>();
  for (const r of roots) {
    if (!r.scripts?.includes("M_Level")) continue;
    const region = r.name.split("_").slice(0, 2).join("_");
    if (!out.has(region)) out.set(region, []);
    out.get(region)!.push(r);
  }
  return out;
}

/** One level of a run, ready to build. */
export interface RunLevel {
  name: string;
  transformID: bigint;
  flipped: boolean;
  /** Transforms shown only when not mirrored / only when mirrored (M_Level flip lists). */
  positive: bigint[];
  negative: bigint[];
  info?: PlannedLevel;
  /** M_Level.showIntroText / introText. */
  showIntro: boolean;
  intro: string;
  /** M_Level.saveName: set on save points (safe rooms). */
  saveName: string;
  /** Seed for this level's UT_SpawnChance rolls. */
  spawnSeed: number;
}

/**
 * Turn a planned level list into prefabs to build. Like WorldLoader, every level
 * after the first is mirrored on X half of the time if its M_Level allows it.
 */
export async function resolveRun(file: SerializedFile, plan: PlannedLevel[], seed: number): Promise<RunLevel[]> {
  const rng = new Rng(seed ^ 0x5f3759df);
  const out: RunLevel[] = [];
  for (const info of plan) {
    const ptr = info.ref.level;
    if (ptr.m_FileID !== 0) continue;
    const mb = await file.read(ptr.m_PathID, false);
    const go = mb && (await file.read(mb.m_GameObject.m_PathID, false));
    const transformID: bigint | undefined = go?.m_Component?.[0]?.component?.m_PathID;
    if (!transformID) continue;
    const lv = readScript(mb, "M_Level");
    const ids = (l: { m_PathID: bigint }[] | undefined) => (l ?? []).map((p) => p.m_PathID).filter((x) => x !== 0n);
    const flipped = out.length > 0 && rng.nextF() > 0.5 && !!lv?.canFlip;
    out.push({ name: go.m_Name, transformID, flipped, positive: ids(lv?.positiveFlipList), negative: ids(lv?.negativeFlipList), info,
      showIntro: !!lv?.showIntroText, intro: lv?.introText ?? "", saveName: lv?.saveName ?? "", spawnSeed: Math.floor(rng.nextF() * 2 ** 31) });
  }
  return out;
}

/** Transform.rotation in Unity ignores scale; compose local rotations the same way. */
function unityWorldRotation(o: THREE.Object3D, stop: THREE.Object3D | null): THREE.Quaternion {
  const q = new THREE.Quaternion();
  for (let n: THREE.Object3D | null = o; n && n !== stop; n = n.parent) q.premultiply(n.quaternion);
  return q;
}

function setActive(node: THREE.Object3D | undefined, active: boolean) {
  if (!node) return;
  node.visible = active;
  node.userData.inactive = !active;
}

/**
 * UT_SpawnChance: on Start, each object with one stays with its spawn chance and is
 * disabled otherwise (items, props and level variations).
 */
function rollSpawnChances(scripts: ScriptInfo[], seed: number) {
  const rng = new Rng(seed);
  for (const s of scripts) {
    if (s.className !== "UT_SpawnChance") continue;
    const sc = readScript(s.mb, "UT_SpawnChance");
    if (!sc?.checkOnStart) continue;
    const roll = rng.nextF();
    if (!(spawnChance(sc.spawnSettings) > roll)) setActive(s.node, false);
  }
}

export async function buildWorld(
  builder: SceneBuilder, file: SerializedFile, plan: RunLevel[], onProgress?: (msg: string) => void,
): Promise<World> {
  const group = new THREE.Group();
  group.name = "world";
  const levels: PlacedLevel[] = [];
  const colliders: ColliderInfo[] = [];
  const lights: THREE.Light[] = [];

  for (const [i, entry] of plan.entries()) {
    onProgress?.(`Building ${i + 1}/${plan.length}: ${entry.name}`);
    const res = await builder.build(file, entry.transformID);
    const root = res.nodes.get(entry.transformID)!;
    const ml = res.scripts.find((s) => s.className === "M_Level" && s.node === root)
      ?? res.scripts.find((s) => s.className === "M_Level");
    const markers = ml && readLevelMarkers(ml.mb);
    const entrance = (markers && res.nodes.get(markers.entrance)) || root;
    const exit = (markers && res.nodes.get(markers.exit)) || root;

    // Instantiate at the origin with no rotation, like the game does.
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    if (entry.flipped) root.scale.set(-1, 1, 1);
    for (const id of entry.positive) setActive(res.nodes.get(id), !entry.flipped);
    for (const id of entry.negative) setActive(res.nodes.get(id), entry.flipped);
    rollSpawnChances(res.scripts, entry.spawnSeed);
    group.add(res.group);
    res.group.updateMatrixWorld(true);

    const prev = levels[levels.length - 1];
    if (prev) {
      const exitPos = prev.exit.getWorldPosition(new THREE.Vector3());
      const exitRot = unityWorldRotation(prev.exit, null);
      const entRot = unityWorldRotation(entrance, null);
      const q = exitRot.multiply(entRot.invert());
      root.quaternion.premultiply(q);
      root.updateMatrixWorld(true);
      const entPos = entrance.getWorldPosition(new THREE.Vector3());
      root.position.add(exitPos.sub(entPos));
      res.group.updateMatrixWorld(true);
    }

    levels.push({ name: entry.name, root, entrance, exit, flipped: entry.flipped, info: entry.info, showIntro: entry.showIntro, intro: entry.intro, saveName: entry.saveName, scripts: res.scripts });
    colliders.push(...res.colliders);
    lights.push(...res.lights);
  }
  group.updateMatrixWorld(true);
  return { group, levels, colliders, lights };
}

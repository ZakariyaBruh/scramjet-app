// Chains level prefabs end to end: each level's entrance is placed on the previous
// level's exit, matching how the game assembles a run at load time.

import * as THREE from "three";
import { SceneBuilder, readLevelMarkers, type ColliderInfo, type RootEntry } from "../builder";
import type { SerializedFile } from "../unity/serialized";

export interface PlacedLevel {
  name: string;
  root: THREE.Object3D;
  entrance: THREE.Object3D;
  exit: THREE.Object3D;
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

/** Pick an order for a run through a region: intro first, endings last, the rest shuffled. */
export function planRun(levels: RootEntry[], count: number, seed: number): RootEntry[] {
  let s = seed >>> 0 || 1;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const intro = levels.filter((l) => /intro|start/i.test(l.name));
  const end = levels.filter((l) => /ending|outro|exit|end_/i.test(l.name) && !intro.includes(l));
  const mid = levels.filter((l) => !intro.includes(l) && !end.includes(l));
  for (let i = mid.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [mid[i], mid[j]] = [mid[j], mid[i]]; }
  const plan = [...intro.slice(0, 1), ...mid].slice(0, Math.max(1, count - (end.length ? 1 : 0)));
  if (end.length && plan.length < levels.length) plan.push(end[0]);
  return plan.slice(0, count);
}

export async function buildWorld(
  builder: SceneBuilder, file: SerializedFile, plan: RootEntry[], onProgress?: (msg: string) => void,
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
    group.add(res.group);
    res.group.updateMatrixWorld(true);

    const prev = levels[levels.length - 1];
    if (prev) {
      const exitPos = prev.exit.getWorldPosition(new THREE.Vector3());
      const exitRot = prev.exit.getWorldQuaternion(new THREE.Quaternion());
      const entRot = entrance.getWorldQuaternion(new THREE.Quaternion());
      const q = exitRot.multiply(entRot.invert());
      root.quaternion.premultiply(q);
      root.updateMatrixWorld(true);
      const entPos = entrance.getWorldPosition(new THREE.Vector3());
      root.position.add(exitPos.sub(entPos));
      res.group.updateMatrixWorld(true);
    }

    levels.push({ name: entry.name, root, entrance, exit });
    colliders.push(...res.colliders);
    lights.push(...res.lights);
  }
  group.updateMatrixWorld(true);
  return { group, levels, colliders, lights };
}

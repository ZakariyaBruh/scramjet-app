// Items lying in the levels (Item_Object), read from the player's files: what
// each one is called, the sprite the hand shows while holding it (its
// Item_Hands_* prefab), and what using it does, from that prefab's HandItem
// script values (pitons, hammers, rebar, food). Roaches are counted on pickup.

import * as THREE from "three";
import { activeInHierarchy, type SceneBuilder } from "../builder";
import type { SerializedFile } from "../unity/serialized";
import { readScript } from "./generation";
import { readSprite, type SpriteCell } from "./hands";
import type { World } from "./world";

/** CL_Handhold values of a placed piton. */
export interface HoldData { secure: boolean; secureAmount: number; secureMoveMax: number; strainRate: number; canHammer: boolean }

export type ItemUse =
  /** HandItem_Piton: drive a piton handhold into the surface you look at. */
  | { kind: "piton"; model?: THREE.Object3D; hold: HoldData; placeDistance: number; placeOffset: number }
  /** HandItem_Food: heal and restore grip. */
  | { kind: "food"; heal: number; grip: number }
  /** HandItem_Melee: swing; hammers loose pitons in. */
  | { kind: "hammer"; amount: number; range: number; cooldown: number }
  /** HandItem_Shoot (rebar): throw it into a wall to make a handhold. */
  | { kind: "throw"; speed: number; whileHanging: boolean }
  /** Anything else: you can carry it. */
  | { kind: "hold" };

export interface ItemDef { name: string; roach: boolean; use: ItemUse; sprite?: SpriteCell; pouchable: boolean; pocketable: boolean }

export interface WorldItem { node: THREE.Object3D; def: ItemDef; box: THREE.Box3; taken: boolean }

type Ptr = { m_FileID: number; m_PathID: bigint } | undefined;

export async function loadItems(
  builder: SceneBuilder, file: SerializedFile, world: World, spriteFiles: SerializedFile[],
): Promise<WorldItem[]> {
  // Sprite names -> objects, for the Item_Hands_* art.
  const spriteIndex = new Map<string, { file: SerializedFile; pathID: bigint }>();
  for (const f of spriteFiles) {
    for (const info of f.objectsOfClass(213)) {
      const s = await f.read(info.pathID, false).catch(() => undefined);
      if (s?.m_Name && !spriteIndex.has(s.m_Name)) spriteIndex.set(s.m_Name, { file: f, pathID: info.pathID });
    }
  }
  const defs = new Map<string, Promise<ItemDef>>();
  const out: WorldItem[] = [];
  for (const lv of world.levels) {
    for (const sc of lv.scripts) {
      if (sc.className !== "Item_Object" || sc.file !== file || !activeInHierarchy(sc.node)) continue;
      const io = readScript(sc.mb, "Item_Object");
      const data = io?.itemData;
      if (!data || !io.canPickup) continue;
      const hand: Ptr = data.handItemAsset;
      const key = `${data.used}:${data.itemName}:${hand?.m_PathID ?? ""}:${data.normalSprite?.m_PathID ?? ""}`;
      if (!defs.has(key)) defs.set(key, describe(builder, file, data, spriteIndex));
      const def = await defs.get(key)!;
      sc.node.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(sc.node);
      if (box.isEmpty()) box.setFromCenterAndSize(sc.node.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0.3, 0.3, 0.3));
      out.push({ node: sc.node, def, box, taken: false });
    }
  }
  return out;
}

async function describe(
  builder: SceneBuilder, file: SerializedFile, data: Record<string, any>,
  spriteIndex: Map<string, { file: SerializedFile; pathID: bigint }>,
): Promise<ItemDef> {
  const tags: string[] = data.itemTags ?? [];
  const def: ItemDef = {
    name: data.itemName || "Item", roach: data.interactType === 1 || tags.includes("roach"), use: { kind: "hold" },
    pouchable: data.pouchable !== false, pocketable: data.pocketable !== false,
  };
  const hand: Ptr = data.handItemAsset;
  let go = hand && hand.m_FileID === 0 && hand.m_PathID !== 0n ? await file.read(hand.m_PathID, false).catch(() => undefined) : undefined;
  if (go?.m_GameObject) go = await file.read(go.m_GameObject.m_PathID, false).catch(() => undefined);
  if (go?.m_Component) {
    // The sprite the hand shows: named after the hand prefab.
    for (const name of [go.m_Name, `${go.m_Name}_0`]) {
      const at = spriteIndex.get(name);
      if (at && (def.sprite = await readSprite(builder, at.file, at.pathID))) break;
    }
    for (const c of go.m_Component) {
      const mb = await file.read(c.component.m_PathID, false).catch(() => undefined);
      if (!mb?.m_Script) continue;
      const cls = await builder.scriptName(file, mb.m_Script);
      if (!cls.startsWith("HandItem")) continue;
      const h = readScript(mb, cls);
      if (!h) continue;
      if (data.used) break; // an eaten can, a spent piton
      if (cls === "HandItem_Piton") def.use = await piton(builder, file, h);
      else if (cls === "HandItem_Food") def.use = { kind: "food", heal: h.healAmount, grip: h.gripAmountAdded };
      else if (cls === "HandItem_Melee") def.use = { kind: "hammer", amount: h.hammerAmount, range: h.range, cooldown: h.multiSwingTime || 0.8 };
      else if (cls === "HandItem_Shoot" && tags.includes("rebar")) def.use = { kind: "throw", speed: h.shootSpeed, whileHanging: !!h.canUseWhileHanging };
      break;
    }
  }
  const icon: Ptr = data.normalSprite;
  if (!def.sprite && icon && icon.m_FileID === 0 && icon.m_PathID !== 0n) def.sprite = await readSprite(builder, file, icon.m_PathID);
  return def;
}

async function piton(builder: SceneBuilder, file: SerializedFile, h: Record<string, any>): Promise<ItemUse> {
  const use: ItemUse = {
    kind: "piton", placeDistance: h.placeDistance, placeOffset: h.placeOffset,
    hold: { secure: false, secureAmount: 0.05, secureMoveMax: 0.4, strainRate: 1, canHammer: true },
  };
  const ptr: Ptr = h.pitonWorldObject;
  const go = ptr && ptr.m_FileID === 0 ? await file.read(ptr.m_PathID, false).catch(() => undefined) : undefined;
  const tid: bigint | undefined = go?.m_Component?.[0]?.component?.m_PathID;
  if (!tid) return use;
  const res = await builder.build(file, tid);
  // Instantiate puts the prefab root at the spawn point: drop its stored placement.
  const root = res.nodes.get(tid);
  root?.position.set(0, 0, 0);
  root?.quaternion.identity();
  use.model = res.group;
  const hh = res.scripts.find((s) => s.className === "CL_Handhold");
  const d = hh && readScript(hh.mb, "CL_Handhold");
  if (d) use.hold = { secure: !!d.secure, secureAmount: d.secureAmount, secureMoveMax: d.secureMoveMax, strainRate: d.strainRate, canHammer: !!d.canHammer };
  return use;
}

/** True if `o` is an item's node or inside one (their colliders are not world geometry). */
export function insideItem(o: THREE.Object3D | null, items: Set<THREE.Object3D>) {
  for (; o; o = o.parent) if (items.has(o)) return true;
  return false;
}

// The game's run generation: game modes list regions, regions pick subregions,
// subregions pick levels. This reads the game's own tables (M_Gamemode, M_Region,
// M_Subregion assets in sharedassets2) and follows the same rules the game uses
// to choose the level order, so runs only contain curated levels.

import { BinaryReader } from "../unity/binary";
import type { SerializedFile } from "../unity/serialized";
import { readTypeTree, type TTNode, type UObj } from "../unity/typetree";
import layouts from "../unity/scripttrees.json";

const SCRIPTS = (layouts as unknown as { scripts: Record<string, TTNode[]> }).scripts;

/** Read a MonoBehaviour's own fields with a layout from scripttrees.json. */
export function readScript(mb: UObj, className: string): UObj | undefined {
  const fields = SCRIPTS[className];
  const src: BinaryReader | undefined = mb?.__script;
  if (!fields || !src) return undefined;
  const r = new BinaryReader(src.bytes, true, 0);
  r.pos = src.pos;
  const out: UObj = { m_Name: mb.m_Name, __pathID: mb.__pathID };
  try {
    for (const f of fields) out[f[1]] = readTypeTree(r, f);
  } catch {
    return undefined;
  }
  return out;
}

export interface Spawn {
  spawnChance: number; chanceMultiplier: number;
  useDifficulty: number; difficultyMin: number; difficultyMax: number;
  useFlags: number; flagWhitelist?: string[]; flagBlacklist?: string[];
  useHardMode: number; hardModeOnly: number;
  useAscent: number; ascentSpawnModifier?: { m_Curve: { time: number; value: number }[] };
}

export interface LevelRef {
  id: string;
  length: number;
  level: { m_FileID: number; m_PathID: bigint };
  spawnSettings: Spawn;
}

export interface Subregion {
  __pathID: bigint; m_Name: string;
  subregionName: string; showIntroText: number; introText: string;
  subregionOrder: number; subregionGroupOrderString: string;
  levelGroups: { name: string; levelReferences: LevelRef[]; length: number; endSubregion: number }[];
  startLevelReferences: LevelRef[]; endLevelReferences: LevelRef[];
  useLevelCount: number; subregionMinLength: number; subregionMaxLength: number; subregionHeight: number;
  spawnSettings: Spawn; flagWhitelist: string[]; flagBlacklist: string[]; guaranteeIfNotVisited: number;
}

export interface FXData { [k: string]: UObj }

export interface Region {
  __pathID: bigint; m_Name: string;
  regionName: string; introText: string;
  useRegionHeight: number; regionHeight: number; regionOrder: number;
  maxSubregionCount: number; forceStartLevel: number;
  startLevelReferences: LevelRef[];
  subregionGroups: { name: string; subregions: { m_PathID: bigint }[] }[];
  useCustomFXSettings: number; fxData: FXData;
  fogColor: { r: number; g: number; b: number; a: number }; ditherLevels: number;
  transitionLevels: {
    name: string; fromRegion: string; transitionRegion: { m_PathID: bigint };
    transitionSubRegion: { m_PathID: bigint }; useAllLevels: number; levelReferences: LevelRef[];
  }[];
}

export interface Gamemode {
  __pathID: bigint; m_Name: string;
  gamemodeName: string; modeType: number; introText: string; modeDescription: string;
  isEndless: number; modeTags: string[];
  playlistLevelAssets: LevelRef[]; regions: { m_PathID: bigint }[]; levelsToGenerate: number;
  capsuleArt: { m_FileID: number; m_PathID: bigint }; screenArt: { m_FileID: number; m_PathID: bigint };
  gamemodeColor: { r: number; g: number; b: number; a: number };
  hiddenUntilUnlocked: number; devOnly: number;
}

export interface GameTables {
  gamemodes: Map<bigint, Gamemode>;
  regions: Map<bigint, Region>;
  subregions: Map<bigint, Subregion>;
}

/**
 * Find the game's run tables. They are standalone MonoBehaviour assets (no game
 * object), so only those are looked at: their script is resolved once per script.
 */
export async function loadGameTables(
  file: SerializedFile, scriptName: (ptr: { m_FileID: number; m_PathID: bigint }) => Promise<string>,
): Promise<GameTables> {
  const tables: GameTables = { gamemodes: new Map(), regions: new Map(), subregions: new Map() };
  const names = new Map<string, Promise<string>>();
  for (const info of file.objectsOfClass(114)) {
    const head = await file.head(info.pathID, 32);
    if (!head || head.length < 32) continue;
    const v = new DataView(head.buffer, head.byteOffset, head.byteLength);
    if (v.getInt32(0, true) !== 0 || v.getBigInt64(4, true) !== 0n) continue; // has a game object
    const ptr = { m_FileID: v.getInt32(16, true), m_PathID: v.getBigInt64(20, true) };
    const key = `${ptr.m_FileID}:${ptr.m_PathID}`;
    if (!names.has(key)) names.set(key, scriptName(ptr).catch(() => ""));
    const cls = await names.get(key)!;
    if (cls !== "M_Gamemode" && cls !== "M_Region" && cls !== "M_Subregion") continue;
    const mb = await file.read(info.pathID, false);
    const data = readScript(mb, cls);
    if (!data) continue;
    if (cls === "M_Gamemode") tables.gamemodes.set(info.pathID, data);
    else if (cls === "M_Region") tables.regions.set(info.pathID, data);
    else tables.subregions.set(info.pathID, data);
  }
  return tables;
}

// ---------- generation ----------

/** Seeded random numbers with the same call shapes as the game's PcgRandom. */
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = (seed >>> 0) || 1; }
  nextF(): number {
    // mulberry32
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** Integer in [min, max). */
  nextRange(min: number, max: number): number {
    return max <= min ? min : min + Math.floor(this.nextF() * (max - min));
  }
}

export interface PlannedLevel {
  ref: LevelRef;
  region?: Region;
  subregion?: Subregion;
  /** First level of a subregion, for title cards. */
  subregionStart?: boolean;
}

function curveAt(curve: Spawn["ascentSpawnModifier"], t: number): number {
  const keys = curve?.m_Curve ?? [];
  if (keys.length === 0) return 1;
  if (t <= keys[0].time) return keys[0].value;
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].time) {
      const a = keys[i - 1], b = keys[i];
      return a.value + ((b.value - a.value) * (t - a.time)) / (b.time - a.time || 1);
    }
  }
  return keys[keys.length - 1].value;
}

/**
 * SpawnSettings.GetEffectiveSpawnChance for a fresh run: difficulty 0, no hard
 * mode, no game flags set, best ascent 0, all progression unlocks owned.
 */
export function spawnChance(s: Spawn | undefined): number {
  if (!s) return 1;
  let n = s.spawnChance * s.chanceMultiplier;
  if (s.useFlags && (s.flagWhitelist?.length ?? 0) > 0) return 0;
  if (s.useDifficulty) n *= Math.min(1, Math.max(0, (0 - s.difficultyMin) / (s.difficultyMax - s.difficultyMin || 1)));
  if (s.useHardMode && s.hardModeOnly) return 0;
  if (s.useAscent) n *= curveAt(s.ascentSpawnModifier, 0);
  return n;
}

const randomCheck = (rng: Rng, s: Spawn | undefined) => spawnChance(s) > rng.nextF();

class Generator {
  /** Game flags this run: "hasgeneratedthisrun-<subregion>". */
  private flags = new Set<string>();
  constructor(private t: GameTables, private rng: Rng) {}

  private forceSpawn(s: Subregion) {
    return !!s.guaranteeIfNotVisited && spawnChance(s.spawnSettings) > 0 && !this.flags.has(`hasgeneratedthisrun-${s.subregionName}`);
  }

  private canSpawn(s: Subregion) {
    return (s.flagWhitelist?.length ?? 0) === 0; // no game flags are ever set here
  }

  private pickFromGroup(group: Region["subregionGroups"][number]): Subregion | undefined {
    const list: Subregion[] = [];
    for (const p of group.subregions) {
      const s = this.t.subregions.get(p.m_PathID);
      if (!s) continue;
      if (this.forceSpawn(s)) return s;
      if (this.canSpawn(s) && randomCheck(this.rng, s.spawnSettings)) list.push(s);
    }
    return list.length ? list[this.rng.nextRange(0, list.length)] : undefined;
  }

  private subregionQueue(region: Region, subs: Subregion[], lastSub?: Subregion, lastRegion?: Region): Subregion[] {
    const list = [...subs];
    const queue: Subregion[] = [];
    const o = region.regionOrder; // 0 shuffle, 1 playlist, 2 shuffleAfterGameStart, 3 shuffleAfterFirst
    const shuffled = o === 0 || o === 2 || o === 3;
    const remove = (s: Subregion) => { const i = list.indexOf(s); if (i >= 0) list.splice(i, 1); };
    if (o === 2 || o === 3) {
      if (o === 3) {
        if (list.length > 1 && list.includes(subs[0])) remove(subs[0]);
        queue.push(subs[0]);
        for (const s of subs) if (this.forceSpawn(s)) { remove(s); queue.push(s); }
      } else {
        if (lastSub && list.length > 1 && list.includes(lastSub)) remove(lastSub);
        if (!lastRegion) queue.push(subs[0]);
      }
    } else if (o === 1) {
      queue.push(...subs);
    } else {
      for (const s of subs) if (this.forceSpawn(s)) { remove(s); queue.push(s); }
    }
    while (list.length > 0) {
      const item = !shuffled ? list[list.length - 1]
        : (lastRegion || list.length <= 1 || o === 0) ? list[this.rng.nextRange(0, list.length)]
          : list[this.rng.nextRange(1, list.length)];
      queue.push(item);
      remove(item);
    }
    return queue;
  }

  /** M_Subregion.GetGenerationLevels */
  subregionLevels(s: Subregion): { start: LevelRef[]; mid: LevelRef[]; end: LevelRef[] } {
    const rng = this.rng;
    const target = rng.nextRange(s.subregionMinLength, s.subregionMaxLength + 1);
    const start = [...(s.startLevelReferences ?? [])];
    const end = [...(s.endLevelReferences ?? [])];
    const groups = s.levelGroups ?? [];
    const order = s.subregionGroupOrderString
      ? s.subregionGroupOrderString.split(",").map((x) => parseInt(x, 10) || 0)
      : groups.map((_, i) => i);
    const pool: LevelRef[] = [];
    let groupIndex = -1;
    let currentGroup = -1;
    const refill = () => {
      if (pool.length !== 0 || order.length === 0) return;
      groupIndex++;
      if (groupIndex < 0 || groupIndex >= order.length) groupIndex = 0;
      currentGroup = order[groupIndex];
      const g = groups[currentGroup];
      if (!g) return;
      if (g.length <= 0) {
        for (const l of g.levelReferences) if (randomCheck(rng, l.spawnSettings)) pool.push(l);
        return;
      }
      const list = [...g.levelReferences];
      let n = 0;
      while (n < g.length && list.length > 0) {
        const i = rng.nextRange(0, list.length);
        const dup = s.subregionGroupOrderString ? pool.includes(list[i]) : false;
        if (randomCheck(rng, list[i].spawnSettings) && (list.length <= 1 || !dup)) {
          pool.push(list[i]);
          n++;
        }
        list.splice(i, 1);
      }
    };
    const mid: LevelRef[] = [];
    let height = 0;
    let count = 0;
    refill();
    for (let guard = 0; guard < 200; guard++) {
      refill();
      let l: LevelRef | undefined;
      if (s.subregionOrder !== 2) {
        if (pool.length) l = pool.splice(rng.nextRange(0, pool.length), 1)[0];
      } else {
        if (pool.length <= 0) break;
        l = pool.shift();
      }
      if (!l) {
        if (pool.length === 0 && (groups[currentGroup]?.levelReferences.length ?? 0) === 0) break;
        continue;
      }
      mid.push(l);
      let stop = pool.length === 0 && !!groups[currentGroup]?.endSubregion;
      if (s.subregionOrder === 1) stop = true;
      else if (!s.useLevelCount && height >= s.subregionHeight) stop = true;
      else if (s.useLevelCount && count + 1 >= target) stop = true;
      count++;
      height += l.length;
      if (stop) break;
    }
    return { start, mid, end };
  }

  private transitionLevels(region: Region, from: Region): PlannedLevel[] | undefined {
    const tl = region.transitionLevels?.find((t) => t.fromRegion === from.regionName);
    if (!tl) return undefined;
    const tr = this.t.regions.get(tl.transitionRegion?.m_PathID ?? 0n);
    if (tr) return this.regionLevels(tr, from);
    const ts = this.t.subregions.get(tl.transitionSubRegion?.m_PathID ?? 0n);
    if (ts) {
      const g = this.subregionLevels(ts);
      return [...g.start, ...g.mid, ...g.end].map((ref, i) => ({ ref, region, subregion: ts, subregionStart: i === 0 }));
    }
    if (!tl.levelReferences?.length) return undefined;
    let list = tl.levelReferences.filter((l) => randomCheck(this.rng, l.spawnSettings));
    if (list.length === 0) list = [tl.levelReferences[0]];
    const chosen = tl.useAllLevels ? list : [list[this.rng.nextRange(0, list.length)]];
    return chosen.map((ref) => ({ ref, region }));
  }

  /** M_Region.GetLevels */
  regionLevels(region: Region, lastRegion?: Region, lastSub?: Subregion): PlannedLevel[] {
    const subs: Subregion[] = [];
    for (const g of region.subregionGroups ?? []) {
      const s = this.pickFromGroup(g);
      if (s) subs.push(s);
    }
    if (subs.length === 0) return [];
    let queue = this.subregionQueue(region, subs, lastSub, lastRegion);
    const order: Subregion[] = [];
    for (let i = 0; i < subs.length + 1; i++) {
      if (region.maxSubregionCount > 0 && order.length >= region.maxSubregionCount) break;
      if (queue.length === 0) queue = this.subregionQueue(region, subs, order[i - 1], lastRegion);
      const s = queue.shift()!;
      order.push(s);
      this.flags.add(`hasgeneratedthisrun-${s.subregionName}`);
    }
    const out: PlannedLevel[] = [];
    if (!lastRegion || region.forceStartLevel) {
      const starts = region.startLevelReferences ?? [];
      if (starts.length) out.push({ ref: starts[this.rng.nextRange(0, starts.length)], region, subregion: order[0] });
    } else if (region.transitionLevels?.length) {
      out.push(...(this.transitionLevels(region, lastRegion) ?? []));
    }
    let total = 0;
    let index = 0;
    let wrapped = false;
    for (let iter = 1; ; iter++) {
      const sub = order[index];
      const g = this.subregionLevels(sub);
      let n = 0;
      let done = false;
      let first = true;
      const add = (ref: LevelRef) => { out.push({ ref, region, subregion: sub, subregionStart: first }); first = false; total += ref.length; };
      for (const l of g.start) { add(l); n++; }
      for (const l of g.mid) {
        const last = n === g.mid.length - 1;
        add(l);
        if (total > region.regionHeight && region.useRegionHeight) { done = true; break; }
        if (last) {
          index++;
          if (index > subs.length - 1) { wrapped = true; index = 0; }
        }
        if (!region.useRegionHeight && wrapped) { done = true; break; }
        n++;
      }
      for (const l of g.end) add(l);
      if (done || iter > 50) break;
    }
    return out;
  }

  /** M_Gamemode.GetGenerationList, cut to `count` levels. */
  gamemodeLevels(mode: Gamemode, count: number): PlannedLevel[] {
    const max = Math.min(count, mode.levelsToGenerate || count);
    if (mode.modeType === 4) return mode.playlistLevelAssets.slice(0, 1).map((ref) => ({ ref }));
    if (mode.modeType !== 0) return mode.playlistLevelAssets.slice(0, max).map((ref) => ({ ref }));
    const regions = mode.regions.map((p) => this.t.regions.get(p.m_PathID)).filter((r): r is Region => !!r);
    const out: PlannedLevel[] = [];
    let last: Region | undefined;
    for (let guard = 0; out.length < max && guard < 20 && regions.length; guard++) {
      for (const r of regions) {
        if (regions.length > 1 && r === last) continue;
        out.push(...this.regionLevels(r, last));
        last = r;
        if (out.length >= max) break;
      }
    }
    return out.slice(0, max);
  }
}

export function planGamemode(t: GameTables, mode: Gamemode, count: number, seed: number): PlannedLevel[] {
  return new Generator(t, new Rng(seed)).gamemodeLevels(mode, count);
}

export function planRegion(t: GameTables, region: Region, count: number, seed: number): PlannedLevel[] {
  return new Generator(t, new Rng(seed)).regionLevels(region).slice(0, count);
}

/** Game modes a player can pick from the menu (not dev or test modes). */
export function playableGamemodes(t: GameTables): Gamemode[] {
  return [...t.gamemodes.values()].filter((g) =>
    !g.devOnly && (g.modeType !== 0 || g.regions.length > 0) && !/(_DEV_|Playtest|Tester|Testing|Builder|Playground|MainMenu|IcegunTest)/.test(g.m_Name));
}

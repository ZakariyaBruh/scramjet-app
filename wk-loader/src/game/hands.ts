// The player's hands as the game draws them: 2D sprites from its hand atlas,
// anchored in camera space at the bottom corners, drawn over the world. While a
// hand holds on, the sprite sits on the hold and shakes as grip runs out; the
// grab icons next to the crosshair turn red in six steps as grip drains.

import * as THREE from "three";
import type { SceneBuilder } from "../builder";
import type { SerializedFile } from "../unity/serialized";
import type { InputState } from "./input";
import type { Player } from "./player";
import { settings } from "./settings";

/** Sprite names for each pose, from the ENT_Player hand pose list. */
const POSES = { normal: "HND_B1A1", open: "HND_B1A2", grab: "HND_B1A3", crouch: "HND_B1B1", sprint: "HND_B1A4" };
const ICONS = { open: "interact-hand-open", grabbed: "interact-hand-grabbed" };
type Pose = keyof typeof POSES;

// Camera-space layout from the player prefab (Unity units, before the 1.5x player
// scale and the 1.25x Inventory-Root scale): hand targets at x = +-0.38 under a
// root at (0, -0.52, 0.503); hand model scale 0.32; bob offset y 0.025.
const PLAYER_SCALE = 1.5;
const ROOT_SCALE = 1.25 * PLAYER_SCALE;
const HAND_SCALE = 0.32;
const ANCHOR = { x: 0.38, y: -0.52, z: 0.503, bobY: 0.025 };
// ViewSway bob: frequencies (rad/s) and amplitudes per m/s of speed, smoothing rate.
/** Settings default "handIconScale". */
const HAND_ICON_SCALE = 0.8;
const BOB = { hFreq: 2, vFreq: 4, hAmp: 0.005, vAmp: 0.01, smooth: 5 };

export interface SpriteCell { tex: THREE.Texture; uv: [number, number, number, number]; w: number; h: number }

export interface HandArt { poses: Record<Pose, SpriteCell>; icons: Record<keyof typeof ICONS, SpriteCell> }

/** Read one Sprite object into a texture cell. */
export async function readSprite(builder: SceneBuilder, file: SerializedFile, pathID: bigint): Promise<SpriteCell | undefined> {
  const s = await file.read(pathID, false).catch(() => undefined);
  if (!s?.m_RD) return undefined;
  const tex = await builder.getTexture(file, s.m_RD.texture, { srgb: true });
  const img = tex?.image as { width: number; height: number } | undefined;
  if (!tex || !img?.width) return undefined;
  const r = s.m_RD.textureRect;
  const ppu = s.m_PixelsToUnits || 100;
  return {
    tex,
    uv: [r.x / img.width, r.y / img.height, (r.x + r.width) / img.width, (r.y + r.height) / img.height],
    w: r.width / ppu, h: r.height / ppu,
  };
}

/** Find the hand sprites in the player's files (sharedassets2 + resources.assets). */
export async function loadHandArt(builder: SceneBuilder, file: SerializedFile): Promise<HandArt | undefined> {
  const wanted = new Set<string>([...Object.values(POSES), ...Object.values(ICONS)]);
  const found = new Map<string, SpriteCell>();
  for (const info of file.objectsOfClass(213)) {
    const s = await file.read(info.pathID, false);
    if (!s || !wanted.has(s.m_Name) || found.has(s.m_Name)) continue;
    const tex = await builder.getTexture(file, s.m_RD.texture, { srgb: true });
    const img = tex?.image as { width: number; height: number } | undefined;
    if (!tex || !img?.width) continue;
    const r = s.m_RD.textureRect;
    const ppu = s.m_PixelsToUnits || 100;
    found.set(s.m_Name, {
      tex,
      uv: [r.x / img.width, r.y / img.height, (r.x + r.width) / img.width, (r.y + r.height) / img.height],
      w: r.width / ppu, h: r.height / ppu,
    });
    if (found.size === wanted.size) break;
  }
  const pick = <K extends string>(names: Record<K, string>) => {
    const out = {} as Record<K, SpriteCell>;
    for (const k of Object.keys(names) as K[]) {
      const c = found.get(names[k]);
      if (!c) return undefined;
      out[k] = c;
    }
    return out;
  };
  const poses = pick(POSES), icons = pick(ICONS);
  return poses && icons ? { poses, icons } : undefined;
}

function quad(cell: SpriteCell, mirror: boolean): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(cell.w, cell.h);
  const [u0, v0, u1, v1] = cell.uv;
  const uv = g.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    let u = uv.getX(i);
    if (mirror) u = 1 - u;
    uv.setXY(i, u0 + u * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  }
  return g;
}

function spriteMaterial(tex: THREE.Texture) {
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return new THREE.MeshBasicMaterial({
    map: tex, transparent: true, alphaTest: 0.5, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
  });
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class Hands {
  readonly group = new THREE.Group();
  private meshes: THREE.Mesh[];
  private icons: THREE.Mesh[];
  private geo: Record<string, THREE.BufferGeometry> = {};
  /** Each hand's position in camera space (three: -z forward). */
  private local = [new THREE.Vector3(), new THREE.Vector3()];
  private shake = [0, 0];
  private time = 0;
  /** Item sprite shown in place of each empty hand (the game's Item_Hands_* art). */
  readonly items: (SpriteCell | undefined)[] = [undefined, undefined];
  private itemGeo = new Map<SpriteCell, THREE.BufferGeometry[]>();

  constructor(private art: HandArt, private camera: THREE.PerspectiveCamera) {
    this.group.name = "hands";
    this.meshes = [0, 1].map((i) => {
      const m = new THREE.Mesh(this.geom("normal", i === 1), spriteMaterial(art.poses.normal.tex));
      m.renderOrder = 1000 + i;
      m.frustumCulled = false;
      this.group.add(m);
      this.local[i].copy(this.rest(i));
      return m;
    });
    this.icons = [0, 1].map((i) => {
      const m = new THREE.Mesh(undefined, spriteMaterial(art.icons.open.tex));
      m.renderOrder = 1010;
      m.frustumCulled = false;
      m.visible = false;
      this.group.add(m);
      return m;
    });
  }

  private geom(pose: Pose, mirror: boolean) {
    const key = `${pose}:${mirror}`;
    return (this.geo[key] ??= quad(this.art.poses[pose], mirror));
  }

  /** Resting position of a hand in camera space (left = 0). */
  private rest(i: number) {
    const side = i === 0 ? -1 : 1;
    return new THREE.Vector3(side * ANCHOR.x * ROOT_SCALE, ANCHOR.y * PLAYER_SCALE + ANCHOR.bobY * ROOT_SCALE, -ANCHOR.z * PLAYER_SCALE);
  }

  update(dt: number, player: Player, input: InputState) {
    this.time += dt;
    const cam = this.camera;
    cam.updateMatrixWorld();
    const speed = Math.min(8, player.grounded ? player.speed : 0);
    player.hands.forEach((h, i) => {
      const mesh = this.meshes[i];
      const strain = 1 - h.grip; // 0 fresh .. 1 about to slip
      let pose: Pose;
      if (h.held) {
        // The hand sits on the hold, jittering more as grip runs out.
        _v.copy(h.point).add(new THREE.Vector3().randomDirection().multiplyScalar(Math.random() * strain * 0.02));
        this.local[i].copy(cam.worldToLocal(_v));
        pose = "grab";
      } else {
        const side = i === 0 ? -1 : 1;
        const t = this.time + (i === 0 ? 0 : 0.5);
        const target = this.rest(i);
        if (speed > 0.1 && settings.handBob > 0) {
          target.x += side * Math.sin(t * BOB.hFreq) * BOB.hAmp * speed * ROOT_SCALE * settings.handBob;
          target.y += Math.abs(Math.sin(t * BOB.vFreq)) * BOB.vAmp * speed * ROOT_SCALE * settings.handBob;
        }
        this.shake[i] = THREE.MathUtils.lerp(this.shake[i], 0, Math.min(1, dt * 8)) + strain * dt * 0.04;
        this.local[i].lerp(target, Math.min(1, dt * BOB.smooth));
        this.local[i].add(new THREE.Vector3().randomDirection().multiplyScalar(Math.min(0.5, this.shake[i])));
        const pressed = i === 0 ? input.left : input.right;
        pose = pressed ? "open" : input.sprint && speed > 0.3 ? "sprint" : "normal";
      }
      const item = h.held ? undefined : this.items[i];
      if (item) {
        let g = this.itemGeo.get(item);
        if (!g) this.itemGeo.set(item, (g = [quad(item, false), quad(item, true)]));
        mesh.geometry = g[i];
        (mesh.material as THREE.MeshBasicMaterial).map = item.tex;
      } else {
        mesh.geometry = this.geom(pose, i === 1);
        (mesh.material as THREE.MeshBasicMaterial).map = this.art.poses.normal.tex;
      }
      // Hand_SpriteController: the sprite reddens with _StaminaAmount = 1 - grip.
      (mesh.material as THREE.MeshBasicMaterial).color.setRGB(1, 1 - strain * 0.65, 1 - strain * 0.65);
      // Place in the world and face the camera, like the game's LookRotation.
      mesh.position.copy(this.local[i]).applyMatrix4(cam.matrixWorld);
      mesh.quaternion.copy(cam.getWorldQuaternion(_q));
      const s = HAND_SCALE * ROOT_SCALE * (h.held ? 0.95 : 1);
      mesh.scale.setScalar(s);

      // Grab icon beside the crosshair: shown when a free hand could grab or while holding.
      const icon = this.icons[i];
      icon.visible = h.held || !!player.aim;
      if (icon.visible) {
        const cell = h.held ? this.art.icons.grabbed : this.art.icons.open;
        const key = `icon:${h.held}:${i}`;
        icon.geometry = (this.geo[key] ??= quad(cell, i === 0));
        const stepped = Math.round(h.grip * 6) / 6;
        (icon.material as THREE.MeshBasicMaterial).color.setRGB(1, stepped, stepped);
        // 64 px icons 40 px either side of centre, on a 1080 px tall reference canvas.
        const d = 0.5;
        const perPx = (2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) / 1080;
        icon.position.set((i === 0 ? -40 : 40) * perPx, 0, -d).applyMatrix4(cam.matrixWorld);
        icon.quaternion.copy(_q);
        icon.scale.setScalar((64 * HAND_ICON_SCALE * perPx) / Math.max(cell.w, cell.h));
      }
    });
  }

  dispose() {
    this.group.removeFromParent();
    for (const g of Object.values(this.geo)) g.dispose();
    for (const g of this.itemGeo.values()) g.forEach((x) => x.dispose());
    for (const m of [...this.meshes, ...this.icons]) (m.material as THREE.Material).dispose();
    for (const c of [...Object.values(this.art.poses), ...Object.values(this.art.icons)]) c.tex.dispose();
  }
}

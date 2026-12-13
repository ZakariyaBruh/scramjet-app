// Items in play: aim at an item and press a hand to pick it up into that hand
// (ENT_Player interaction); press that hand again to use it (Inventory ->
// HandItem.Use). Placed pitons work like CL_Handhold: an unsecured one slides
// out while you hang on it and gives way when secureAmount runs out; a hammer
// knocks it back in (HammerIn) until it is secure.

import * as THREE from "three";
import { Bag } from "./bag";
import type { CollisionWorld } from "./collision";
import type { Hands } from "./hands";
import type { InputState, PlayInput } from "./input";
import type { HoldData, WorldItem } from "./items";
import type { Player } from "./player";

const INTERACT_DISTANCE = 2.5; // ENT_Player.interactDistance
const LOOSEN_RATE = 0.115; // secureAmount lost per second while held
const SLIDE_RATE = 0.05; // metres per second a loose piton slides out
const SIDES = ["left", "right"] as const;

interface Placed { id: number; obj: THREE.Object3D; point: THREE.Vector3; normal: THREE.Vector3; hold: HoldData; offset: number }

export interface CarryHost {
  heal(amount: number): void;
  flash(text: string, ms?: number): void;
  prepare(obj: THREE.Object3D): void;
}

export class Carry {
  readonly held: (WorldItem | undefined)[] = [undefined, undefined];
  readonly bag = new Bag();
  bagOpen = false;
  roaches = 0;
  /** The item under the crosshair, if a hand could take it. */
  target?: WorldItem;
  private mask = [false, false];
  private prev = [false, false];
  private cooldown = [0, 0];
  private placed: Placed[] = [];
  private group = new THREE.Group();

  constructor(
    private items: WorldItem[], private player: Player, private collision: CollisionWorld,
    private camera: THREE.Camera, scene: THREE.Scene, private input: PlayInput,
    private host: CarryHost, private hands?: Hands,
  ) {
    this.group.name = "placed";
    scene.add(this.group);
  }

  /** Handle item presses and return the input the player's grab should see. */
  update(dt: number, raw: InputState): InputState {
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const look = this.camera.getWorldDirection(new THREE.Vector3());
    this.target = this.findTarget(eye, look);
    this.bagOpen = raw.bag;
    const out = { ...raw };
    SIDES.forEach((side, i) => {
      const down = raw[side];
      const pressed = down && !this.prev[i];
      this.prev[i] = down;
      this.cooldown[i] = Math.max(0, this.cooldown[i] - dt);
      if (!down) this.mask[i] = false;
      const hand = this.player.hands[i];
      if (pressed && !hand.held) {
        if (this.held[i]) this.use(i, eye, look);
        else if (this.target) this.pickUp(i, this.target);
        else return void (out[side] = down && !this.mask[i]);
        this.mask[i] = true;
        this.input.clearHand(side);
        this.prev[i] = false;
      }
      out[side] = down && !this.mask[i] && !this.held[i];
    });
    if (this.bagOpen) out.left = out.right = false;
    if (raw.drop) this.drop(eye, look);
    this.updatePitons(dt);
    if (this.hands) this.held.forEach((it, i) => (this.hands!.items[i] = it?.def.sprite));
    return out;
  }

  private findTarget(eye: THREE.Vector3, look: THREE.Vector3) {
    const ray = new THREE.Ray(eye, look);
    const wall = this.collision.surface(eye, look, INTERACT_DISTANCE)?.distance ?? INTERACT_DISTANCE;
    let best: WorldItem | undefined;
    let bestD = Infinity;
    const hit = new THREE.Vector3();
    for (const it of this.items) {
      if (it.taken || !it.node.visible) continue;
      // A little slack around small items, like the game's interact sphere cast.
      const box = it.box.clone().expandByScalar(0.08);
      // Standing right up against (or inside) the box: intersectBox would give the
      // far exit point, inflating the distance, so treat it as point-blank instead.
      let d: number;
      if (box.containsPoint(eye)) d = 0;
      else if (ray.intersectBox(box, hit)) d = hit.distanceTo(eye);
      else continue;
      if (d < INTERACT_DISTANCE && d < wall + 0.25 && d < bestD) { best = it; bestD = d; }
    }
    return best;
  }

  private pickUp(i: number, it: WorldItem) {
    it.taken = true;
    it.node.visible = false;
    if (it.def.roach) {
      this.roaches++;
      this.host.flash(`Roach (${this.roaches})`, 1200);
      return;
    }
    this.held[i] = it;
    this.host.flash(it.def.name, 1200);
  }

  private consume(i: number) { this.held[i] = undefined; }

  /** Tapped a pouch in the bag screen: stash the held item (right hand first), or take one out. */
  tapPouch(i: number) {
    const from = this.held[1] ? 1 : this.held[0] ? 0 : -1;
    if (from >= 0) {
      const it = this.held[from]!;
      if (this.bag.stash(it)) { this.held[from] = undefined; this.host.flash(`Stashed the ${it.def.name.toLowerCase()}.`, 1000); }
      else this.host.flash("Won't fit there.", 800);
      return;
    }
    const to = !this.held[1] ? 1 : !this.held[0] ? 0 : -1;
    if (to < 0) { this.host.flash("Hands are full.", 800); return; }
    const it = this.bag.take(i);
    if (it) { this.held[to] = it; this.host.flash(it.def.name, 1000); }
  }

  private use(i: number, eye: THREE.Vector3, look: THREE.Vector3) {
    const it = this.held[i]!;
    const use = it.def.use;
    if (this.cooldown[i] > 0) return;
    switch (use.kind) {
      case "food":
        this.host.heal(use.heal);
        this.player.addGrip(use.grip);
        this.host.flash(`Ate the ${it.def.name.toLowerCase()}.`, 1500);
        this.consume(i);
        break;
      case "piton": {
        const s = this.collision.surface(eye, look, use.placeDistance);
        if (!s) { this.host.flash("Nothing to drive it into.", 1000); break; }
        this.place(s.point, s.normal, use.model, use.placeOffset, { ...use.hold }, "piton");
        this.consume(i);
        break;
      }
      case "hammer": {
        this.cooldown[i] = use.cooldown;
        const p = this.pitonAt(eye, look, use.range);
        if (p) this.hammerIn(p, use.amount);
        break;
      }
      case "throw": {
        if (!use.whileHanging && this.player.hands.some((h) => h.held)) { this.host.flash("Can't throw while hanging.", 1000); break; }
        const s = this.collision.surface(eye, look, 60);
        this.consume(i);
        if (!s) { this.host.flash("It sailed off into the dark.", 1200); break; }
        this.stick(it, s.point, look);
        break;
      }
      default:
        break;
    }
  }

  /** HandItem_Piton.PitonHit: the piton goes in at hit + normal * placeOffset, facing out of the wall. */
  private place(point: THREE.Vector3, normal: THREE.Vector3, model: THREE.Object3D | undefined, offset: number, hold: HoldData, label: string) {
    const obj = model ? model.clone(true) : new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3), new THREE.MeshBasicMaterial({ color: 0x999999 }));
    obj.position.copy(point).addScaledVector(normal, offset);
    obj.lookAt(obj.position.clone().add(normal));
    obj.rotateZ(THREE.MathUtils.degToRad(THREE.MathUtils.randFloatSpread(60)));
    this.host.prepare(obj);
    this.group.add(obj);
    const grab = point.clone().addScaledVector(normal, Math.max(offset, 0.15));
    const id = this.collision.addHold(grab, `CL_Handhold:${label};strain=${hold.strainRate}`);
    this.placed.push({ id, obj, point: grab, normal: normal.clone(), hold, offset: 0 });
  }

  /** Thrown rebar sticks in the surface, half buried, and can be hung from. */
  private stick(it: WorldItem, point: THREE.Vector3, dir: THREE.Vector3) {
    const obj = it.node.clone(true);
    obj.visible = true;
    obj.traverse((o) => { o.visible = true; o.userData.inactive = false; });
    // Point the model's longest axis along the throw (bounds in the item's own space).
    it.node.updateWorldMatrix(true, true);
    const toItem = it.node.matrixWorld.clone().invert();
    const local = new THREE.Box3();
    it.node.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (!g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      local.union(g.boundingBox!.clone().applyMatrix4(o.matrixWorld.clone().premultiply(toItem)));
    });
    if (local.isEmpty()) local.set(new THREE.Vector3(-0.5, -0.02, -0.02), new THREE.Vector3(0.5, 0.02, 0.02));
    const size = local.getSize(new THREE.Vector3());
    const axis = size.x >= size.y && size.x >= size.z ? new THREE.Vector3(1, 0, 0) : size.y >= size.z ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const center = local.getCenter(new THREE.Vector3());
    obj.position.set(0, 0, 0);
    it.node.getWorldScale(obj.scale);
    const length = Math.max(size.x * obj.scale.x, size.y * Math.abs(obj.scale.y), size.z * obj.scale.z) || 1;
    obj.scale.x = Math.abs(obj.scale.x);
    obj.quaternion.setFromUnitVectors(axis, dir.clone().normalize());
    // Centre a quarter of the length into the wall.
    obj.position.copy(point).addScaledVector(dir, length * 0.25).sub(center.clone().multiply(obj.scale).applyQuaternion(obj.quaternion));
    this.host.prepare(obj);
    this.group.add(obj);
    const grab = point.clone().addScaledVector(dir, -Math.min(0.4, length * 0.5));
    const id = this.collision.addHold(grab, "CL_Handhold:rebar;strain=1");
    this.placed.push({ id, obj, point: grab, normal: dir.clone().negate(), hold: { secure: true, secureAmount: 1, secureMoveMax: 0, strainRate: 1, canHammer: false }, offset: 0 });
  }

  private pitonAt(eye: THREE.Vector3, look: THREE.Vector3, range: number) {
    const ray = new THREE.Ray(eye, look);
    let best: Placed | undefined;
    let bestD = 0.35;
    for (const p of this.placed) {
      if (!p.hold.canHammer || p.point.distanceTo(eye) > range) continue;
      const d = ray.distanceToPoint(p.point);
      if (d < bestD) { best = p; bestD = d; }
    }
    return best;
  }

  /** CL_Handhold.HammerIn. */
  private hammerIn(p: Placed, amount: number) {
    if (p.hold.secure) { this.host.flash("Clang.", 600); return; }
    p.hold.secureAmount += amount;
    let move = -0.45 * amount;
    if (p.offset + move < -p.hold.secureMoveMax) move = -p.hold.secureMoveMax - p.offset;
    this.slide(p, move);
    if (p.hold.secureAmount >= 1) { p.hold.secure = true; this.host.flash("Piton secured.", 1000); }
    else this.host.flash("Clang!", 500);
  }

  private slide(p: Placed, by: number) {
    p.offset += by;
    p.obj.position.addScaledVector(p.normal, by);
    p.point.addScaledVector(p.normal, by);
    for (const h of this.player.hands) if (h.held && h.point.distanceTo(p.point) < 0.5) h.point.addScaledVector(p.normal, by);
    this.collision.moveHold(p.id, p.point);
  }

  private updatePitons(dt: number) {
    for (const p of [...this.placed]) {
      if (p.hold.secure) continue;
      const inUse = this.player.hands.some((h) => h.held && h.point.distanceTo(p.point) < 0.3);
      if (!inUse) continue;
      this.slide(p, SLIDE_RATE * dt);
      p.hold.secureAmount -= dt * LOOSEN_RATE;
      if (p.hold.secureAmount < 0) {
        this.player.breakAt(p.point);
        this.collision.removeHold(p.id);
        p.obj.removeFromParent();
        this.placed.splice(this.placed.indexOf(p), 1);
        this.host.flash("The piton came loose!", 1200);
      }
    }
  }

  /** Put a held item down in front of you (right hand first). */
  private drop(eye: THREE.Vector3, look: THREE.Vector3) {
    const i = this.held[1] ? 1 : this.held[0] ? 0 : -1;
    if (i < 0) return;
    const it = this.held[i]!;
    this.held[i] = undefined;
    const ahead = this.collision.surface(eye, look, 1.2);
    const from = ahead ? ahead.point.addScaledVector(look, -0.3) : eye.clone().addScaledVector(look, 1);
    const floor = this.collision.surface(from, new THREE.Vector3(0, -1, 0), 10);
    const at = floor ? floor.point.add(new THREE.Vector3(0, 0.05, 0)) : from;
    const parent = it.node.parent;
    const local = parent ? parent.worldToLocal(at.clone()) : at;
    const before = it.node.getWorldPosition(new THREE.Vector3());
    it.node.position.copy(local);
    it.node.visible = true;
    it.taken = false;
    it.node.updateMatrixWorld(true);
    it.box.translate(at.clone().sub(before));
  }

  dispose() {
    this.group.removeFromParent();
  }
}

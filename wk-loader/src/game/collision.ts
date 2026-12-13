// Static collision built from the game's colliders: one BVH for solid geometry,
// one for handholds (which are also solid).

import * as THREE from "three";
import { MeshBVH, ExtendedTriangle } from "three-mesh-bvh";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { activeInHierarchy, type ColliderInfo } from "../builder";

export interface HandholdHit { point: THREE.Vector3; normal: THREE.Vector3; distance: number; kind: string }

function colliderGeometry(c: ColliderInfo): THREE.BufferGeometry | undefined {
  let g: THREE.BufferGeometry;
  switch (c.kind) {
    case "box":
      g = new THREE.BoxGeometry(Math.abs(c.size.x), Math.abs(c.size.y), Math.abs(c.size.z));
      break;
    case "sphere":
      g = new THREE.IcosahedronGeometry(c.radius, 1);
      break;
    case "capsule": {
      const len = Math.max(0, c.height - 2 * c.radius);
      g = new THREE.CapsuleGeometry(c.radius, len, 3, 8);
      if (c.direction === 0) g.rotateZ(Math.PI / 2);
      else if (c.direction === 2) g.rotateX(Math.PI / 2);
      break;
    }
    case "mesh": {
      const src = c.mesh!.geometry;
      g = new THREE.BufferGeometry();
      g.setAttribute("position", src.getAttribute("position"));
      g.setIndex(src.index);
      g = g.clone();
      break;
    }
  }
  if (c.kind !== "mesh") g.translate(c.center.x, c.center.y, c.center.z);
  for (const name of Object.keys(g.attributes)) if (name !== "position") g.deleteAttribute(name);
  g.applyMatrix4(c.node.matrixWorld);
  if (!g.index) {
    const idx = new Uint32Array(g.getAttribute("position").count).map((_, i) => i);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  } else if (!(g.index.array instanceof Uint32Array)) {
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(g.index.array), 1));
  }
  return g;
}

const tmpBox = new THREE.Box3();
const triPoint = new THREE.Vector3();
const capPoint = new THREE.Vector3();
const ray = new THREE.Ray();

export class CollisionWorld {
  solid?: MeshBVH;
  holds?: MeshBVH;
  /** Handhold kind per triangle of the holds BVH. */
  private holdKinds: string[] = [];
  /** Handholds made during play (placed pitons, thrown rebar), as grab points. */
  private extra = new Map<number, { point: THREE.Vector3; kind: string }>();
  private nextExtra = 1;

  constructor(colliders: ColliderInfo[]) {
    const solid: THREE.BufferGeometry[] = [];
    const holds: THREE.BufferGeometry[] = [];
    const holdKindOf: number[] = [];
    for (const c of colliders) {
      if (c.trigger || !activeInHierarchy(c.node)) continue;
      const g = colliderGeometry(c);
      if (!g) continue;
      if (c.handhold) {
        let k = this.holdKinds.indexOf(c.handhold);
        if (k < 0) { k = this.holdKinds.length; this.holdKinds.push(c.handhold); }
        holds.push(g);
        holdKindOf.push(k);
      } else {
        solid.push(g);
      }
    }
    if (solid.length) {
      const merged = mergeGeometries(solid, false)!;
      this.solid = new MeshBVH(merged);
    }
    if (holds.length) {
      const triKinds: number[] = [];
      holds.forEach((g, i) => { for (let t = 0; t < g.index!.count / 3; t++) triKinds.push(holdKindOf[i]); });
      const merged = mergeGeometries(holds, false)!;
      // The BVH reorders the index buffer; keep the triangle -> kind map aligned by
      // storing the kind in a vertex attribute instead.
      const kindAttr = new Float32Array(merged.getAttribute("position").count);
      const idx = merged.index!.array;
      for (let t = 0; t < triKinds.length; t++) for (let k = 0; k < 3; k++) kindAttr[idx[t * 3 + k]] = triKinds[t];
      merged.setAttribute("kind", new THREE.BufferAttribute(kindAttr, 1));
      this.holds = new MeshBVH(merged);
    }
  }

  addHold(point: THREE.Vector3, kind: string): number {
    const id = this.nextExtra++;
    this.extra.set(id, { point: point.clone(), kind });
    return id;
  }

  moveHold(id: number, point: THREE.Vector3) { this.extra.get(id)?.point.copy(point); }

  removeHold(id: number) { this.extra.delete(id); }

  /** First solid surface along a ray, with its normal (facing the ray). */
  surface(origin: THREE.Vector3, dir: THREE.Vector3, far: number) {
    ray.set(origin, dir);
    const hit = this.solid?.raycastFirst(ray, THREE.DoubleSide, 0, far);
    if (!hit?.face) return undefined;
    const normal = hit.face.normal.clone();
    if (normal.dot(dir) > 0) normal.negate();
    return { point: hit.point.clone(), normal, distance: hit.distance };
  }

  get handholdCount() { return this.holds ? this.holds.geometry.index!.count / 3 : 0; }

  /**
   * Push a capsule (segment start→end, radius) out of all geometry.
   * Returns the total correction applied; the segment is moved in place.
   */
  resolveCapsule(seg: THREE.Line3, radius: number, iterations = 3): THREE.Vector3 {
    const total = new THREE.Vector3();
    for (const bvh of [this.solid, this.holds]) {
      if (!bvh) continue;
      for (let i = 0; i < iterations; i++) {
        tmpBox.makeEmpty().expandByPoint(seg.start).expandByPoint(seg.end);
        tmpBox.min.addScalar(-radius); tmpBox.max.addScalar(radius);
        let moved = false;
        bvh.shapecast({
          intersectsBounds: (box: THREE.Box3) => box.intersectsBox(tmpBox),
          intersectsTriangle: (tri: ExtendedTriangle) => {
            const d = tri.closestPointToSegment(seg, triPoint, capPoint);
            if (d < radius) {
              const depth = radius - d;
              const dir = capPoint.sub(triPoint);
              if (dir.lengthSq() < 1e-12) tri.getNormal(dir); else dir.normalize();
              seg.start.addScaledVector(dir, depth);
              seg.end.addScaledVector(dir, depth);
              total.addScaledVector(dir, depth);
              moved = true;
            }
            return false;
          },
        });
        if (!moved) break;
      }
    }
    return total;
  }

  /** Distance to the first solid or handhold surface along a ray. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, far: number) {
    ray.set(origin, dir);
    let best: { distance: number; point: THREE.Vector3; hold: boolean } | undefined;
    for (const [bvh, hold] of [[this.solid, false], [this.holds, true]] as const) {
      const hit = bvh?.raycastFirst(ray, THREE.DoubleSide, 0, far);
      // Handholds often sit flush with (or slightly inside) wall colliders: let a
      // handhold win unless the wall is clearly in front of it.
      const slack = hold ? 0.15 : 0;
      if (hit && (!best || hit.distance - slack < best.distance)) best = { distance: hit.distance, point: hit.point.clone(), hold };
    }
    return best;
  }

  /**
   * Find a handhold the player can grab: a direct hit, or the nearest handhold point
   * within `radius` of the view ray, as long as no wall is in the way.
   */
  findHandhold(origin: THREE.Vector3, dir: THREE.Vector3, reach: number, radius: number): HandholdHit | undefined {
    const placed = this.findExtra(origin, dir, reach, radius);
    if (placed && placed.off < 0.12) return placed.hit;
    if (!this.holds) return placed?.hit;
    const first = this.raycast(origin, dir, reach);
    if (first?.hold) return this.describe(first.point, first.distance, origin);
    const wallAt = Math.min(reach, (first?.distance ?? reach) + 0.2);
    let best: HandholdHit | undefined;
    let bestOff = Infinity;
    const sample = new THREE.Vector3();
    const target = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
    for (let s = 0.3; s <= wallAt + 0.01; s += 0.2) {
      sample.copy(origin).addScaledVector(dir, Math.min(s, wallAt));
      const r = this.holds.closestPointToPoint(sample, target, 0, radius);
      if (!r) continue;
      const dist = target.point.distanceTo(origin);
      if (dist > reach) continue;
      // Line of sight to the grab point.
      const toHold = target.point.clone().sub(origin).normalize();
      const block = this.solid?.raycastFirst(new THREE.Ray(origin, toHold), THREE.DoubleSide, 0, dist - 0.2);
      if (block) continue;
      const off = target.distance;
      if (off < bestOff) { bestOff = off; best = this.describe(target.point.clone(), dist, origin); }
    }
    if (placed && placed.off < bestOff) return placed.hit;
    return best;
  }

  private findExtra(origin: THREE.Vector3, dir: THREE.Vector3, reach: number, radius: number) {
    let out: { hit: HandholdHit; off: number } | undefined;
    for (const { point, kind } of this.extra.values()) {
      const to = point.clone().sub(origin);
      const dist = to.length();
      if (dist > reach) continue;
      const t = THREE.MathUtils.clamp(to.dot(dir), 0, reach);
      const off = origin.clone().addScaledVector(dir, t).distanceTo(point);
      if (off > radius + 0.1 || (out && off >= out.off)) continue;
      const block = this.solid?.raycastFirst(new THREE.Ray(origin, to.normalize()), THREE.DoubleSide, 0, dist - 0.2);
      if (block) continue;
      out = { off, hit: { point: point.clone(), normal: origin.clone().sub(point).normalize(), distance: dist, kind } };
    }
    return out;
  }

  private describe(point: THREE.Vector3, distance: number, origin: THREE.Vector3): HandholdHit {
    // Kind of the handhold nearest this point.
    const t = { point: new THREE.Vector3(), distance: 0, faceIndex: -1 };
    this.holds!.closestPointToPoint(point, t);
    let kind = "CL_Handhold";
    if (t.faceIndex >= 0) {
      const a = this.holds!.geometry.index!.array[t.faceIndex * 3];
      kind = this.holdKinds[this.holds!.geometry.getAttribute("kind").getX(a)] ?? kind;
    }
    return { point, normal: origin.clone().sub(point).normalize(), distance, kind };
  }
}

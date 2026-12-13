// First-person climber: walk, jump, and grab handholds with either hand.
// Holding drains a per-hand grip meter; empty grip makes the hand slip.

import * as THREE from "three";
import type { CollisionWorld } from "./collision";
import type { InputState } from "./input";

export const TUNING = {
  height: 1.75,
  eye: 1.6,
  radius: 0.3,
  reach: 2.0, // matches the game's base interact distance
  grabRadius: 0.3,
  gravity: -18,
  walkSpeed: 4.5,
  sprintSpeed: 7,
  jumpSpeed: 6,
  gripSeconds: 10, // a full grip lasts about this long on one hand
  regenPerSec: 0.35,
  regenGroundedPerSec: 1.0,
  armLength: 1.9,
  hangSpring: 38,
  hangDamping: 8,
  climbJumpUp: 6,
  climbJumpForward: 2.5,
  climbJumpGripCost: 0.12,
};

export interface Hand {
  side: "left" | "right";
  held: boolean;
  point: THREE.Vector3;
  kind: string;
  grip: number; // 0..1
  holdTime: number;
  /** Must release the button before grabbing again (after a slip). */
  locked: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

export class Player {
  readonly pos = new THREE.Vector3(); // eye position
  readonly vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = false;
  readonly hands: Hand[] = (["left", "right"] as const).map((side) => ({
    side, held: false, point: new THREE.Vector3(), kind: "", grip: 1, holdTime: 0, locked: false,
  }));
  /** What a free hand would grab right now, if anything. */
  aim?: { point: THREE.Vector3; kind: string };
  private broken: THREE.Vector3[] = [];
  private seg = new THREE.Line3();
  events: string[] = [];

  constructor(private world: CollisionWorld) {}

  spawn(at: THREE.Vector3, yaw: number) {
    this.pos.copy(at);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    for (const h of this.hands) { h.held = false; h.grip = 1; h.locked = false; }
  }

  lookDir(out = new THREE.Vector3()) {
    return out.set(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, "YXZ"));
  }

  update(dt: number, input: InputState) {
    this.yaw -= input.look.dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch - input.look.dy, -1.45, 1.45);
    const look = this.lookDir();

    // Aim: what's grabbable from here.
    const found = this.world.findHandhold(this.pos, look, TUNING.reach, TUNING.grabRadius);
    this.aim = found && !this.isBroken(found.point) ? { point: found.point, kind: found.kind } : undefined;

    // Hands.
    const want = { left: input.left, right: input.right };
    const holding = this.hands.filter((h) => h.held).length;
    for (const h of this.hands) {
      const down = want[h.side];
      if (!down) h.locked = false;
      if (h.held && !down) this.release(h);
      if (!h.held && down && !h.locked && this.aim && h.grip > 0.05) {
        h.held = true;
        h.point.copy(this.aim.point);
        h.kind = this.aim.kind;
        h.holdTime = 0;
        this.events.push(`grab-${h.side}`);
      }
      if (h.held) {
        h.holdTime += dt;
        let drain = 1 / TUNING.gripSeconds / Math.max(1, holding);
        const kind = h.kind.toLowerCase();
        if (kind.includes("icy")) drain *= 3;
        if (kind.includes("damage")) drain *= 2;
        h.grip -= drain * dt;
        if (kind.includes("breakable") && h.holdTime > 1.6) {
          this.broken.push(h.point.clone());
          this.release(h, true);
          this.events.push("break");
        } else if (h.grip <= 0) {
          h.grip = 0;
          this.release(h, true);
          this.events.push(`slip-${h.side}`);
        } else if (h.point.distanceTo(this.pos) > TUNING.armLength + 0.6) {
          this.release(h, true); // pulled away
        }
      } else {
        h.grip = Math.min(1, h.grip + dt * (this.grounded ? TUNING.regenGroundedPerSec : TUNING.regenPerSec));
      }
    }

    const held = this.hands.filter((h) => h.held);
    const flat = new THREE.Vector3(look.x, 0, look.z).normalize();
    const right = new THREE.Vector3().crossVectors(flat, UP).normalize();

    if (held.length) {
      if (input.jump) {
        // Climb jump: let go and fling up and toward where you're looking.
        for (const h of held) { h.grip = Math.max(0, h.grip - TUNING.climbJumpGripCost); this.release(h); }
        this.vel.copy(look).multiplyScalar(TUNING.climbJumpForward).addScaledVector(UP, TUNING.climbJumpUp);
        this.events.push("climb-jump");
      } else {
        // Hang from the hold(s): spring the body to just below and behind them.
        const anchor = new THREE.Vector3();
        for (const h of held) anchor.add(h.point);
        anchor.divideScalar(held.length);
        const target = anchor.clone()
          // Forward pulls up (enough to get over a ledge); back lowers.
          .addScaledVector(UP, -0.25 + (input.move.y > 0 ? input.move.y * 1.1 : input.move.y * 0.6))
          .addScaledVector(flat, -0.35)
          .addScaledVector(right, input.move.x * 0.45);
        const acc = target.sub(this.pos).multiplyScalar(TUNING.hangSpring).addScaledVector(this.vel, -TUNING.hangDamping);
        this.vel.addScaledVector(acc, dt);
        if (this.vel.length() > 7) this.vel.setLength(7);
      }
    } else {
      // Walk / fall.
      const wish = new THREE.Vector3().addScaledVector(flat, input.move.y).addScaledVector(right, input.move.x);
      if (wish.lengthSq() > 1) wish.normalize();
      wish.multiplyScalar(input.sprint ? TUNING.sprintSpeed : TUNING.walkSpeed);
      const k = this.grounded ? 12 : 1.5;
      this.vel.x += (wish.x - this.vel.x) * Math.min(1, k * dt);
      this.vel.z += (wish.z - this.vel.z) * Math.min(1, k * dt);
      this.vel.y += TUNING.gravity * dt;
      if (input.jump && this.grounded) { this.vel.y = TUNING.jumpSpeed; this.events.push("jump"); }
      this.vel.y = Math.max(this.vel.y, -45);
    }

    // Integrate in sub-steps so fast falls don't tunnel through thin floors.
    const steps = Math.max(1, Math.ceil((this.vel.length() * dt) / (TUNING.radius * 0.5)));
    this.grounded = false;
    for (let i = 0; i < steps; i++) {
      this.pos.addScaledVector(this.vel, dt / steps);
      this.collide();
    }

    // Keep held arms within reach.
    for (const h of this.hands) {
      if (!h.held) continue;
      const d = this.pos.distanceTo(h.point);
      if (d > TUNING.armLength) {
        const dir = this.pos.clone().sub(h.point).normalize();
        this.pos.copy(h.point).addScaledVector(dir, TUNING.armLength);
        const out = this.vel.dot(dir);
        if (out > 0) this.vel.addScaledVector(dir, -out);
      }
    }
  }

  private collide() {
    const feet = this.pos.y - TUNING.eye;
    this.seg.start.set(this.pos.x, feet + TUNING.radius, this.pos.z);
    this.seg.end.set(this.pos.x, feet + TUNING.height - TUNING.radius, this.pos.z);
    const c = this.world.resolveCapsule(this.seg, TUNING.radius);
    if (c.lengthSq() === 0) return;
    this.pos.add(c);
    const n = c.clone().normalize();
    if (n.y > 0.55) this.grounded = true;
    const into = this.vel.dot(n);
    if (into < 0) this.vel.addScaledVector(n, -into);
  }

  private release(h: Hand, forced = false) {
    h.held = false;
    if (forced) h.locked = true;
  }

  private isBroken(p: THREE.Vector3) {
    return this.broken.some((b) => b.distanceToSquared(p) < 0.25);
  }
}

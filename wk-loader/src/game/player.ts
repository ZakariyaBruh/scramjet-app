// First-person climber: walk, jump, and grab handholds with either hand.
//
// This follows the behaviour of White Knuckle's player as observed in the
// game and its shipped prefab values: a fixed 50 Hz step, velocity in small
// "internal" units that move the body by vel * dt * 175 per step, quadratic
// drag, a slack tether to each held point, and grip measured in seconds per
// hand. The code itself is written from scratch for this loader.

import * as THREE from "three";
import type { CollisionWorld } from "./collision";
import type { InputState } from "./input";

/** Values read from the ENT_Player prefab in the user's own game files. */
export const TUNING = {
  // body: CharacterController height 1.5, radius 0.3, step 0.15 on a player
  // transform scaled 1.5x, so 2.25 m tall, radius 0.45, step 0.225 in the world.
  // The camera root sits 0.45 above the centre (0.675 m after scaling).
  height: 2.25,
  radius: 0.45,
  eyeAboveCenter: 0.675,
  stepOffset: 0.225,
  reach: 2.5, // interactDistance
  grabRadius: 0.3, // extra slack for my point-based search on top of the sphere cast
  grabForgive: 0.2, // seconds a hold stays grabbable after leaving the crosshair
  // movement, in internal units (see SCALE)
  speed: 0.85,
  sprintSpeed: 2.5,
  jumpHeight: 0.4,
  gravity: -0.2,
  drag: 8,
  groundFriction: 100, // drag multiplier when standing still on the ground
  groundMovingDrag: 15, // drag multiplier when walking
  wallFriction: 10,
  airControl: 0.3,
  coyoteTime: 0.2,
  // hanging
  tetherSlack: 1.2, // no pull while the hold is within this distance of the body
  handholdDrag: 10, // drag multiplier of a held handhold
  climbAccel: 0.015,
  climbMax: 0.02,
  // grip, in seconds of hanging per hand
  gripSeconds: 10,
  climbJumpDrain: 1.0,
  bothHandsJumpFactor: 0.48,
  regenHangingGrounded: 0.75,
  regenFreeGrounded: 0.9,
  regenFreeAir: 0.75,
  dropAt: 0.1,
  regrabWait: 1.0,
};

const STEP = 0.02; // physics step (s)
const SCALE = 175; // world metres moved per unit of velocity per second

export interface Hand {
  side: "left" | "right";
  held: boolean;
  point: THREE.Vector3;
  kind: string;
  /** Grip remaining, 0..1 (fraction of gripSeconds). */
  grip: number;
  holdTime: number;
  /** Seconds before this hand may grab again after slipping. */
  wait: number;
  /** Must release the button before grabbing again (after a slip). */
  locked: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();

/** Per-kind handhold properties (name after "handhold:"/CL_Handhold_). */
function holdProps(kind: string) {
  const k = kind.toLowerCase();
  // Holds made in play carry the prefab's CL_Handhold.strainRate.
  const rate = /strain=([\d.]+)/.exec(k);
  return {
    strain: rate ? Number(rate[1]) : k.includes("icy") ? 3 : k.includes("damage") || k.includes("hot") ? 2 : 1,
    breaks: k.includes("breakable") || k.includes("crumbl"),
    climb: k.includes("icy") ? 0.5 : 1,
  };
}

export class Player {
  /** Eye (camera) position. */
  readonly pos = new THREE.Vector3();
  /** Velocity in internal units; world speed is vel * 175 m/s. */
  readonly vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = false;
  readonly hands: Hand[] = (["left", "right"] as const).map((side) => ({
    side, held: false, point: new THREE.Vector3(), kind: "", grip: 1, holdTime: 0, wait: 0, locked: false,
  }));
  /** What a free hand would grab right now, if anything. */
  aim?: { point: THREE.Vector3; kind: string };
  events: string[] = [];
  /** Wider grab search, as the game gives gamepads (used for touch). */
  aimAssist = false;
  private aimMemory = 0;

  private broken: THREE.Vector3[] = [];
  private seg = new THREE.Line3();
  private acc = 0;
  private sinceGrounded = 0;
  private hitNormal = new THREE.Vector3();
  private hitTime = 0;
  private jumpLatch = false;
  private climbDir = new THREE.Vector3(0, 1, 0);

  constructor(private world: CollisionWorld) {}

  /** World speed in m/s (for HUD / tests). */
  get speed() { return this.vel.length() * SCALE; }

  spawn(at: THREE.Vector3, yaw: number) {
    this.pos.copy(at);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.acc = 0;
    for (const h of this.hands) { h.held = false; h.grip = 1; h.locked = false; h.wait = 0; }
  }

  lookDir(out = new THREE.Vector3()) {
    return out.set(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, "YXZ"));
  }

  private bodyCenter(out = new THREE.Vector3()) {
    return out.copy(this.pos).addScaledVector(UP, -TUNING.eyeAboveCenter);
  }

  update(dt: number, input: InputState) {
    this.yaw -= input.look.dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch - input.look.dy, -1.5, 1.5);
    if (!input.jump) this.jumpLatch = false;
    this.acc = Math.min(this.acc + dt, STEP * 8);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(input);
    }
  }

  private hanging() { return this.hands.some((h) => h.held); }

  private step(input: InputState) {
    const T = TUNING;
    const dt = STEP;
    const look = this.lookDir();
    const flat = new THREE.Vector3(look.x, 0, look.z).normalize();
    const right = new THREE.Vector3().crossVectors(flat, UP).normalize();
    const body = this.bodyCenter();

    // Aim: what's grabbable from here. Like InteractSphereRadius, the search radius
    // grows with speed (0.15..0.3 m) and is 1.5x for non-mouse input; a hold that
    // just left the crosshair stays grabbable for grabForgive seconds.
    const radius = Math.min(0.3, Math.max(0.15, this.speed * 0.03)) * (this.aimAssist ? 1.5 : 1) + T.grabRadius - 0.15;
    const found = this.world.findHandhold(this.pos, look, T.reach, radius);
    const aim = found && !this.isBroken(found.point) ? { point: found.point, kind: found.kind } : undefined;
    if (aim) { this.aim = aim; this.aimMemory = T.grabForgive; }
    else if ((this.aimMemory -= dt) <= 0 || (this.aim && this.aim.point.distanceTo(this.pos) > T.reach)) this.aim = undefined;

    this.hands1(input, dt);
    const held = this.hands.filter((h) => h.held);
    const hanging = held.length > 0;

    // Move direction from input.
    const moveAxis = new THREE.Vector3().addScaledVector(flat, input.move.y).addScaledVector(right, input.move.x);
    if (moveAxis.lengthSq() > 1) moveAxis.normalize();

    let curSpeed = input.sprint && !hanging ? T.sprintSpeed : T.speed;
    let curDrag = T.drag;

    // Gravity.
    this.vel.y += T.gravity * dt;

    const wall = this.hitTime > 0;
    if (this.grounded) {
      this.vel.y = Math.max(this.vel.y, -0.05);
      curDrag *= moveAxis.lengthSq() > 1e-6 ? T.groundMovingDrag : T.groundFriction;
    } else {
      curSpeed *= T.airControl;
      if (hanging && wall) curDrag *= input.sprint ? T.wallFriction : T.wallFriction * 3;
    }

    // Hanging: tether to the holds and climb along the surface.
    const pull = new THREE.Vector3();
    if (hanging) {
      curSpeed = T.speed;
      const cd = this.climbDir;
      if (!this.grounded && wall) {
        // the direction along the wall that goes most upward
        cd.copy(UP).addScaledVector(this.hitNormal, -this.hitNormal.y);
        if (cd.lengthSq() < 1e-4 || this.hitNormal.y < -0.98) cd.set(0, -0.15, 0); // ceiling
        else cd.normalize().addScaledVector(this.hitNormal, 0.1);
      } else cd.copy(UP);

      const faceToWall = this.world.raycast(this.pos, flat, T.radius * 2.5) !== undefined;
      moveAxis.copy(right).multiplyScalar(input.move.x * 0.5);
      if (faceToWall) moveAxis.addScaledVector(_v.copy(look).lerp(cd.clone().negate(), 0.3).normalize(), input.move.y);
      else moveAxis.addScaledVector(_v.copy(look).add(cd), input.move.y);

      let climb = 0;
      let speedMult = 1;
      const camUp = look.y;
      for (const h of held) {
        const props = holdProps(h.kind);
        const d = _v.copy(h.point).sub(body);
        const dist = d.length();
        if (dist <= T.tetherSlack) d.set(0, 0, 0);
        else d.setLength(dist - T.tetherSlack);
        if (dist > T.reach * 1.25) {
          d.multiplyScalar(4);
          if (dist > T.reach * 2) { this.release(h, true); continue; }
        }
        pull.add(d);
        if (wall) pull.addScaledVector(this.hitNormal, 0.09);

        const y = camUp >= 0 ? input.move.y : THREE.MathUtils.lerp(input.move.y, -input.move.y, Math.abs(camUp));
        climb = THREE.MathUtils.clamp(climb + y * T.climbAccel, 0, T.climbMax) * props.climb;
        this.vel.x += cd.x * climb * dt;
        this.vel.y = THREE.MathUtils.lerp(this.vel.y, climb * cd.y, Math.min(1, dt * 8 * Math.min(h.holdTime, 2)));
        this.vel.z += cd.z * climb * dt;
        curDrag = Math.max(curDrag, T.drag * T.handholdDrag);
        speedMult = 1;
      }
      curSpeed *= speedMult;
    }

    // Integrate velocity with quadratic drag.
    this.vel.addScaledVector(moveAxis, curSpeed * dt * 0.15).addScaledVector(pull, 1.5 * dt * 0.15);
    const v = this.vel.length();
    if (v > 0) {
      const dv = Math.min(curDrag * v * v * dt, v / 2);
      this.vel.multiplyScalar((v - dv) / v);
    }

    // Jump.
    const canJump = this.sinceGrounded < T.coyoteTime || this.hanging();
    if (input.jump && !this.jumpLatch && canJump) {
      this.jumpLatch = true;
      this.jump();
    }

    // Move and collide (sub-stepped so fast falls don't tunnel).
    const move = this.vel.clone().multiplyScalar(dt * SCALE);
    const steps = Math.max(1, Math.ceil(move.length() / (T.radius * 0.5)));
    const wasGrounded = this.grounded;
    this.grounded = false;
    this.hitTime -= dt;
    for (let i = 0; i < steps; i++) {
      this.pos.addScaledVector(move, 1 / steps);
      this.collide();
    }
    // Step down small ledges while walking.
    if (wasGrounded && !this.grounded && this.vel.y <= 0 && !this.hanging()) {
      const save = this.pos.clone();
      this.pos.y -= T.stepOffset;
      this.collide();
      if (!this.grounded) this.pos.copy(save);
    }
    this.sinceGrounded = this.grounded ? 0 : this.sinceGrounded + dt;
  }

  private jump() {
    const T = TUNING;
    const held = this.hands.filter((h) => h.held);
    let dir: THREE.Vector3;
    if (held.length) {
      const both = this.hands.every((h) => h.held);
      const cost = (T.climbJumpDrain / T.gripSeconds) * (both ? T.bothHandsJumpFactor : 1);
      for (const h of held) { h.grip = Math.max(0, h.grip - cost); this.release(h); }
      dir = this.climbDir.clone().normalize();
      this.events.push("climb-jump");
    } else {
      dir = UP.clone();
      this.events.push("jump");
    }
    if (this.vel.y < 0) this.vel.y = 0;
    this.vel.addScaledVector(dir, T.jumpHeight * -T.gravity);
    this.sinceGrounded = T.coyoteTime + 1;
  }

  private hands1(input: InputState, dt: number) {
    const T = TUNING;
    const want = { left: input.left, right: input.right };
    for (const h of this.hands) {
      const down = want[h.side];
      h.wait = Math.max(0, h.wait - dt);
      if (!down) h.locked = false;
      if (h.held && !down) this.release(h);
      if (!h.held && down && !h.locked && h.wait <= 0 && this.aim && h.grip * T.gripSeconds > T.dropAt) {
        h.held = true;
        h.point.copy(this.aim.point);
        h.kind = this.aim.kind;
        h.holdTime = 0;
        this.events.push(`grab-${h.side}`);
      }
      const secs = h.grip * T.gripSeconds;
      let next = secs;
      if (h.held) {
        h.holdTime += dt;
        const props = holdProps(h.kind);
        if (!this.grounded) next -= dt * props.strain;
        else next += dt * T.regenHangingGrounded;
        if (props.breaks && h.holdTime > 1.6) {
          this.broken.push(h.point.clone());
          this.release(h, true);
          this.events.push("break");
        }
      } else {
        h.holdTime = 0;
        next += dt * (this.grounded ? T.regenFreeGrounded : T.regenFreeAir);
      }
      h.grip = THREE.MathUtils.clamp(next / T.gripSeconds, 0, 1);
      if (h.held && h.grip * T.gripSeconds <= T.dropAt) {
        this.release(h, true);
        h.wait = T.regrabWait;
        this.events.push(`slip-${h.side}`);
      }
    }
  }

  private collide() {
    const T = TUNING;
    const center = this.pos.y - T.eyeAboveCenter;
    const half = T.height / 2 - T.radius;
    this.seg.start.set(this.pos.x, center - half, this.pos.z);
    this.seg.end.set(this.pos.x, center + half, this.pos.z);
    const c = this.world.resolveCapsule(this.seg, T.radius);
    if (c.lengthSq() === 0) return;
    this.pos.add(c);
    const n = c.clone().normalize();
    if (n.y > 0.55) this.grounded = true;
    else { this.hitNormal.copy(n); this.hitTime = 0.1; }
    const into = this.vel.dot(n);
    if (into < 0) this.vel.addScaledVector(n, -into);
  }

  private release(h: Hand, forced = false) {
    h.held = false;
    if (forced) h.locked = true;
  }

  /** A hold gave way (a piton worked loose): let go of it. */
  breakAt(p: THREE.Vector3) {
    for (const h of this.hands) {
      if (h.held && h.point.distanceToSquared(p) < 0.04) { this.release(h, true); this.events.push("loose"); }
    }
  }

  /** Food: AddGripStrength, in seconds of grip. */
  addGrip(seconds: number) {
    for (const h of this.hands) h.grip = Math.min(1, h.grip + seconds / TUNING.gripSeconds);
  }

  private isBroken(p: THREE.Vector3) {
    return this.broken.some((b) => b.distanceToSquared(p) < 0.25);
  }
}

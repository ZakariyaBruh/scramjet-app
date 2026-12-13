// Play mode: owns the player, HUD and camera while a run is active.

import * as THREE from "three";
import { CollisionWorld } from "./collision";
import { PlayInput } from "./input";
import { Player } from "./player";
import type { World } from "./world";
import { Hands, type HandArt } from "./hands";
import { settings } from "./settings";
import { LookBlender, applyPlayBrightness, patchObject, regionLook } from "./look";

/** Eye height above an entrance marker: half the 2.25 m body plus the 0.675 m eye offset. */
const SPAWN_ABOVE = 1.85;

export class PlayMode {
  readonly player: Player;
  private input: PlayInput;
  private hud: HTMLElement;
  private markers: THREE.Mesh[] = [];
  private hands?: Hands;
  private look: LookBlender;
  private startY: number;
  private best = 0;
  private checkpoint: { pos: THREE.Vector3; yaw: number };
  private message = { text: "", until: 0 };
  readonly collision: CollisionWorld;

  constructor(
    private world: World,
    private camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
    overlay: HTMLElement,
    private scene: THREE.Scene,
    onExit: () => void,
    art?: HandArt,
  ) {
    this.collision = new CollisionWorld(world.colliders);
    this.player = new Player(this.collision);
    this.input = new PlayInput(canvas, overlay);
    this.input.onExit = onExit;
    this.player.aimAssist = this.input.touch;

    const first = world.levels[0];
    patchObject(world.group);
    applyPlayBrightness(world.group);
    this.look = new LookBlender(scene, regionLook(first.info?.region));
    const spawn = first.entrance.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, SPAWN_ABOVE, 0));
    // Face into the level: the entrance's forward axis (+Z in Unity space).
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(first.entrance.getWorldQuaternion(new THREE.Quaternion()));
    const yaw = Math.atan2(-fwd.x, -fwd.z);
    this.checkpoint = { pos: spawn.clone(), yaw };
    this.player.spawn(spawn, yaw);
    this.startY = spawn.y;

    if (art) {
      this.hands = new Hands(art, camera);
      scene.add(this.hands.group);
    } else this.markers = this.player.hands.map((h) => {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 12, 8),
        new THREE.MeshBasicMaterial({ color: h.side === "left" ? 0xffd27a : 0x9fd3ff, depthTest: false }),
      );
      m.renderOrder = 10;
      m.visible = false;
      scene.add(m);
      return m;
    });

    this.hud = document.createElement("div");
    this.hud.className = art ? "hud game-hands" : "hud";
    this.hud.innerHTML = `
      <div class="crosshair"></div>
      <div class="top"><span class="height"></span><span class="level"></span></div>
      ${art ? "" : `<div class="grip left"><b>L</b><i></i></div>
      <div class="grip right"><b>R</b><i></i></div>`}
      <div class="msg"></div>
      <div class="help">${this.input.touch
        ? `Left stick: move · drag right side: look · ${settings.toggleGrab ? "tap L / R to grab or let go" : "hold L / R to grab"}`
        : "Click to capture mouse · WASD move · hold left / right mouse (or Q / E) to grab with each hand · Space jump · Esc to release mouse, Esc again to exit"}</div>`;
    overlay.append(this.hud);
    camera.fov = settings.fov; // the game's default is 90
    camera.near = 0.05;
    camera.far = 400;
    camera.updateProjectionMatrix();
    this.flash(`${world.levels.length} levels, ${this.collision.handholdCount ? "handholds ready" : "no handholds found"}`);
  }

  private flash(text: string, ms = 2500) { this.message = { text, until: performance.now() + ms }; }

  update(dt: number) {
    const p = this.player;
    const input = this.input.poll();
    p.update(dt, input);
    this.input.endFrame();

    for (const e of p.events) {
      if (e.startsWith("slip")) this.flash("Grip gave out!", 1200);
      if (e === "break") this.flash("The handhold broke!", 1200);
    }
    p.events.length = 0;

    // Checkpoint at each level entrance you climb past; respawn after a long fall.
    for (const lv of this.world.levels) {
      const ent = lv.entrance.getWorldPosition(new THREE.Vector3());
      if (ent.y > this.checkpoint.pos.y - 1.6 && p.pos.distanceTo(ent) < 3 && p.grounded) {
        this.checkpoint = { pos: ent.add(new THREE.Vector3(0, SPAWN_ABOVE, 0)), yaw: p.yaw };
        this.flash(`Checkpoint: ${lv.name}`);
      }
    }
    if (p.pos.y < this.checkpoint.pos.y - 60) {
      p.spawn(this.checkpoint.pos, this.checkpoint.yaw);
      this.flash("You fell. Back to the last checkpoint.");
    }

    this.camera.position.copy(p.pos);
    this.camera.quaternion.setFromEuler(new THREE.Euler(p.pitch, p.yaw, 0, "YXZ"));

    this.hands?.update(dt, p, input);
    this.markers.forEach((m, i) => {
      m.visible = p.hands[i].held;
      if (m.visible) m.position.copy(p.hands[i].point);
    });

    const height = p.pos.y - this.startY;
    this.best = Math.max(this.best, height);
    const q = <T extends HTMLElement>(s: string) => this.hud.querySelector<T>(s)!;
    q(".height").textContent = `${height.toFixed(0)} m  (best ${this.best.toFixed(0)} m)`;
    const level = this.currentLevel();
    q(".level").textContent = level?.name ?? "";
    this.look.update(dt, regionLook(level?.info?.region));
    q(".crosshair").classList.toggle("can-grab", !!p.aim);
    for (const h of this.hands ? [] : p.hands) {
      const el = q(`.grip.${h.side}`);
      el.querySelector<HTMLElement>("i")!.style.width = `${(h.grip * 100).toFixed(0)}%`;
      el.classList.toggle("held", h.held);
      el.classList.toggle("low", h.grip < 0.25);
    }
    const msg = q(".msg");
    msg.textContent = performance.now() < this.message.until ? this.message.text : "";
  }

  private currentLevel() {
    // The highest level whose entrance is below the player.
    let found = this.world.levels[0];
    for (const lv of this.world.levels) {
      if (lv.entrance.getWorldPosition(new THREE.Vector3()).y <= this.player.pos.y + 1) found = lv;
    }
    return found;
  }

  dispose() {
    this.input.dispose();
    this.hud.remove();
    for (const m of this.markers) this.scene.remove(m);
    this.hands?.dispose();
    this.look.dispose();
  }
}

// Play mode: owns the player, HUD and camera while a run is active.

import * as THREE from "three";
import { CollisionWorld } from "./collision";
import { PlayInput } from "./input";
import { Player } from "./player";
import type { PlacedLevel, World } from "./world";
import type { Gamemode } from "./generation";
import { type GameText, line, plain } from "./text";
import { Hands, type HandArt } from "./hands";
import { settings } from "./settings";
import { PauseMenu } from "./pause";
import { Carry } from "./carry";
import { insideItem, type WorldItem } from "./items";
import { LookBlender, applyPlayBrightness, patchObject, regionLook } from "./look";

/** Eye height above an entrance marker: half the 2.25 m body plus the 0.675 m eye offset. */
const SPAWN_ABOVE = 1.85;

// ENT_Player health and falling (from the player prefab and FallingDamage()).
const MAX_HEALTH = 5;
const HEALING_RATE = 0.25; // per second, once healDelay has passed
const HEAL_DELAY = 5;
const MAX_FALL = 50; // GetCurrentMaxFallDistance with no buffs
const FALL_SPEED = 3; // m/s downward before a fall is tracked

export interface PlayOptions {
  onExit: () => void;
  art?: HandArt;
  text?: GameText;
  mode?: Gamemode;
  /** Items lying in the levels (from loadItems). */
  items?: WorldItem[];
}

export class PlayMode {
  readonly player: Player;
  private input: PlayInput;
  private hud: HTMLElement;
  private markers: THREE.Mesh[] = [];
  private hands?: Hands;
  private look: LookBlender;
  private startY: number;
  private best = 0;
  /** Where "Try again" puts you: the run start, or the last save point (safe room). */
  private checkpoint: { pos: THREE.Vector3; yaw: number };
  private message = { text: "", until: 0 };
  private health = MAX_HEALTH;
  private healTimer = 0;
  private falling = false;
  private fallStart = 0;
  private fallHurt = 0;
  private dead = false;
  private menu!: PauseMenu;
  private onLockChange: () => void;
  private hurtFlash = 0;
  private current?: PlacedLevel;
  private visited = new Set<PlacedLevel>();
  private header: { queue: string[]; text: string; shown: number; hold: number; el: HTMLElement };
  private text?: GameText;
  private bagSlots: HTMLButtonElement[] = [];
  readonly collision: CollisionWorld;
  readonly carry: Carry;

  constructor(
    private world: World,
    private camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
    overlay: HTMLElement,
    private scene: THREE.Scene,
    opts: PlayOptions,
  ) {
    const { onExit, art } = opts;
    this.text = opts.text;
    // Items are picked up, so their colliders are not part of the world.
    const itemNodes = new Set((opts.items ?? []).map((it) => it.node));
    this.collision = new CollisionWorld(itemNodes.size ? world.colliders.filter((c) => !insideItem(c.node, itemNodes)) : world.colliders);
    this.player = new Player(this.collision);
    this.input = new PlayInput(canvas, overlay);
    this.input.onPause = () => this.pause(!this.menu.open);
    this.onLockChange = () => { if (!document.pointerLockElement && !this.dead) this.pause(true); };
    document.addEventListener("pointerlockchange", this.onLockChange);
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
    this.carry = new Carry(opts.items ?? [], this.player, this.collision, camera, scene, this.input, {
      heal: (n) => { this.health = Math.min(MAX_HEALTH, this.health + n); },
      flash: (t, ms) => this.flash(t, ms),
      prepare: (o) => { patchObject(o); applyPlayBrightness(o); },
    }, this.hands);

    this.hud = document.createElement("div");
    this.hud.className = `hud${art ? " game-hands" : ""}${this.input.touch ? " touch" : ""}`;
    this.hud.innerHTML = `
      <div class="crosshair"></div>
      <div class="top"><span class="height"></span><span class="level"></span><span class="roaches"></span></div>
      <div class="prompt"></div>
      ${art ? "" : `<div class="grip left"><b>L</b><i></i></div>
      <div class="grip right"><b>R</b><i></i></div>`}
      <div class="msg"></div>
      <div class="bag" hidden>
        <div class="bag-ring">
          <button class="bag-slot" data-i="0"></button>
          <button class="bag-slot" data-i="1"></button>
          <button class="bag-slot" data-i="2"></button>
          <button class="bag-slot" data-i="3"></button>
        </div>
        <p class="bag-hint">Tap a pouch to stash a held item, or take one out</p>
      </div>
      <div class="header"></div>
      <div class="hurt"></div>
      <div class="death" hidden>
        <h1>YOU DIED</h1>
        <p class="why"></p>
        <div class="buttons"><button class="again">Try again</button><button class="quit">Exit</button></div>
      </div>
      <div class="help">${this.input.touch
        ? `Left stick: move · drag right side: look · ❚❚ pause · ${settings.toggleGrab ? "tap L / R to grab or let go" : "hold L / R to grab"} · aim at an item and tap a hand to take it, again to use, Drop to drop it · Bag to stash or take items`
        : "Click to capture mouse · WASD move · hold left / right mouse (or Q / E) to grab with each hand · Space jump · look at an item and press a hand to take it, press again to use, G to drop · Tab to stash or take items · Esc to pause (settings, exit)"}</div>`;
    overlay.append(this.hud);
    this.menu = new PauseMenu(this.hud, {
      onResume: () => { this.pause(false); if (!this.input.touch) canvas.requestPointerLock?.(); },
      onExit,
      onChange: (key) => {
        if (key === "fov") { camera.fov = settings.fov; camera.updateProjectionMatrix(); }
        if (key === "brightness") applyPlayBrightness(world.group);
      },
    });
    camera.fov = settings.fov; // the game's default is 90
    camera.near = 0.05;
    camera.far = 400;
    camera.updateProjectionMatrix();
    this.header = { queue: [], text: "", shown: 0, hold: 0, el: this.hud.querySelector<HTMLElement>(".header")! };
    // CL_GameManager shows the mode's intro text at the start of a run ("ASCEND" without a mode).
    this.showHeader(opts.mode ? opts.mode.introText : "ASCEND");
    const death = this.hud.querySelector<HTMLElement>(".death")!;
    death.querySelector<HTMLElement>(".again")!.addEventListener("click", () => this.revive());
    death.querySelector<HTMLElement>(".quit")!.addEventListener("click", () => onExit());
    if (!this.collision.handholdCount) this.flash("No handholds found in these levels.");

    const bagEl = this.hud.querySelector<HTMLElement>(".bag")!;
    this.bagSlots = Array.from(bagEl.querySelectorAll<HTMLButtonElement>(".bag-slot"));
    this.bagSlots.forEach((btn, i) => btn.addEventListener("click", () => this.carry.tapPouch(i)));
    bagEl.addEventListener("click", (e) => { if (e.target === bagEl) this.input.setBag(false); });
  }

  /** UT_TextScrawl: type the text out, hold it for 3 s, then clear it. */
  private showHeader(text: string) {
    if (text.trim()) this.header.queue.push(text);
  }

  private updateHeader(dt: number) {
    const h = this.header;
    if (!h.text && h.queue.length) { h.text = h.queue.shift()!; h.shown = 0; h.hold = 3; }
    if (!h.text) { h.el.innerHTML = ""; return; }
    const lines = h.text.split("\n");
    const total = lines.join("").length;
    if (h.shown < total) h.shown = Math.min(total, h.shown + dt * 30);
    else if ((h.hold -= dt) <= 0) { h.text = ""; return; }
    let left = Math.floor(h.shown);
    h.el.replaceChildren(...lines.map((l, i) => {
      const d = document.createElement("div");
      d.className = i === 0 ? "big" : "sub";
      d.textContent = plain(l).slice(0, Math.max(0, left));
      left -= l.length;
      return d;
    }));
  }

  /** WorldLoader: a title card when you enter a new region or subregion. */
  private enterLevel(lv: PlacedLevel) {
    const prev = this.current;
    this.current = lv;
    const first = !this.visited.has(lv);
    this.visited.add(lv);
    if (lv.saveName && first) {
      this.checkpoint = { pos: lv.entrance.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, SPAWN_ABOVE, 0)), yaw: this.player.yaw };
      this.flash("Progress saved.");
    }
    const r = lv.info?.region, sub = lv.info?.subregion;
    if (!r || !sub || !first || !lv.showIntro) return;
    if (prev && prev.info?.region === r && prev.info?.subregion === sub) return;
    if (lv.intro) this.showHeader(lv.intro);
    else if (sub.showIntroText) this.showHeader(`${r.introText}\n${sub.introText}`);
  }

  private damage(amount: number, type: string) {
    if (this.dead) return;
    this.health -= amount;
    this.healTimer = HEAL_DELAY;
    this.hurtFlash = 1;
    if (this.health <= 0) this.kill(type);
  }

  private kill(type: string) {
    if (this.dead) return;
    this.dead = true;
    this.health = 0;
    // CL_GameManager: deathmessages line for the cause, else "basic".
    const why = line(this.text, "deathmessages", type) || line(this.text, "deathmessages", "basic", "Died");
    const death = this.hud.querySelector<HTMLElement>(".death")!;
    death.querySelector(".why")!.textContent = why;
    death.hidden = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private revive() {
    this.dead = false;
    this.health = MAX_HEALTH;
    this.healTimer = 0;
    this.falling = false;
    this.hud.querySelector<HTMLElement>(".death")!.hidden = true;
    this.player.spawn(this.checkpoint.pos, this.checkpoint.yaw);
  }

  /** ENT_Player.FallingDamage. */
  private fallDamage(dt: number) {
    const p = this.player;
    const vy = p.vel.y * 175;
    const hanging = p.hands.some((h) => h.held);
    if (vy < -FALL_SPEED && !hanging) {
      if (!this.falling) { this.fallStart = p.pos.y; this.falling = true; }
      const d = Math.max(this.fallStart - p.pos.y, 0);
      if (d > MAX_FALL) {
        if (this.fallHurt > 0) this.fallHurt -= dt;
        else { this.fallHurt = 1; this.damage(0.1, "falling"); }
        if (d > MAX_FALL * 4) this.kill("falling");
      } else this.fallHurt = 0;
      return;
    }
    if (this.falling) {
      const d = Math.max(this.fallStart - p.pos.y, 0);
      let amount = Math.ceil((d - (MAX_FALL + 10)) / 15) + 1;
      if (d > MAX_FALL) {
        if (!hanging && !p.grounded) amount /= 2;
        this.damage(amount, "falling");
      }
    }
    this.falling = false;
  }

  private flash(text: string, ms = 2500) { this.message = { text, until: performance.now() + ms }; }

  private pause(open: boolean) {
    if (this.dead) return;
    this.menu.show(open);
    if (open && document.pointerLockElement) document.exitPointerLock();
  }

  update(dt: number) {
    const p = this.player;
    const raw = this.input.poll();
    if (this.menu.open) { this.input.endFrame(); return; }
    const input = this.dead ? raw : this.carry.update(dt, raw);
    if (!this.dead) {
      p.update(dt, input);
      this.fallDamage(dt);
      if (this.healTimer > 0) this.healTimer -= dt;
      else this.health = Math.min(MAX_HEALTH, this.health + dt * HEALING_RATE);
    }
    this.input.endFrame();

    for (const e of p.events) {
      if (e.startsWith("slip")) this.flash("Grip gave out!", 1200);
      if (e === "break") this.flash("The handhold broke!", 1200);
    }
    p.events.length = 0;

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
    const free = p.hands.some((h, i) => !h.held && !this.carry.held[i]);
    q(".prompt").textContent = free && this.carry.target ? this.carry.target.def.name : "";
    q(".roaches").textContent = this.carry.roaches ? `${this.carry.roaches} roach${this.carry.roaches > 1 ? "es" : ""}` : "";
    q(".height").textContent = `${height.toFixed(0)} m  (best ${this.best.toFixed(0)} m)`;
    const level = this.currentLevel();
    if (level !== this.current) this.enterLevel(level);
    q(".level").textContent = level?.name ?? "";
    this.updateHeader(dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.5);
    // damageFX: the world tints red as health drops and on each hit.
    q(".hurt").style.opacity = String(Math.min(0.6, this.hurtFlash * 0.5 + (1 - this.health / MAX_HEALTH) * 0.35));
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
    (q(".bag") as HTMLElement).hidden = !this.carry.bagOpen;
    if (this.carry.bagOpen) this.carry.bag.pouches.forEach((pouch, i) => {
      const top = pouch.items[0];
      this.bagSlots[i].textContent = top ? `${top.def.name}${pouch.items.length > 1 ? ` x${pouch.items.length}` : ""}` : "";
    });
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
    document.removeEventListener("pointerlockchange", this.onLockChange);
    this.input.dispose();
    this.hud.remove();
    for (const m of this.markers) this.scene.remove(m);
    this.hands?.dispose();
    this.look.dispose();
    this.carry.dispose();
  }
}

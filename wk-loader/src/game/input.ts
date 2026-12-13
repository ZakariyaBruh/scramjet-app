// Play-mode input: mouse + keyboard with pointer lock, or touch controls on tablets.

import { settings } from "./settings";

export interface InputState {
  move: { x: number; y: number }; // x = strafe, y = forward, each -1..1
  look: { dx: number; dy: number }; // accumulated since last read, in radians-ish units
  left: boolean; // left hand grab held
  right: boolean; // right hand grab held
  jump: boolean; // pressed this frame
  sprint: boolean;
  drop: boolean; // drop a held item, pressed this frame
  bag: boolean; // the pouch/bag storage screen is open (toggled)
}

export class PlayInput {
  readonly state: InputState = { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, left: false, right: false, jump: false, sprint: false, drop: false, bag: false };
  private keys = new Set<string>();
  private touchUI?: HTMLElement;
  private stick?: { id: number; x: number; y: number };
  private lookTouch?: { id: number; x: number; y: number };
  private disposers: (() => void)[] = [];
  readonly touch: boolean;
  /** Esc without the mouse captured, or the touch pause button. */
  onPause?: () => void;

  constructor(canvas: HTMLCanvasElement, private overlay: HTMLElement) {
    this.touch = matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;
    this.on(window, "keydown", (e: KeyboardEvent) => {
      this.keys.add(e.code);
      if (e.code === "Space") { this.state.jump = true; e.preventDefault(); }
      if (e.code === "KeyG" && !e.repeat) this.state.drop = true;
      if (e.code === "Escape" && !document.pointerLockElement) this.onPause?.();
      if (e.code === "Tab") { e.preventDefault(); if (!e.repeat) this.setBag(!this.state.bag); return; }
      if (e.repeat) return;
      if (e.code === "KeyQ") this.hand("left", true);
      if (e.code === "KeyE") this.hand("right", true);
    });
    this.on(window, "keyup", (e: KeyboardEvent) => {
      this.keys.delete(e.code);
      if (e.code === "KeyQ") this.hand("left", false);
      if (e.code === "KeyE") this.hand("right", false);
    });
    this.on(window, "blur", () => { this.keys.clear(); this.state.left = this.state.right = false; });
    this.on(canvas, "mousedown", (e: MouseEvent) => {
      if (!document.pointerLockElement) { canvas.requestPointerLock?.(); return; }
      if (e.button === 0) this.hand("left", true);
      if (e.button === 2) this.hand("right", true);
    });
    this.on(window, "mouseup", (e: MouseEvent) => {
      if (e.button === 0) this.hand("left", false);
      if (e.button === 2) this.hand("right", false);
    });
    this.on(canvas, "contextmenu", (e: Event) => e.preventDefault());
    this.on(document, "mousemove", (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return;
      this.state.look.dx += e.movementX * 0.0022 * settings.sensitivity;
      this.state.look.dy += e.movementY * 0.0022 * settings.sensitivity;
    });
    if (this.touch) this.buildTouchUI();
  }

  /** A hand button went down or up. With toggleGrab, each press flips the hand, like the game. */
  private hand(side: "left" | "right", down: boolean) {
    if (settings.toggleGrab) { if (down) this.state[side] = !this.state[side]; }
    else this.state[side] = down;
    this.touchUI?.querySelector(side === "left" ? ".hand-l" : ".hand-r")?.classList.toggle("down", this.state[side]);
  }

  private on<E extends Event>(t: EventTarget, type: string, fn: (e: E) => void) {
    const h = fn as EventListener;
    t.addEventListener(type, h, { passive: false });
    this.disposers.push(() => t.removeEventListener(type, h));
  }

  /** Read and reset per-frame values. */
  poll(): InputState {
    const k = this.keys;
    if (!this.stick) {
      this.state.move.x = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0);
      this.state.move.y = (k.has("KeyW") ? 1 : 0) - (k.has("KeyS") ? 1 : 0);
    }
    this.state.sprint = k.has("ShiftLeft") || k.has("ShiftRight");
    return this.state;
  }

  endFrame() {
    this.state.look.dx = this.state.look.dy = 0;
    this.state.jump = false;
    this.state.drop = false;
  }

  /** Let go of a hand button (after it picked up or used an item). */
  clearHand(side: "left" | "right") { this.state[side] = false; }

  /** Open or close the bag screen (Tab, the touch button, or tapping its backdrop). */
  setBag(open: boolean) {
    this.state.bag = open;
    this.touchUI?.querySelector(".bag")?.classList.toggle("down", open);
  }

  private buildTouchUI() {
    const ui = document.createElement("div");
    ui.className = "touch-ui";
    ui.innerHTML = `
      <div class="stick-zone"><div class="stick"><div class="knob"></div></div></div>
      <div class="look-zone"></div>
      <button class="tbtn hand-l">L</button>
      <button class="tbtn hand-r">R</button>
      <button class="tbtn jump">Jump</button>
      <button class="tbtn drop">Drop</button>
      <button class="tbtn bag">Bag</button>
      <button class="tbtn pause" aria-label="Pause">❚❚</button>`;
    this.overlay.append(ui);
    this.touchUI = ui;
    const knob = ui.querySelector<HTMLElement>(".knob")!;
    const stickZone = ui.querySelector<HTMLElement>(".stick-zone")!;
    const lookZone = ui.querySelector<HTMLElement>(".look-zone")!;

    this.on(stickZone, "touchstart", (e: TouchEvent) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      this.stick = { id: t.identifier, x: t.clientX, y: t.clientY };
    });
    this.on(lookZone, "touchstart", (e: TouchEvent) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      this.lookTouch = { id: t.identifier, x: t.clientX, y: t.clientY };
    });
    this.on(window, "touchmove", (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (this.stick && t.identifier === this.stick.id) {
          const dx = t.clientX - this.stick.x, dy = t.clientY - this.stick.y;
          const raw = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
          const len = Math.min(50, raw);
          knob.style.transform = `translate(${Math.cos(a) * len}px, ${Math.sin(a) * len}px)`;
          // Small deadzone so a thumb resting near center doesn't drift the player.
          const mag = raw < 8 ? 0 : len / 50;
          this.state.move.x = Math.cos(a) * mag;
          this.state.move.y = -Math.sin(a) * mag;
        } else if (this.lookTouch && t.identifier === this.lookTouch.id) {
          this.state.look.dx += (t.clientX - this.lookTouch.x) * 0.006 * settings.sensitivity;
          this.state.look.dy += (t.clientY - this.lookTouch.y) * 0.006 * settings.sensitivity;
          this.lookTouch.x = t.clientX; this.lookTouch.y = t.clientY;
        }
      }
    });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (this.stick && t.identifier === this.stick.id) {
          this.stick = undefined; this.state.move.x = this.state.move.y = 0; knob.style.transform = "";
        }
        if (this.lookTouch && t.identifier === this.lookTouch.id) this.lookTouch = undefined;
      }
    };
    this.on(window, "touchend", end);
    this.on(window, "touchcancel", end);

    for (const side of ["left", "right"] as const) {
      const b = ui.querySelector<HTMLElement>(side === "left" ? ".hand-l" : ".hand-r")!;
      this.on(b, "touchstart", (e: Event) => { e.preventDefault(); this.hand(side, true); });
      this.on(b, "touchend", (e: Event) => { e.preventDefault(); this.hand(side, false); });
      this.on(b, "touchcancel", () => this.hand(side, false));
    }
    const jump = ui.querySelector<HTMLElement>(".jump")!;
    this.on(jump, "touchstart", (e: Event) => { e.preventDefault(); this.state.jump = true; });
    const drop = ui.querySelector<HTMLElement>(".drop")!;
    this.on(drop, "touchstart", (e: Event) => { e.preventDefault(); this.state.drop = true; });
    const bag = ui.querySelector<HTMLElement>(".bag")!;
    this.on(bag, "touchstart", (e: Event) => { e.preventDefault(); this.setBag(!this.state.bag); });
    this.on(ui.querySelector(".pause")!, "click", () => this.onPause?.());
  }

  dispose() {
    this.disposers.forEach((d) => d());
    this.touchUI?.remove();
    if (document.pointerLockElement) document.exitPointerLock();
  }
}

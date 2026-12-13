// The in-game pause menu with the settings the game's own menu offers.
import { settings, saveSettings, type Settings } from "./settings";

type Row =
  | { key: keyof Settings; label: string; kind: "toggle" }
  | { key: keyof Settings; label: string; kind: "range"; min: number; max: number; step: number };

const ROWS: Row[] = [
  { key: "toggleGrab", label: "Toggle grab", kind: "toggle" },
  { key: "fov", label: "Field of view", kind: "range", min: 60, max: 120, step: 1 },
  { key: "sensitivity", label: "Look sensitivity", kind: "range", min: 0.2, max: 3, step: 0.05 },
  { key: "handBob", label: "Hand bob", kind: "range", min: 0, max: 2, step: 0.1 },
  { key: "brightness", label: "Brightness", kind: "range", min: 0.5, max: 2, step: 0.05 },
  { key: "ditherEffect", label: "Colour dither", kind: "toggle" },
  { key: "vertexJitter", label: "Vertex jitter", kind: "toggle" },
];

export class PauseMenu {
  readonly el: HTMLElement;
  open = false;

  constructor(parent: HTMLElement, opts: { onResume: () => void; onExit: () => void; onChange: (key: keyof Settings) => void }) {
    const el = document.createElement("div");
    el.className = "pause";
    el.hidden = true;
    el.innerHTML = `<div class="panel">
      <h1>PAUSED</h1>
      <div class="settings"></div>
      <div class="buttons"><button class="resume">Resume</button><button class="quit">Exit</button></div>
    </div>`;
    const list = el.querySelector<HTMLElement>(".settings")!;
    for (const row of ROWS) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      const value = document.createElement("span");
      value.className = "val";
      if (row.kind === "toggle") {
        input.type = "checkbox";
        input.checked = settings[row.key] as boolean;
      } else {
        input.type = "range";
        Object.assign(input, { min: row.min, max: row.max, step: row.step });
        input.value = String(settings[row.key]);
        value.textContent = String(settings[row.key]);
      }
      input.addEventListener("input", () => {
        const v = row.kind === "toggle" ? input.checked : +input.value;
        (settings as unknown as Record<string, unknown>)[row.key] = v;
        if (row.kind === "range") value.textContent = input.value;
        saveSettings();
        opts.onChange(row.key);
      });
      label.append(row.label, input, value);
      list.append(label);
    }
    el.querySelector(".resume")!.addEventListener("click", () => opts.onResume());
    el.querySelector(".quit")!.addEventListener("click", () => opts.onExit());
    parent.append(el);
    this.el = el;
  }

  show(open: boolean) {
    this.open = open;
    this.el.hidden = !open;
  }
}

// Player settings that mirror options in the game's own settings menu
// (SettingsManager), saved in this browser.

export interface Settings {
  /** Tap a hand button to grab, tap again to let go (the game's "toggleGrab"). */
  toggleGrab: boolean;
  /** Vertical field of view in degrees ("playerFOV", default 90). */
  fov: number;
  /** Hand bob strength ("handbobMultiplier"). */
  handBob: number;
  /** Look sensitivity multiplier. */
  sensitivity: number;
  /** Colour dithering ("ditherEffect"). */
  ditherEffect: boolean;
  /** Vertex snapping ("vertexJitter"). */
  vertexJitter: boolean;
  /** Brightness ("brightness", default 1). */
  brightness: number;
}

const KEY = "wk.settings";
const touch = typeof window !== "undefined" && (matchMedia("(pointer: coarse)").matches || "ontouchstart" in window);

export const settings: Settings = {
  toggleGrab: touch,
  fov: 90,
  handBob: 1,
  sensitivity: 1,
  ditherEffect: true,
  vertexJitter: true,
  brightness: 1,
  ...(() => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } })(),
};

export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage blocked */ }
}

// The game's look, driven by each region's FXData (M_Region.fxData): near-black
// distance fog, colour reduced to a few dithered levels per channel, and
// vertices snapped to a coarse screen grid ("roundVerts"). The game does this in
// its own shaders from these values; here the same inputs drive patched three.js
// materials, so no extra full-screen pass (or its memory) is needed.

import * as THREE from "three";
import type { Region } from "./generation";
import { settings } from "./settings";

export interface Look {
  fog: THREE.Color;
  fogDensity: number;
  ditherLevels: number;
  roundVerts: number;
  worldBright: number;
}

/** Fallback when a level has no region (single-level modes). */
export const DEFAULT_LOOK: Look = { fog: new THREE.Color(0.005, 0.005, 0.005), fogDensity: 0.05, ditherLevels: 32, roundVerts: 200, worldBright: 0.05 };

export function regionLook(region: Region | undefined): Look {
  const fx = region?.useCustomFXSettings ? region.fxData : undefined;
  if (!fx) return DEFAULT_LOOK;
  const c = fx.affectFog ? fx.fog : region!.fogColor;
  return {
    fog: new THREE.Color().setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace),
    fogDensity: fx.affectFog ? fx.fogMultiplier : DEFAULT_LOOK.fogDensity,
    ditherLevels: fx.affectGeneral ? Math.max(2, Math.round(fx.ditherLevels)) : DEFAULT_LOOK.ditherLevels,
    roundVerts: fx.affectGeneral ? fx.roundVerts : DEFAULT_LOOK.roundVerts,
    worldBright: fx.affectLighting ? fx.worldBright : DEFAULT_LOOK.worldBright,
  };
}

/** Shared uniforms for every patched material. */
export const lookUniforms = {
  uDitherLevels: { value: 32 },
  uDither: { value: 1 },
  uRound: { value: 200 },
  uJitter: { value: 1 },
};

const BAYER = `
float wkBayer(vec2 p) {
  ivec2 i = ivec2(mod(p, 4.0));
  int idx = i.x + i.y * 4;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[idx]) + 0.5) / 16.0;
}`;

/** Add the game's dither and vertex snapping to a material (idempotent). */
export function patchMaterial(m: THREE.Material) {
  if (m.userData.wkLook) return;
  m.userData.wkLook = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    prev?.call(m, shader, renderer);
    Object.assign(shader.uniforms, lookUniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uRound;\nuniform float uJitter;")
      .replace("#include <project_vertex>", `#include <project_vertex>
  if (uJitter > 0.5 && uRound > 0.0) {
    vec2 snap = vec2(uRound) * vec2(1.0, 0.75);
    gl_Position.xy = floor(gl_Position.xy / gl_Position.w * snap + 0.5) / snap * gl_Position.w;
  }`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uDitherLevels;\nuniform float uDither;${BAYER}`)
      .replace("#include <dithering_fragment>", `#include <dithering_fragment>
  if (uDither > 0.5) {
    float L = uDitherLevels - 1.0;
    gl_FragColor.rgb = floor(gl_FragColor.rgb * L + wkBayer(gl_FragCoord.xy)) / L;
  }`);
  };
  m.customProgramCacheKey = () => "wkLook";
  m.needsUpdate = true;
}

export function patchObject(root: THREE.Object3D) {
  root.traverse((o) => {
    const mat = (o as THREE.Mesh).material;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) patchMaterial(m);
  });
}

/** Blends the scene's fog and dither toward the current region, like FXManager.BlendFXData. */
export class LookBlender {
  readonly fog: THREE.FogExp2;
  private cur: Look;
  private prevBackground: THREE.Scene["background"];
  constructor(private scene: THREE.Scene, start: Look) {
    this.prevBackground = scene.background;
    this.cur = { ...start, fog: start.fog.clone() };
    this.fog = new THREE.FogExp2(start.fog.clone(), start.fogDensity);
    scene.fog = this.fog;
    scene.background = this.fog.color;
    this.apply();
  }

  update(dt: number, target: Look) {
    const k = Math.min(1, dt);
    this.cur.fog.lerp(target.fog, k);
    this.cur.fogDensity += (target.fogDensity - this.cur.fogDensity) * k;
    this.cur.ditherLevels += (target.ditherLevels - this.cur.ditherLevels) * k;
    this.cur.roundVerts = target.roundVerts;
    this.cur.worldBright += (target.worldBright - this.cur.worldBright) * k;
    this.apply();
  }

  get worldBright() { return this.cur.worldBright; }

  private apply() {
    this.fog.color.copy(this.cur.fog);
    this.fog.density = this.cur.fogDensity;
    lookUniforms.uDitherLevels.value = Math.round(this.cur.ditherLevels);
    lookUniforms.uRound.value = this.cur.roundVerts;
    lookUniforms.uDither.value = settings.ditherEffect ? 1 : 0;
    lookUniforms.uJitter.value = settings.vertexJitter ? 1 : 0;
  }

  dispose() {
    if (this.scene.fog === this.fog) this.scene.fog = null;
    if (this.scene.background === this.fog.color) this.scene.background = this.prevBackground;
  }
}

/**
 * Baked-light strength in play. 1 matches Unity's lightmap scale; 0.8 matched the
 * player's own recording of the same rooms, times the brightness setting.
 */
export function applyPlayBrightness(root: THREE.Object3D) {
  const k = Math.PI * 0.8 * settings.brightness;
  root.traverse((o) => {
    const mat = (o as THREE.Mesh).material;
    if (!mat) return;
    for (const m of [mat].flat() as THREE.MeshBasicMaterial[]) if (m.userData.baked) m.lightMapIntensity = k;
  });
}

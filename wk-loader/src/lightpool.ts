// Levels contain dozens to hundreds of lights. three.js recompiles shaders when the
// number of lights changes and slows down with many, so we keep a fixed pool of point
// lights and move them to the level lights nearest the viewer.

import * as THREE from "three";

interface Source { position: THREE.Vector3; color: THREE.Color; intensity: number; range: number }

export class LightPool {
  readonly group = new THREE.Group();
  private pool: THREE.PointLight[] = [];
  private sources: Source[] = [];
  private last = -Infinity;
  brightness = 1;

  constructor(size = 8) {
    for (let i = 0; i < size; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 1, 1);
      this.pool.push(l);
      this.group.add(l);
    }
  }

  /** Take over the lights under `root`: record them and remove them from the scene. */
  adopt(lights: THREE.Light[]) {
    this.sources = [];
    for (const l of lights) {
      l.updateWorldMatrix(true, false);
      this.sources.push({
        position: l.getWorldPosition(new THREE.Vector3()),
        color: l.color.clone(),
        intensity: l.userData.baseIntensity ?? l.intensity,
        range: l.userData.range ?? 10,
      });
      l.removeFromParent();
    }
    this.last = -Infinity;
  }

  update(viewer: THREE.Vector3, now: number) {
    if (now - this.last < 250) return;
    this.last = now;
    const ranked = this.sources
      .map((s) => ({ s, d: s.position.distanceTo(viewer) - s.range }))
      .sort((a, b) => a.d - b.d);
    this.pool.forEach((l, i) => {
      const r = ranked[i];
      if (!r) { l.intensity = 0; return; }
      l.position.copy(r.s.position);
      l.color.copy(r.s.color);
      l.intensity = r.s.intensity * this.brightness;
      l.distance = r.s.range;
    });
  }
}

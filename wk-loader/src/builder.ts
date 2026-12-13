// Builds three.js object trees from Unity scenes and prefabs.

import * as THREE from "three";
import type { GameLibrary } from "./unity/library";
import type { SerializedFile, PPtr } from "./unity/serialized";
import { decodeMesh, builtinMesh, type DecodedMesh } from "./unity/mesh";
import { decodeTexture, HAS_ALPHA, type TextureCaps } from "./unity/texture";
import type { UObj } from "./unity/typetree";

const CID = { GameObject: 1, Transform: 4, MeshRenderer: 23, MeshFilter: 33, RectTransform: 224 } as const;

export interface BuildStats { objects: number; renderers: number; skipped: number; missingMeshes: number }

export interface RootEntry { name: string; transformID: bigint; children: number }

export class SceneBuilder {
  private meshes = new Map<string, Promise<DecodedMesh | undefined>>();
  private materials = new Map<string, Promise<THREE.Material>>();
  private textures = new Map<string, Promise<THREE.Texture | undefined>>();
  private fallback = new THREE.MeshLambertMaterial({ color: 0x8a8a8a });

  constructor(private lib: GameLibrary, private caps: TextureCaps) {}

  /** Resolve a PPtr to (file, pathID) without reading the object. */
  private async locate(from: SerializedFile, ptr: PPtr): Promise<{ file?: SerializedFile; ext: string; id: bigint }> {
    if (ptr.m_FileID === 0) return { file: from, ext: from.name, id: ptr.m_PathID };
    const ext = from.externals[ptr.m_FileID - 1] ?? "";
    return { file: await this.lib.open(ext), ext, id: ptr.m_PathID };
  }

  private getMesh(from: SerializedFile, ptr: PPtr): Promise<DecodedMesh | undefined> {
    return (async () => {
      if (!ptr || ptr.m_PathID === 0n) return undefined;
      const { file, ext, id } = await this.locate(from, ptr);
      const k = `${ext}:${id}`;
      let p = this.meshes.get(k);
      if (!p) {
        p = (async () => {
          if (ext.endsWith("unity default resources")) return builtinMesh(id);
          const m = await file?.read(id);
          return m ? decodeMesh(this.lib, m).catch((e) => { console.warn("mesh", m.m_Name, e); return undefined; }) : undefined;
        })();
        this.meshes.set(k, p);
      }
      return p;
    })();
  }

  private getTexture(from: SerializedFile, ptr: PPtr): Promise<THREE.Texture | undefined> {
    return (async () => {
      if (!ptr || ptr.m_PathID === 0n) return undefined;
      const { file, ext, id } = await this.locate(from, ptr);
      const k = `${ext}:${id}`;
      let p = this.textures.get(k);
      if (!p) {
        p = (async () => {
          const t = await file?.read(id).catch(() => undefined);
          if (!t || t.__classID !== 28) return undefined;
          const tex = await decodeTexture(this.lib, t, this.caps).catch((e) => { console.warn("texture", t.m_Name, e); return undefined; });
          if (tex) tex.userData.hasAlpha = HAS_ALPHA.has(t.m_TextureFormat);
          return tex;
        })();
        this.textures.set(k, p);
      }
      return p;
    })();
  }

  private getMaterial(from: SerializedFile, ptr: PPtr): Promise<THREE.Material> {
    return (async () => {
      if (!ptr || ptr.m_PathID === 0n) return this.fallback;
      const { file, ext, id } = await this.locate(from, ptr);
      const k = `${ext}:${id}`;
      let p = this.materials.get(k);
      if (!p) {
        p = (async () => {
          const m = file && (await file.read(id).catch(() => undefined));
          if (!m || m.__classID !== 21) return this.fallback;
          return this.makeMaterial(file!, m);
        })();
        this.materials.set(k, p);
      }
      return p;
    })();
  }

  private async makeMaterial(file: SerializedFile, m: UObj): Promise<THREE.Material> {
    const props = m.m_SavedProperties;
    const texEnvs = new Map<string, UObj>(props.m_TexEnvs);
    const colors = new Map<string, UObj>(props.m_Colors);
    const floats = new Map<string, number>(props.m_Floats);

    const mat = new THREE.MeshLambertMaterial({ name: m.m_Name });
    const c = colors.get("_Color") ?? colors.get("_BaseColor");
    if (c) { mat.color.setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace); mat.opacity = c.a; }

    const mainEnv = texEnvs.get("_MainTex") ?? texEnvs.get("_BaseMap");
    if (mainEnv) {
      const tex = await this.getTexture(file, mainEnv.m_Texture);
      if (tex) {
        const t = tex.clone();
        t.repeat.set(mainEnv.m_Scale.x, mainEnv.m_Scale.y);
        t.offset.set(mainEnv.m_Offset.x, mainEnv.m_Offset.y);
        t.needsUpdate = true;
        mat.map = t;
        if (tex.userData.hasAlpha) mat.alphaTest = 0.5;
      }
    }

    const e = colors.get("_EmissionColor");
    const emissionOn = (m.m_ValidKeywords as string[]).includes("_EMISSION") || (floats.get("_Emission") ?? 0) > 0;
    if (e && emissionOn && (e.r + e.g + e.b) > 0.01) {
      mat.emissive.setRGB(e.r, e.g, e.b, THREE.SRGBColorSpace);
      const envE = texEnvs.get("_EmissionMap") ?? texEnvs.get("_Emission") ?? texEnvs.get("_EmissiveTex");
      const et = envE && (await this.getTexture(file, envE.m_Texture));
      if (et) mat.emissiveMap = et;
    }
    if (/transparent|fade|glass|additive/i.test(m.m_Name) || (m.m_CustomRenderQueue ?? -1) >= 3000) {
      mat.transparent = true;
      mat.depthWrite = false;
    }
    return mat;
  }

  /** Root objects of a prefab-holding asset file, for browsing. */
  async listRoots(file: SerializedFile, onProgress?: (done: number, total: number) => void): Promise<RootEntry[]> {
    const transforms = [...file.objectsOfClass(CID.Transform), ...file.objectsOfClass(CID.RectTransform)];
    const out: RootEntry[] = [];
    let done = 0;
    for (const info of transforms) {
      const t = await file.read(info.pathID);
      if (++done % 2000 === 0) onProgress?.(done, transforms.length);
      if (t.m_Father.m_PathID !== 0n) continue;
      const go = await file.read(t.m_GameObject.m_PathID);
      out.push({ name: go?.m_Name ?? "?", transformID: info.pathID, children: t.m_Children.length });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Build a scene file (all roots) or a single prefab (one root transform).
   * Returns a group in three.js (right-handed) space.
   */
  async build(file: SerializedFile, rootTransform?: bigint, onProgress?: (msg: string) => void): Promise<{ group: THREE.Group; stats: BuildStats }> {
    const stats: BuildStats = { objects: 0, renderers: 0, skipped: 0, missingMeshes: 0 };
    const group = new THREE.Group();
    group.name = file.name;
    const nodes = new Map<bigint, THREE.Object3D>();

    // Collect transforms: the whole file, or one prefab's subtree.
    const ids: bigint[] = [];
    if (rootTransform === undefined) {
      for (const o of file.objectsOfClass(CID.Transform)) ids.push(o.pathID);
      for (const o of file.objectsOfClass(CID.RectTransform)) ids.push(o.pathID);
    } else {
      const stack = [rootTransform];
      while (stack.length) {
        const id = stack.pop()!;
        ids.push(id);
        const t = await file.read(id);
        for (const c of t?.m_Children ?? []) if (c.m_FileID === 0) stack.push(c.m_PathID);
      }
    }

    const transforms = new Map<bigint, UObj>();
    for (const id of ids) {
      const t = await file.read(id);
      if (!t) continue;
      transforms.set(id, t);
      const o = new THREE.Object3D();
      const p = t.m_LocalPosition, q = t.m_LocalRotation, s = t.m_LocalScale;
      o.position.set(-p.x, p.y, p.z);
      o.quaternion.set(q.x, -q.y, -q.z, q.w);
      o.scale.set(s.x, s.y, s.z);
      nodes.set(id, o);
    }
    for (const [id, t] of transforms) {
      const o = nodes.get(id)!;
      const father = id === rootTransform ? undefined : nodes.get(t.m_Father.m_PathID);
      (father ?? group).add(o);
    }
    onProgress?.(`${transforms.size} objects, loading meshes…`);

    let n = 0;
    const jobs: Promise<void>[] = [];
    for (const [id, t] of transforms) {
      const go = await file.read(t.m_GameObject.m_PathID);
      if (!go) continue;
      stats.objects++;
      const node = nodes.get(id)!;
      node.name = go.m_Name;
      if (!go.m_IsActive) node.visible = false;

      let filter: UObj | undefined, renderer: UObj | undefined;
      for (const c of go.m_Component) {
        const ptr: PPtr = c.component;
        if (ptr.m_FileID !== 0) continue;
        const cls = file.objects.get(ptr.m_PathID)?.classID;
        if (cls === CID.MeshFilter) filter = await file.read(ptr.m_PathID);
        else if (cls === CID.MeshRenderer) renderer = await file.read(ptr.m_PathID);
      }
      if (!filter || !renderer) continue;
      if (!renderer.m_Enabled) { stats.skipped++; continue; }

      jobs.push(this.attachRenderer(file, filter, renderer, node, group, nodes, stats).then(() => {
        if (++n % 200 === 0) onProgress?.(`meshes ${n}/${jobs.length}`);
      }));
    }
    await Promise.all(jobs);
    return { group, stats };
  }

  private async attachRenderer(
    file: SerializedFile, filter: UObj, renderer: UObj, node: THREE.Object3D,
    group: THREE.Group, nodes: Map<bigint, THREE.Object3D>, stats: BuildStats,
  ) {
    const decoded = await this.getMesh(file, filter.m_Mesh);
    if (!decoded) { stats.missingMeshes++; return; }
    const materials: THREE.Material[] = await Promise.all(
      (renderer.m_Materials as PPtr[]).map((p) => this.getMaterial(file, p)),
    );

    const sb = renderer.m_StaticBatchInfo;
    const batched = sb.subMeshCount > 0;
    const first = batched ? sb.firstSubMesh : 0;
    const count = batched ? sb.subMeshCount : decoded.submeshes.length;

    // Share the vertex/index buffers; only the draw ranges differ per renderer.
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(decoded.geometry.attributes)) g.setAttribute(name, attr);
    g.setIndex(decoded.geometry.index);
    g.boundingSphere = decoded.geometry.boundingSphere;
    for (let i = 0; i < count; i++) {
      const sm = decoded.submeshes[first + i];
      if (sm && sm.count) g.addGroup(sm.start, sm.count, Math.min(i, Math.max(0, materials.length - 1)));
    }
    if (g.groups.length === 0) return;
    if (batched) g.computeBoundingSphere();

    const mesh = new THREE.Mesh(g, materials.length ? materials : [this.fallback]);
    mesh.name = node.name;
    stats.renderers++;
    if (batched) {
      // Static-batched geometry is already in world space (or relative to the batch root).
      const root = renderer.m_StaticBatchRoot.m_PathID !== 0n ? nodes.get(renderer.m_StaticBatchRoot.m_PathID) : undefined;
      mesh.visible = node.visible;
      (root ?? group).add(mesh);
      if (!root && node.parent) {
        // Keep it hidden if any ancestor is inactive.
        let p: THREE.Object3D | null = node;
        while (p) { if (!p.visible) { mesh.visible = false; break; } p = p.parent; }
      }
    } else {
      node.add(mesh);
    }
  }
}

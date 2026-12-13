// Builds three.js object trees from Unity scenes and prefabs, and collects the
// data play mode needs: colliders, lights and script components.

import * as THREE from "three";
import type { GameLibrary } from "./unity/library";
import type { SerializedFile, PPtr } from "./unity/serialized";
import { BinaryReader } from "./unity/binary";
import { decodeMesh, builtinMesh, type DecodedMesh } from "./unity/mesh";
import { decodeTexture, HAS_ALPHA, type TextureCaps } from "./unity/texture";
import type { UObj } from "./unity/typetree";

const CID = {
  GameObject: 1, Transform: 4, MeshRenderer: 23, MeshFilter: 33, MeshCollider: 64, BoxCollider: 65,
  Light: 108, MonoBehaviour: 114, SphereCollider: 135, CapsuleCollider: 136, SkinnedMeshRenderer: 137,
  RectTransform: 224,
} as const;

export interface BuildStats { objects: number; renderers: number; skipped: number; missingMeshes: number; colliders: number; lights: number; lightmapped: number }

export interface RootEntry { name: string; transformID: bigint; children: number; scripts?: string[] }

export interface ColliderInfo {
  kind: "box" | "sphere" | "capsule" | "mesh";
  node: THREE.Object3D;
  center: THREE.Vector3;
  size: THREE.Vector3; // box
  radius: number; height: number; direction: number; // sphere / capsule
  mesh?: DecodedMesh;
  handhold: string | undefined; // handhold script class, if any
  trigger: boolean;
}

export interface ScriptInfo { className: string; node: THREE.Object3D; mb: UObj; file: SerializedFile }

export interface BuildResult {
  group: THREE.Group;
  stats: BuildStats;
  /** Transform path ID -> object. */
  nodes: Map<bigint, THREE.Object3D>;
  colliders: ColliderInfo[];
  scripts: ScriptInfo[];
  lights: THREE.Light[];
}

// ColorSetting.yellow (DarkMachineCrayons.yellow = 0xFFFF00FF): the game paints handholds
// with a shared, recolourable material (FXManager.GetSharedHandholdMaterial) so they read
// against the wall; a modest emissive tint stands in for that shimmer.
const HANDHOLD_TINT = new THREE.Color(0xffe400);
function tintHandhold(mesh: THREE.Mesh) {
  const tint = (m: THREE.Material) => {
    if (!("emissive" in m)) return m;
    const c = m.clone() as THREE.MeshLambertMaterial;
    c.emissive = HANDHOLD_TINT;
    c.emissiveIntensity = 0.8;
    return c;
  };
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tint) : tint(mesh.material);
}

/** True if this object and all its ancestors are active. */
export function activeInHierarchy(o: THREE.Object3D | null): boolean {
  for (; o; o = o.parent) if (o.userData.inactive) return false;
  return true;
}

export class SceneBuilder {
  private meshes = new Map<string, Promise<DecodedMesh | undefined>>();
  private materials = new Map<string, Promise<THREE.Material>>();
  private textures = new Map<string, Promise<THREE.Texture | undefined>>();
  private shaders = new Map<string, Promise<string>>();
  private scriptNames = new Map<string, Promise<string>>();
  private lightmapped = new Map<string, THREE.Material>();
  private fallback = new THREE.MeshLambertMaterial({ color: 0x8a8a8a, name: "fallback" });
  private hidden = new THREE.MeshBasicMaterial({ visible: false, name: "hidden" });

  constructor(private lib: GameLibrary, private caps: TextureCaps) {}

  /** Resolve a PPtr to (file, pathID) without reading the object. */
  private async locate(from: SerializedFile, ptr: PPtr): Promise<{ file?: SerializedFile; ext: string; id: bigint }> {
    if (ptr.m_FileID === 0) return { file: from, ext: from.name, id: ptr.m_PathID };
    const ext = from.externals[ptr.m_FileID - 1] ?? "";
    return { file: await this.lib.open(ext), ext, id: ptr.m_PathID };
  }

  /** Memoise an async lookup keyed by the object a PPtr points at. */
  private cached<T>(cache: Map<string, Promise<T>>, from: SerializedFile, ptr: PPtr | undefined, empty: T,
    make: (file: SerializedFile | undefined, ext: string, id: bigint) => Promise<T>, variant = ""): Promise<T> {
    return (async () => {
      if (!ptr || ptr.m_PathID === 0n) return empty;
      const { file, ext, id } = await this.locate(from, ptr);
      const k = `${ext}:${id}${variant}`;
      let p = cache.get(k);
      if (!p) {
        p = make(file, ext, id).catch((e) => { console.warn(k, e); return empty; });
        cache.set(k, p);
      }
      return p;
    })();
  }

  getMesh(from: SerializedFile, ptr: PPtr): Promise<DecodedMesh | undefined> {
    return this.cached(this.meshes, from, ptr, undefined, async (file, ext, id) => {
      if (ext.endsWith("unity default resources")) return builtinMesh(id);
      const m = await file?.read(id);
      return m && m.__classID === 43 ? decodeMesh(this.lib, m) : undefined;
    });
  }

  /**
   * Decode a texture. Each use (colour space, tiling) gets its own Texture object rather
   * than a clone, so its pixels can be dropped from memory once the GPU has them.
   */
  getTexture(from: SerializedFile, ptr: PPtr, use: { srgb?: boolean; env?: UObj } = {}): Promise<THREE.Texture | undefined> {
    const sc = use.env?.m_Scale, of = use.env?.m_Offset;
    const tiled = !!sc && (sc.x !== 1 || sc.y !== 1 || of.x !== 0 || of.y !== 0);
    const variant = (use.srgb ? ":srgb" : "") + (tiled ? `:${sc.x},${sc.y},${of.x},${of.y}` : "");
    return this.cached(this.textures, from, ptr, undefined, async (file, _ext, id) => {
      if (file?.objects.get(id)?.classID !== 28) return undefined; // e.g. render textures
      const t = await file.read(id);
      if (!t || t.__classID !== 28) return undefined;
      const tex = await decodeTexture(this.lib, t, this.caps);
      if (!tex) return undefined;
      tex.userData.hasAlpha = HAS_ALPHA.has(t.m_TextureFormat);
      if (use.srgb) tex.colorSpace = THREE.SRGBColorSpace; // colour maps are authored in sRGB
      if (tiled) { tex.repeat.set(sc.x, sc.y); tex.offset.set(of.x, of.y); }
      return tex;
    }, variant);
  }

  private shaderName(from: SerializedFile, ptr: PPtr): Promise<string> {
    return this.cached(this.shaders, from, ptr, "", async (file, _ext, id) => {
      const s = await file?.read(id);
      return s?.m_ParsedForm?.m_Name ?? s?.m_Name ?? "";
    });
  }

  scriptName(from: SerializedFile, ptr: PPtr): Promise<string> {
    return this.cached(this.scriptNames, from, ptr, "", async (file, _ext, id) => {
      const s = await file?.read(id);
      return s?.m_ClassName ?? "";
    });
  }

  private getMaterial(from: SerializedFile, ptr: PPtr): Promise<THREE.Material> {
    return this.cached(this.materials, from, ptr, this.fallback, async (file, _ext, id) => {
      const m = file && (await file.read(id));
      if (!m || m.__classID !== 21) return this.fallback;
      return this.makeMaterial(file!, m, await this.shaderName(file!, m.m_Shader));
    });
  }

  private async makeMaterial(file: SerializedFile, m: UObj, shader: string): Promise<THREE.Material> {
    const props = m.m_SavedProperties;
    const texEnvs = new Map<string, UObj>(props.m_TexEnvs);
    const colors = new Map<string, UObj>(props.m_Colors);
    const floats = new Map<string, number>(props.m_Floats);

    if (/Outline/i.test(shader)) return this.hidden; // inverted-hull outlines would draw as black shells

    // Soft effects are fog cards, light shafts and water: draw them faint.
    const soft = /SoftEffect|Soft Effect|WaterShader|Effect\/|Particles|Mass Growth|Beam|Glass/i.test(shader);
    const unlit = soft || /Unlit|Sprite|UI\//i.test(shader);
    const mat: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial = unlit
      ? new THREE.MeshBasicMaterial({ name: m.m_Name })
      : new THREE.MeshLambertMaterial({ name: m.m_Name });
    mat.userData.shader = shader;

    const c = colors.get("_Color") ?? colors.get("_BaseColor") ?? colors.get("_TintColor");
    if (c) { mat.color.setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace); mat.opacity = c.a; }

    const mainEnv = texEnvs.get("_MainTex") ?? texEnvs.get("_BaseMap");
    let hasAlpha = false;
    if (mainEnv) {
      const tex = await this.getTexture(file, mainEnv.m_Texture, { srgb: true, env: mainEnv });
      if (tex) {
        mat.map = tex;
        hasAlpha = !!tex.userData.hasAlpha;
      }
    }

    if (soft) {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.opacity = Math.min(mat.opacity, /Water/i.test(shader) ? 0.6 : 0.22);
      mat.side = THREE.DoubleSide;
      if (/Additive|Beam/i.test(shader + m.m_Name)) mat.blending = THREE.AdditiveBlending;
      return mat;
    }

    const cutoff = floats.get("_AlphaCutoff") ?? floats.get("_Cutoff");
    if (hasAlpha) mat.alphaTest = cutoff && cutoff > 0 ? Math.min(cutoff, 0.95) : 0.5;
    if (/NoCull|Double|Sprite|Foliage|Leaves/i.test(shader)) mat.side = THREE.DoubleSide;
    if (/Transparent/i.test(shader) || (m.m_CustomRenderQueue ?? -1) >= 3000) {
      mat.transparent = true;
      mat.depthWrite = false;
    }

    if (mat instanceof THREE.MeshLambertMaterial) {
      const e = colors.get("_EmissionColor");
      const mult = floats.get("_EmissionMultiplier") ?? 1;
      const emissionOn = (m.m_ValidKeywords as string[]).includes("_EMISSION") || (floats.get("_Emission") ?? 0) > 0 ||
        texEnvs.get("_Emission")?.m_Texture.m_PathID > 0n;
      if (e && emissionOn && (e.r + e.g + e.b) * mult > 0.01) {
        mat.emissive.setRGB(e.r * mult, e.g * mult, e.b * mult, THREE.SRGBColorSpace);
        const envE = texEnvs.get("_Emission") ?? texEnvs.get("_EmissionMap") ?? texEnvs.get("_EmissiveTex");
        const et = envE && (await this.getTexture(file, envE.m_Texture, { srgb: true }));
        if (et) mat.emissiveMap = et;
      }
    }
    return mat;
  }

  /** Root objects of a prefab-holding asset file, for browsing. */
  async listRoots(file: SerializedFile, onProgress?: (done: number, total: number) => void): Promise<RootEntry[]> {
    const transforms = [...file.objectsOfClass(CID.Transform), ...file.objectsOfClass(CID.RectTransform)];
    const out: RootEntry[] = [];
    let done = 0;
    for (const info of transforms) {
      const t = await file.read(info.pathID, false);
      if (++done % 2000 === 0) onProgress?.(done, transforms.length);
      if (!t || t.m_Father.m_PathID !== 0n) continue;
      const go = await file.read(t.m_GameObject.m_PathID, false);
      const scripts: string[] = [];
      for (const c of go?.m_Component ?? []) {
        if (c.component.m_FileID !== 0 || file.objects.get(c.component.m_PathID)?.classID !== CID.MonoBehaviour) continue;
        const mb = await file.read(c.component.m_PathID, false);
        const name = mb && (await this.scriptName(file, mb.m_Script));
        if (name) scripts.push(name);
      }
      out.push({ name: go?.m_Name ?? "?", transformID: info.pathID, children: t.m_Children.length, scripts });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Build a scene file (all roots) or a single prefab (one root transform).
   * Returns a group in three.js (right-handed) space.
   */
  async build(file: SerializedFile, rootTransform?: bigint, onProgress?: (msg: string) => void): Promise<BuildResult> {
    const stats: BuildStats = { objects: 0, renderers: 0, skipped: 0, missingMeshes: 0, colliders: 0, lights: 0, lightmapped: 0 };
    const group = new THREE.Group();
    group.name = file.name;
    const nodes = new Map<bigint, THREE.Object3D>();
    const colliders: ColliderInfo[] = [];
    const scripts: ScriptInfo[] = [];
    const lights: THREE.Light[] = [];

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
    const jobs: Promise<unknown>[] = [];
    const rendererMeshes = new Map<bigint, THREE.Mesh>();
    for (const [id, t] of transforms) {
      const go = await file.read(t.m_GameObject.m_PathID);
      if (!go) continue;
      stats.objects++;
      const node = nodes.get(id)!;
      node.name = go.m_Name;
      node.userData.layer = go.m_Layer;
      if (!go.m_IsActive) { node.visible = false; node.userData.inactive = true; }

      let filter: UObj | undefined, renderer: UObj | undefined, skinned: UObj | undefined;
      let rendererID = 0n;
      const goColliders: UObj[] = [];
      let handhold: string | undefined;
      for (const c of go.m_Component) {
        const ptr: PPtr = c.component;
        if (ptr.m_FileID !== 0) continue;
        const cls = file.objects.get(ptr.m_PathID)?.classID;
        switch (cls) {
          case CID.MeshFilter: filter = await file.read(ptr.m_PathID); break;
          case CID.MeshRenderer: renderer = await file.read(ptr.m_PathID); rendererID = ptr.m_PathID; break;
          case CID.SkinnedMeshRenderer: skinned = await file.read(ptr.m_PathID); break;
          case CID.BoxCollider: case CID.MeshCollider: case CID.SphereCollider: case CID.CapsuleCollider:
            goColliders.push(await file.read(ptr.m_PathID)); break;
          case CID.Light: {
            const l = this.makeLight(await file.read(ptr.m_PathID));
            if (l) { node.add(l); lights.push(l); stats.lights++; }
            break;
          }
          case CID.MonoBehaviour: {
            const mb = await file.read(ptr.m_PathID);
            if (!mb) break;
            const className = await this.scriptName(file, mb.m_Script);
            if (!className) break;
            scripts.push({ className, node, mb, file });
            if (className.startsWith("CL_Handhold") && mb.m_Enabled) handhold = className;
            break;
          }
        }
      }

      // The game's HandholdManager turns any object named "...handhold..." (optionally
      // "handhold:<type>.n") into a handhold at load time; a missing collider becomes a
      // mesh collider over the object's own mesh.
      if (go.m_Name.includes("handhold")) {
        const type = go.m_Name.split(":")[1]?.split(".")[0];
        handhold ??= type ? `CL_Handhold:${type}` : "CL_Handhold";
        if (goColliders.length === 0 && filter) {
          jobs.push(this.addCollider(file, { __classID: CID.MeshCollider, m_Mesh: filter.m_Mesh, m_Enabled: true }, node, handhold, colliders)
            .then(() => { stats.colliders++; }));
        }
      }

      for (const col of goColliders) {
        if (!col?.m_Enabled) continue;
        jobs.push(this.addCollider(file, col, node, handhold, colliders).then(() => { stats.colliders++; }));
      }

      if (skinned && skinned.m_Enabled) {
        // No skinning yet: draw the mesh in its bind pose.
        jobs.push(this.attachRenderer(file, skinned.m_Mesh, skinned, node, group, nodes, stats));
      }
      if (!filter || !renderer) continue;
      if (!renderer.m_Enabled) { stats.skipped++; continue; }

      const rid = rendererID, isHandhold = !!handhold;
      jobs.push(this.attachRenderer(file, filter.m_Mesh, renderer, node, group, nodes, stats).then((mesh) => {
        if (mesh) {
          rendererMeshes.set(rid, mesh);
          if (isHandhold) tintHandhold(mesh);
        }
        if (++n % 200 === 0) onProgress?.(`meshes ${n}/${jobs.length}`);
      }));
    }
    await Promise.all(jobs);

    // Baked lighting: Bakery keeps each prefab's lightmaps in an ftLightmapsStorage component.
    for (const sc of scripts) {
      if (sc.className !== "ftLightmapsStorage") continue;
      const st = readBakeryStorage(sc.mb);
      if (!st) continue;
      const maps = await Promise.all(st.maps.map((ptr) => this.getLightmap(sc.file, ptr)));
      st.renderers.forEach((rid, i) => {
        const mesh = rendererMeshes.get(rid), map = maps[st.ids[i]];
        if (!mesh || !map) return;
        if (this.applyLightmap(mesh, map, st.scaleOffset[i])) stats.lightmapped++;
      });
    }
    return { group, stats, nodes, colliders, scripts, lights };
  }

  private makeLight(l: UObj): THREE.Light | undefined {
    if (!l?.m_Enabled) return undefined;
    const color = new THREE.Color().setRGB(l.m_Color.r, l.m_Color.g, l.m_Color.b, THREE.SRGBColorSpace);
    const intensity = l.m_Intensity * 1.2;
    let light: THREE.Light;
    if (l.m_Type === 2) light = new THREE.PointLight(color, intensity, l.m_Range, 1);
    else if (l.m_Type === 0) {
      const s = new THREE.SpotLight(color, intensity, l.m_Range, THREE.MathUtils.degToRad(l.m_SpotAngle / 2), 0.3, 1);
      // Unity spots point down local +Z; with X mirrored that's still +Z.
      s.position.set(0, 0, 0);
      s.target.position.set(0, 0, 1);
      s.add(s.target);
      light = s;
    } else return undefined; // directional lights would flood enclosed levels
    light.userData.range = l.m_Range;
    light.userData.baseIntensity = intensity;
    return light;
  }

  private async addCollider(file: SerializedFile, col: UObj, node: THREE.Object3D, handhold: string | undefined, out: ColliderInfo[]) {
    const cls: number = col.__classID;
    const c = col.m_Center ?? { x: 0, y: 0, z: 0 };
    const info: ColliderInfo = {
      kind: cls === CID.BoxCollider ? "box" : cls === CID.SphereCollider ? "sphere" : cls === CID.CapsuleCollider ? "capsule" : "mesh",
      node,
      center: new THREE.Vector3(-c.x, c.y, c.z),
      size: col.m_Size ? new THREE.Vector3(col.m_Size.x, col.m_Size.y, col.m_Size.z) : new THREE.Vector3(),
      radius: col.m_Radius ?? 0,
      height: col.m_Height ?? 0,
      direction: col.m_Direction ?? 1,
      handhold,
      trigger: !!col.m_IsTrigger,
    };
    if (info.kind === "mesh") {
      info.mesh = await this.getMesh(file, col.m_Mesh);
      if (!info.mesh) return;
    }
    out.push(info);
  }

  private async attachRenderer(
    file: SerializedFile, meshPtr: PPtr, renderer: UObj, node: THREE.Object3D,
    group: THREE.Group, nodes: Map<bigint, THREE.Object3D>, stats: BuildStats,
  ): Promise<THREE.Mesh | undefined> {
    const decoded = await this.getMesh(file, meshPtr);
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
    // Remember the source UVs for lightmapping (Unity uses UV2, else UV1).
    g.userData.lightmapUV = decoded.geometry.getAttribute("uv1") ?? decoded.geometry.getAttribute("uv");

    const mesh = new THREE.Mesh(g, materials.length ? materials : [this.fallback]);
    mesh.name = node.name;
    stats.renderers++;
    if (batched) {
      // Static-batched geometry is already in world space (or relative to the batch root).
      const root = renderer.m_StaticBatchRoot.m_PathID !== 0n ? nodes.get(renderer.m_StaticBatchRoot.m_PathID) : undefined;
      mesh.visible = activeInHierarchy(node);
      if (!mesh.visible) mesh.userData.inactive = true;
      (root ?? group).add(mesh);
    } else {
      node.add(mesh);
    }
    return mesh;
  }

  private getLightmap(from: SerializedFile, ptr: PPtr): Promise<THREE.Texture | undefined> {
    return this.cached(this.textures, from, ptr, undefined, async (file, _ext, id) => {
      const t = file?.objects.get(id)?.classID === 28 ? await file.read(id) : undefined;
      const tex = t && (await decodeTexture(this.lib, t, this.caps));
      if (!tex) return undefined;
      tex.channel = 1; // sampled with the "uv1" attribute
      tex.colorSpace = THREE.LinearSRGBColorSpace;
      tex.userData.lightmap = true;
      return tex;
    }, ":lightmap");
  }

  /** Point a mesh at its lightmap: per-renderer UVs and lightmapped copies of its materials. */
  private applyLightmap(mesh: THREE.Mesh, map: THREE.Texture, so: number[]): boolean {
    const src = mesh.geometry.userData.lightmapUV as THREE.BufferAttribute | undefined;
    if (!src) return false;
    const uv = new Float32Array(src.count * 2);
    for (let i = 0; i < src.count; i++) {
      uv[i * 2] = src.getX(i) * so[0] + so[2];
      uv[i * 2 + 1] = src.getY(i) * so[1] + so[3];
    }
    mesh.geometry.setAttribute("uv1", new THREE.BufferAttribute(uv, 2));
    const swap = (m: THREE.Material) => {
      if (!(m instanceof THREE.MeshLambertMaterial)) return m; // effects and unlit stay as they are
      const k = `${m.uuid}:${map.uuid}`;
      let lm = this.lightmapped.get(k);
      if (!lm) {
        let c: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial;
        if (m.emissive.getHex() === 0) {
          // Baked surfaces take all their light from the lightmap, like the game: an unlit
          // material ignores the realtime lights (no double lighting, and cheaper on tablets).
          c = new THREE.MeshBasicMaterial({
            name: m.name, color: m.color, map: m.map, alphaTest: m.alphaTest, side: m.side,
            transparent: m.transparent, depthWrite: m.depthWrite, opacity: m.opacity,
          });
          c.userData = { ...m.userData };
        } else {
          c = m.clone();
        }
        c.lightMap = map;
        c.lightMapIntensity = Math.PI; // three divides lightmap light by pi; Unity doesn't
        c.userData.baked = true;
        this.lightmapped.set(k, (lm = c));
      }
      return lm;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    mesh.userData.baked = true;
    return true;
  }
}

/** Bakery's ftLightmapsStorage: which renderers use which lightmap, and where in it. */
export function readBakeryStorage(mb: UObj): { renderers: bigint[]; maps: PPtr[]; ids: number[]; scaleOffset: number[][] } | undefined {
  const src: BinaryReader | undefined = mb.__script;
  if (!src) return undefined;
  try {
    const r = new BinaryReader(src.bytes, true, 0);
    r.pos = src.pos;
    const ptrs = () => { const n = r.i32(); const a: PPtr[] = []; for (let i = 0; i < n; i++) a.push({ m_FileID: r.i32(), m_PathID: r.i64() }); return a; };
    const ints = () => { const n = r.i32(); const a: number[] = []; for (let i = 0; i < n; i++) a.push(r.i32()); return a; };
    const renderers = ptrs().map((p) => p.m_PathID);
    ptrs(); ptrs(); ptrs(); // nonBakedRenderers, bakedLights, bakedRenderersTerrain
    const maps = ptrs();
    ptrs(); ptrs(); ptrs(); ptrs(); ptrs(); // masks, dirMaps, rnmMaps0..2
    ints(); // mapsMode
    const ids = ints();
    const n = r.i32();
    const scaleOffset: number[][] = [];
    for (let i = 0; i < n; i++) scaleOffset.push([r.f32(), r.f32(), r.f32(), r.f32()]);
    if (ids.length !== renderers.length || scaleOffset.length !== renderers.length) return undefined;
    return { renderers, maps, ids, scaleOffset };
  } catch {
    return undefined;
  }
}

/** Read the first fields of an M_Level script: levelName, levelEntrance, levelExit. */
export function readLevelMarkers(mb: UObj): { name: string; entrance: bigint; exit: bigint } | undefined {
  const src: BinaryReader | undefined = mb.__script;
  if (!src) return undefined;
  try {
    const r = new BinaryReader(src.bytes, true, 0);
    r.pos = src.pos;
    const name = r.stringOfLength(r.i32());
    r.align();
    r.i32(); const entrance = r.i64();
    r.i32(); const exit = r.i64();
    return { name, entrance, exit };
  } catch {
    return undefined;
  }
}

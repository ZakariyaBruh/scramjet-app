// Generic reader for Unity serialized objects driven by a type tree.
// Player builds strip type trees, so layouts come from typetrees.json,
// generated for the game's Unity version by tools/gen_typetrees.py.

import { BinaryReader } from "./binary";
import trees from "./typetrees.json";

/** [type, name, align, children] */
export type TTNode = [string, string, number, TTNode[]];

export const UNITY_VERSION: string = (trees as { version: string }).version;

const classes = (trees as unknown as { classes: Record<string, { name: string; tree: TTNode }> }).classes;

export function treeForClass(classID: number): TTNode | undefined {
  return classes[String(classID)]?.tree;
}

export function classNameOf(classID: number): string {
  return classes[String(classID)]?.name ?? CLASS_NAMES[classID] ?? `Class${classID}`;
}

const CLASS_NAMES: Record<number, string> = {
  1: "GameObject", 4: "Transform", 21: "Material", 23: "MeshRenderer", 28: "Texture2D",
  33: "MeshFilter", 43: "Mesh", 48: "Shader", 54: "Rigidbody", 64: "MeshCollider",
  65: "BoxCollider", 83: "AudioClip", 89: "Cubemap", 95: "Animator", 108: "Light",
  114: "MonoBehaviour", 115: "MonoScript", 137: "SkinnedMeshRenderer", 198: "ParticleSystem",
  212: "SpriteRenderer", 213: "Sprite", 222: "CanvasRenderer", 224: "RectTransform",
};

// Any object read via a type tree is a loose bag of fields.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type UObj = any;

export function readTypeTree(r: BinaryReader, node: TTNode): UObj {
  const [type, , align, children] = node;
  let value: UObj;
  switch (type) {
    case "bool": value = r.bool(); break;
    case "SInt8": value = r.i8(); break;
    case "UInt8": case "char": value = r.u8(); break;
    case "SInt16": case "short": value = r.i16(); break;
    case "UInt16": case "unsigned short": value = r.u16(); break;
    case "SInt32": case "int": case "Type*": value = r.i32(); break;
    case "UInt32": case "unsigned int": value = r.u32(); break;
    case "SInt64": case "long long": value = r.i64(); break;
    case "UInt64": case "unsigned long long": case "FileSize": value = r.u64(); break;
    case "float": value = r.f32(); break;
    case "double": value = r.f64(); break;
    case "string": {
      value = r.stringOfLength(r.i32());
      if (children[0]?.[2]) r.align();
      break;
    }
    case "TypelessData": {
      value = r.bytesView(r.i32());
      break;
    }
    default: {
      if (children.length > 0 && children[0][0] === "Array") {
        value = readArray(r, children[0]);
        if (children[0][2]) r.align();
      } else if (type === "pair") {
        value = [readTypeTree(r, children[0]), readTypeTree(r, children[1])];
      } else if (children.length === 0) {
        throw new Error(`unknown primitive type ${type}`);
      } else {
        value = {};
        for (const c of children) value[c[1]] = readTypeTree(r, c);
      }
    }
  }
  if (align) r.align();
  return value;
}

function readArray(r: BinaryReader, arrayNode: TTNode): UObj[] | Uint8Array {
  const size = r.i32();
  const elem = arrayNode[3][1];
  if (elem[3].length === 0 && (elem[0] === "UInt8" || elem[0] === "char")) {
    return r.bytesView(size);
  }
  if (size < 0 || size > r.remaining) throw new RangeError(`bad array size ${size}`);
  const out = new Array(size);
  for (let i = 0; i < size; i++) out[i] = readTypeTree(r, elem);
  return out;
}

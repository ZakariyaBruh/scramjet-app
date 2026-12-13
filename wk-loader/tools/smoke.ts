// Dev check: parse a scene from a local game folder. Usage: npx tsx tools/smoke.ts <White Knuckle_Data dir>
import { openAsBlob } from "node:fs";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { GameLibrary } from "../src/unity/library";

const dir = process.argv[2];
const files = await Promise.all(
  readdirSync(dir).filter((n) => !n.startsWith(".")).flatMap((n) => {
    try { return [openAsBlob(join(dir, n)).then((blob) => ({ name: n, blob }))]; } catch { return []; }
  }),
);
const lib = new GameLibrary(files);
console.log("scenes", lib.sceneNames(), "assets", lib.assetFileNames());
const scene = (await lib.open(process.argv[3] ?? "level4"))!;
console.log(scene.name, scene.unityVersion, "objects", scene.objects.size, "externals", scene.externals);
const counts: Record<string, number> = {};
let fail = 0;
for (const cls of [1, 4, 33, 23]) {
  for (const o of scene.objectsOfClass(cls)) {
    try { await scene.read(o.pathID); counts[cls] = (counts[cls] ?? 0) + 1; } catch (e) { if (fail++ < 3) console.log("fail", cls, (e as Error).message); }
  }
}
console.log("read", counts, "failures", fail);
const mf = scene.objectsOfClass(33)[Symbol.iterator]().next().value!;
const filter = await scene.read(mf.pathID);
const mesh = await lib.deref(scene, filter.m_Mesh);
console.log("mesh", mesh?.m_Name, "verts", mesh?.m_VertexData.m_VertexCount, "channels", mesh?.m_VertexData.m_Channels.length, "inline data", mesh?.m_VertexData.m_DataSize.length, "stream", mesh?.m_StreamData);
const tex = (await lib.open("sharedassets3.assets"))!;
const t = tex.objectsOfClass(28)[Symbol.iterator]().next().value!;
const tx = await tex.read(t.pathID);
console.log("tex", tx.m_Name, tx.m_Width, tx.m_Height, "fmt", tx.m_TextureFormat, "mips", tx.m_MipCount, "inline", tx["image data"].length, "stream", tx.m_StreamData);

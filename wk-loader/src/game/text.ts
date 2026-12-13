// The game's English text (Resources/Localization/en): JSON TextAssets in
// resources.assets, each {"id": group, "lines": {key: text}}.

import type { GameLibrary } from "../unity/library";

export type GameText = Map<string, Record<string, string>>;

export async function loadGameText(lib: GameLibrary): Promise<GameText> {
  const out: GameText = new Map();
  const file = lib.has("resources.assets") ? await lib.open("resources.assets") : undefined;
  if (!file) return out;
  for (const info of file.objectsOfClass(49)) {
    try {
      const t = await file.read(info.pathID, false);
      const src: string = t?.m_Script ?? "";
      if (!src.trimStart().startsWith("{")) continue;
      const j = JSON.parse(src);
      if (typeof j?.id === "string" && j.lines && typeof j.lines === "object" && !Array.isArray(j.lines)) {
        out.set(j.id, { ...(out.get(j.id) ?? {}), ...j.lines });
      }
    } catch { /* not a localization file */ }
  }
  return out;
}

/** CL_LocalizationManager.GetLocalization(group, line), falling back like the game. */
export function line(text: GameText | undefined, group: string, id: string, fallback = ""): string {
  return text?.get(group)?.[id] ?? fallback;
}

/** Strip TextMeshPro tags we don't render. */
export function plain(s: string): string {
  return s.replace(/<[^>]+>/g, "");
}

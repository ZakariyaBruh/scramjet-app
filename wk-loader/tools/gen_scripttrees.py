"""Generate field layouts for the game's own run-generation scripts.

Player builds strip type trees, so the loader needs to know the order and types
of the serialized fields of M_Gamemode, M_Region, M_Subregion and M_Level. This
reads them from YOUR copy of the game's managed assemblies with UnityPy's
TypeTreeGenerator and writes only field names/types (no game code or content).

Run: python3 -I tools/gen_scripttrees.py "<White Knuckle_Data>/Managed" [out.json]
"""
import json, sys
from UnityPy.helpers.TypeTreeGenerator import TypeTreeGenerator

VERSION = "6000.3.9f1"
BASE = {"m_GameObject", "m_Enabled", "m_Script", "m_Name"}
# Stop reading each class after this field (later fields are not needed and
# some, like SerializeReference registries, cannot be read from a layout alone).
STOP = {"M_Gamemode": "devOnly", "M_Region": "transitionLevels",
        "M_Subregion": "guaranteeIfNotVisited", "M_Level": "spawnSettings"}

def compact(node):
    align = 1 if (node.m_MetaFlag or 0) & 0x4000 else 0
    kids = node.m_Children or []
    t = node.m_Type
    # List<string> is reported as "string" with a string element: make it a vector.
    if t == "string" and kids and kids[0].m_Children[1].m_Type != "char":
        t = "vector"
    return [t, node.m_Name, align, [compact(c) for c in kids]]

gen = TypeTreeGenerator(VERSION)
gen.load_local_dll_folder(sys.argv[1])
out = {"version": VERSION, "scripts": {}}
for cls, stop in STOP.items():
    root = gen.get_nodes_up("Assembly-CSharp", cls)
    fields = []
    for c in root.m_Children:
        if c.m_Name in BASE:
            continue
        fields.append(compact(c))
        if c.m_Name == stop:
            break
    out["scripts"][cls] = fields
path = sys.argv[2] if len(sys.argv) > 2 else "src/unity/scripttrees.json"
json.dump(out, open(path, "w"), separators=(",", ":"))
print("wrote", path, {k: len(v) for k, v in out["scripts"].items()})

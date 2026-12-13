"""Generate field layouts for the game's own run-generation scripts.

Player builds strip type trees, so the loader needs to know the order and types
of the serialized fields of the run-generation scripts (M_Gamemode, M_Region, M_Subregion, M_Level)
and the item scripts placed in levels. This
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
# None reads every field up to the trailing ManagedReferencesRegistry.
STOP = {"M_Gamemode": "devOnly", "M_Region": "transitionLevels",
        "M_Subregion": "guaranteeIfNotVisited", "M_Level": "spawnSettings",
        # Items and the spawn-chance helper placed in levels.
        "UT_SpawnChance": None, "Item_Object": "canPickup", "CL_Handhold": "strainRate",
        "HandItem_Piton": "placeOffset", "HandItem_Food": "healAmount",
        "HandItem_Melee": "hammerAmount", "HandItem_Shoot": "shootSpeed",
        # Swim/liquid zones: bounds plus enough of the damage rule to apply it.
        "UT_SwimZone": "damageTags"}

def compact(node):
    align = 1 if (node.m_MetaFlag or 0) & 0x4000 else 0
    kids = node.m_Children or []
    t = node.m_Type
    # Lists are reported under their element type (List<string> as "string",
    # List<PersistentCall> as "PersistentCall"): make them vectors.
    if kids and kids[0].m_Type == "Array" and not (t == "string" and kids[0].m_Children[1].m_Type == "char"):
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
        if c.m_Type == "ManagedReferencesRegistry":
            continue  # only the last one is real, and it is not needed
        fields.append(compact(c))
        if c.m_Name == stop:
            break
    out["scripts"][cls] = fields
path = sys.argv[2] if len(sys.argv) > 2 else "src/unity/scripttrees.json"
json.dump(out, open(path, "w"), separators=(",", ":"))
print("wrote", path, {k: len(v) for k, v in out["scripts"].items()})

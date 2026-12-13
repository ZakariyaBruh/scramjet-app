"""Generate compact type-tree layouts for the Unity classes the loader reads.

Uses UnityPy's bundled TPK type database (structural metadata about Unity's
own classes, not game content). Run with: python3 -I tools/gen_typetrees.py
"""
import json, sys
from UnityPy.helpers.Tpk import get_typetree_node
from UnityPy.enums.ClassIDType import ClassIDType
from UnityPy.helpers.UnityVersion import UnityVersion

VERSION = "6000.3.9f1"
CLASSES = {
    1: "GameObject", 4: "Transform", 224: "RectTransform", 21: "Material",
    23: "MeshRenderer", 28: "Texture2D", 33: "MeshFilter", 43: "Mesh",
    137: "SkinnedMeshRenderer", 64: "MeshCollider", 65: "BoxCollider", 108: "Light", 141: "BuildSettings", 48: "Shader",
    114: "MonoBehaviour", 115: "MonoScript", 135: "SphereCollider", 136: "CapsuleCollider", 213: "Sprite", 49: "TextAsset",
}

def compact(node):
    # [type, name, align, children]
    align = 1 if (node.m_MetaFlag or 0) & 0x4000 else 0
    return [node.m_Type, node.m_Name, align, [compact(c) for c in node.m_Children]]

ver = UnityVersion.from_str(VERSION)
out = {"version": VERSION, "classes": {}}
for cid, name in CLASSES.items():
    out["classes"][str(cid)] = {"name": name, "tree": compact(get_typetree_node(cid, ver))}
json.dump(out, open(sys.argv[1] if len(sys.argv) > 1 else "src/unity/typetrees.json", "w"), separators=(",", ":"))
print("wrote", len(out["classes"]), "classes")

#!/usr/bin/env python3
"""Sync the Moonday catalog with Printify.

  printify.py upload   upload print files from pod/out (skips files already uploaded)
  printify.py create   create the products in the shop, unpublished (skips existing)
  printify.py fetch    refresh costs, prices and mockup images into the state file
  printify.py art [S..] re-upload the art and update the print areas of products (all, or the slugs given)
  printify.py delete S remove product S (a slug) from the shop and the state file
  printify.py prices   apply catalog prices to the Printify variants (informational; sales run on Whop)
  printify.py margins [--discount N | --referral]  the margin table: price - cost - US shipping - Whop fees,
                       optionally after a discount; --referral applies the deepest offer discount (friend, sharer, Instagram) and checks the floor

Requests carry no credentials: the sandbox proxy adds the Printify token for
api.printify.com. Nothing here publishes a product or places an order.
State (ids only, no secrets) is kept in catalog/state.printify.json.
"""
import base64
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG = json.loads((ROOT / "catalog/catalog.json").read_text())
STATE_PATH = ROOT / "catalog/state.printify.json"
API = "https://api.printify.com"
SHOP = CATALOG["shop_id"]


def art_files(art):
    """Every art entry (a dict with a `file`) in a catalog `art` value: one entry, a list of them, or
    several print areas named in `positions` (a wall calendar has a page per month)."""
    if isinstance(art, list):
        return list(art)
    if "positions" in art:
        return list(art["positions"].values())
    return [art]


def load_state():
    if STATE_PATH.exists():
        return json.loads(STATE_PATH.read_text())
    return {"uploads": {}, "products": {}}


def save_state(state):
    STATE_PATH.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n")


def call(method, path, body=None, retries=5):
    last = ""
    for i in range(retries):
        cmd = ["curl", "-s", "-w", "\n%{http_code}", "-X", method, API + path,
               "-H", "Content-Type: application/json"]
        if body is not None:
            cmd += ["--data-binary", "@-"]
        r = subprocess.run(cmd, input=json.dumps(body) if body is not None else None,
                           capture_output=True, text=True)
        out, _, code = r.stdout.rpartition("\n")
        if code.startswith("2"):
            return json.loads(out) if out.strip() else {}
        last = f"{method} {path} -> {code}: {out[:500]}"
        if code in ("429", "500", "502", "503", "504", "000"):
            time.sleep(3 + 3 * i)
            continue
        break
    raise RuntimeError(last)


def cmd_upload(state):
    files = set()
    for p in CATALOG["products"]:
        for art in p["art"].values():
            for a in art_files(art):
                files.add(a["file"])
    for name in sorted(files):
        if name in state["uploads"]:
            print("have  ", name)
            continue
        data = (ROOT / "pod/out" / name).read_bytes()
        res = call("POST", "/v1/uploads/images.json",
                   {"file_name": name, "contents": base64.b64encode(data).decode()})
        state["uploads"][name] = {"id": res["id"], "width": res.get("width"), "height": res.get("height")}
        save_state(state)
        print("upload", name, res["id"], res.get("width"), "x", res.get("height"))
        time.sleep(1)


def resolve_variants(p):
    """Variant ids for a product, and a map of id -> options for choosing art by colour."""
    data = call("GET", f"/v1/catalog/blueprints/{p['blueprint_id']}/print_providers/{p['print_provider_id']}/variants.json")
    options = {v["id"]: v["options"] for v in data["variants"]}
    if "variant_ids" in p:
        return list(p["variant_ids"]), options
    out = [vid for vid, o in options.items()
           if o.get("color") in p["color_options"] and o.get("size") in p["size_options"]]
    if not out:
        raise RuntimeError(f"no variants matched for {p['slug']}")
    return out, options


def build_areas(p, state, vids, options):
    areas = []
    for key, art in p["art"].items():
        if key == "all":
            ids = vids
        elif key.isdigit():
            ids = [int(key)]
        else:  # a colour name
            ids = [v for v in vids if options[v].get("color") == key]
            if not ids:
                raise RuntimeError(f"{p['slug']}: no variants in colour {key}")
        image = lambda a: {"id": state["uploads"][a["file"]]["id"], "x": a["x"], "y": a["y"], "scale": a["scale"], "angle": 0}
        if isinstance(art, dict) and "positions" in art:
            placeholders = [{"position": pos, "images": [image(a)]} for pos, a in art["positions"].items()]
        else:
            placeholders = [{"position": art.get("position", "front") if isinstance(art, dict) else "front",
                             "images": [image(a) for a in art_files(art)]}]
        areas.append({"variant_ids": ids, "placeholders": placeholders})
    return areas


def cmd_art(state, slugs):
    for p in CATALOG["products"]:
        if slugs and p["slug"] not in slugs:
            continue
        rec = state["products"][p["slug"]]
        for art in p["art"].values():
            for a in art_files(art):
                data = (ROOT / "pod/out" / a["file"]).read_bytes()
                res = call("POST", "/v1/uploads/images.json",
                           {"file_name": a["file"], "contents": base64.b64encode(data).decode()})
                state["uploads"][a["file"]] = {"id": res["id"], "width": res.get("width"), "height": res.get("height")}
                time.sleep(1)
        vids, options = resolve_variants(p)
        areas = build_areas(p, state, vids, options)
        # A product carries every variant its provider makes; only some are enabled. Printify wants all
        # of them in the print areas, so the disabled ones ride along with the first area.
        product = call("GET", f"/v1/shops/{SHOP}/products/{rec['id']}.json")
        listed = {v for a in areas for v in a["variant_ids"]}
        areas[0]["variant_ids"] += [v["id"] for v in product["variants"] if v["id"] not in listed]
        call("PUT", f"/v1/shops/{SHOP}/products/{rec['id']}.json", {"print_areas": areas})
        save_state(state)
        print("updated art", p["slug"])
        time.sleep(1.5)


def cmd_create(state):
    for p in CATALOG["products"]:
        if p["slug"] in state["products"] and state["products"][p["slug"]].get("id"):
            print("have  ", p["slug"])
            continue
        vids, options = resolve_variants(p)
        prices = p.get("variant_prices", {})
        variants = [{"id": v, "price": prices.get(str(v), p["price_cents"]), "is_enabled": True} for v in vids]
        areas = build_areas(p, state, vids, options)
        body = {"title": p["title"], "description": p["description"],
                "blueprint_id": p["blueprint_id"], "print_provider_id": p["print_provider_id"],
                "variants": variants, "print_areas": areas}
        res = call("POST", f"/v1/shops/{SHOP}/products.json", body)
        state["products"][p["slug"]] = {"id": res["id"]}
        save_state(state)
        print("create", p["slug"], res["id"], f"{len(variants)} variants")
        time.sleep(1.5)


def cmd_fetch(state):
    for p in CATALOG["products"]:
        rec = state["products"].get(p["slug"])
        if not rec:
            continue
        d = call("GET", f"/v1/shops/{SHOP}/products/{rec['id']}.json")
        rec["visible"] = d.get("visible")
        rec["variants"] = [
            {"id": v["id"], "title": v["title"], "sku": v.get("sku"), "cost": v.get("cost"),
             "price": v.get("price"), "enabled": v.get("is_enabled"), "available": v.get("is_available")}
            for v in d["variants"] if v.get("is_enabled")
        ]
        rec["images"] = [{"src": i["src"], "variant_ids": i.get("variant_ids", []),
                          "position": i.get("position"), "default": i.get("is_default")}
                         for i in d.get("images", [])]
        save_state(state)
        costs = sorted({v["cost"] for v in rec["variants"] if v["cost"] is not None})
        print(f"{p['slug']:<28} variants={len(rec['variants']):<3} costs={costs} images={len(rec['images'])}")
        time.sleep(0.8)


def cmd_delete(state, slug):
    rec = state["products"].pop(slug, None)
    if rec and rec.get("id"):
        call("DELETE", f"/v1/shops/{SHOP}/products/{rec['id']}.json")
        print("deleted", slug, rec["id"])
    save_state(state)


def price_for(p, variant):
    """Retail price in cents for one enabled variant (Printify variant dict from the state file)."""
    vp = p.get("variant_prices", {})
    if str(variant["id"]) in vp:
        return vp[str(variant["id"])]
    price = p["price_cents"]
    for size, extra in p.get("size_upcharge_cents", {}).items():
        if variant["title"].split(" / ")[-1] == size or variant["title"].startswith(size + " /"):
            price += extra
    return price


def cmd_prices(state):
    for p in CATALOG["products"]:
        rec = state["products"][p["slug"]]
        body = {"variants": [{"id": v["id"], "price": price_for(p, v), "is_enabled": True} for v in rec["variants"]]}
        call("PUT", f"/v1/shops/{SHOP}/products/{rec['id']}.json", body)
        print("priced", p["slug"], len(body["variants"]))
        time.sleep(1)


def us_shipping(p, ids):
    data = call("GET", f"/v1/catalog/blueprints/{p['blueprint_id']}/print_providers/{p['print_provider_id']}/shipping.json")
    out = {}
    for prof in data["profiles"]:
        if "US" in prof["countries"]:
            for vid in prof["variant_ids"]:
                if vid in ids:
                    out[vid] = prof["first_item"]["cost"]
    return out


def cmd_margins(state, args=()):
    """Margin table. `--discount N` takes N% off every price first; `--referral` uses the deepest
    discount any offer can give (a friend's, the sharer's own, the Instagram code: one promo code
    applies to an order, so they never add up) and exits non-zero if any variant falls under the
    catalog's floor (min_net_cents and min_margin_percent)."""
    ref = json.loads((ROOT / "catalog/referral.json").read_text())
    discount = 0.0
    if "--referral" in args:
        discount = max(ref["friend_percent"], ref["referrer_percent"], ref["follow_percent"])
    elif "--discount" in args:
        discount = float(args[args.index("--discount") + 1])
    fee_pct, fee_fixed = CATALOG["fees"]["percent"], CATALOG["fees"]["fixed_cents"]
    print(f"{'variant':<44}{'price':>7}{'cost':>7}{'ship':>7}{'fees':>7}{'net':>8}{'margin':>8}" + (f"   at {discount:g}% off" if discount else ""))
    worst = None
    under = []  # variants under either floor
    for p in CATALOG["products"]:
        rec = state["products"][p["slug"]]
        ship = us_shipping(p, {v["id"] for v in rec["variants"]})
        for v in rec["variants"]:
            price = round(price_for(p, v) * (1 - discount / 100))
            fees = round(price * fee_pct / 100 + fee_fixed)
            net = price - v["cost"] - ship[v["id"]] - fees
            margin = net / price * 100
            name = f"{p['slug']} {v['title']}"[:43]
            print(f"{name:<44}{price/100:>7.2f}{v['cost']/100:>7.2f}{ship[v['id']]/100:>7.2f}{fees/100:>7.2f}{net/100:>8.2f}{margin:>7.0f}%")
            if worst is None or net < worst[0]:
                worst = (net, margin, name)
            if net < ref["min_net_cents"] or margin < ref["min_margin_percent"]:
                under.append(f"{name} (${net/100:.2f}, {margin:.1f}%)")
        time.sleep(0.5)
    net, margin, name = worst
    print(f"\nlowest net: ${net/100:.2f} ({margin:.0f}%) on {name}")
    if "--referral" in args:
        ok = not under
        print(f"floor ${ref['min_net_cents']/100:.2f} and {ref['min_margin_percent']}% on every variant: {'OK' if ok else 'TOO LOW'}")
        for u in under:
            print("  under the floor:", u)
        sys.exit(0 if ok else 1)


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "art":
        cmd_art(load_state(), sys.argv[2:])
        sys.exit(0)
    if action == "delete":
        cmd_delete(load_state(), sys.argv[2])
        sys.exit(0)
    fn = {"upload": cmd_upload, "create": cmd_create, "fetch": cmd_fetch,
          "prices": cmd_prices}.get(action)
    if action == "margins":
        cmd_margins(load_state(), sys.argv[2:])
        sys.exit(0)
    if not fn:
        sys.exit(__doc__)
    fn(load_state())

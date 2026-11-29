#!/usr/bin/env python3
"""Sync the Moonday catalog to Whop.

  whop_sync.py sync     create products + variants that are missing (hidden, zero stock)
  whop_sync.py gallery [S..]  re-upload the gallery pictures of products (all, or the slugs given)
  whop_sync.py meta [S..]     refresh the headline and metadata of products (all, or the slugs given)
  whop_sync.py live     make every product and variant visible, with unlimited stock
  whop_sync.py hide     reverse `live`: hidden, zero stock

Products are created hidden and variants with zero stock, so nothing can be bought until
`live` is run on purpose. Affiliate commissions are off: they would cost more than the margin.
Uses the `whop` CLI, signed in to the business account. State (ids and checkout URLs, no
secrets) is kept in catalog/state.whop.json.
"""
import json
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG = json.loads((ROOT / "catalog/catalog.json").read_text())
PF = json.loads((ROOT / "catalog/state.printify.json").read_text())
STATE_PATH = ROOT / "catalog/state.whop.json"
ACCOUNT = CATALOG["whop_account_id"]

SHIPPING_LINE = (
    "Prices include shipping to the United States. To Canada, the UK, Australia and Europe the extra shipping is added at checkout. "
    "Production usually takes one to three business days; delivery time comes on top of that."
)


def load_state():
    if STATE_PATH.exists():
        return json.loads(STATE_PATH.read_text())
    return {"files": {}, "products": {}}


def save_state(state):
    STATE_PATH.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n")


def whop(*args, retries=3):
    last = ""
    for i in range(retries):
        r = subprocess.run(["whop", *map(str, args), "--format", "json"], capture_output=True, text=True)
        out = r.stdout.strip()
        try:
            data = json.loads(out)
        except json.JSONDecodeError:
            last = (out or r.stderr)[:400]
            time.sleep(2 + 2 * i)
            continue
        if isinstance(data, dict) and data.get("code") and "id" not in data:
            last = json.dumps(data)[:400]
            if data.get("code") in ("RATE_LIMITED", "TOO_MANY_REQUESTS"):
                time.sleep(3 + 3 * i)
                continue
            raise RuntimeError(f"whop {' '.join(map(str, args[:3]))}: {last}")
        return data
    raise RuntimeError(f"whop {' '.join(map(str, args[:3]))}: {last}")


def upload(state, path):
    """Upload a local file once; return its Whop file id."""
    key = str(path.relative_to(ROOT))
    if key not in state["files"]:
        data = whop("files", "create", "--filepath", str(path))
        state["files"][key] = data["id"]
        save_state(state)
    return state["files"][key]


def variant_label(p, title):
    """(display title, attributes) for a Printify variant title."""
    kind = p["kind"]
    parts = [s.strip() for s in title.split(" / ")]
    if kind in ("crewneck", "tee"):
        color = next(x for x in parts if x in p["color_options"])
        size = next(x for x in parts if x in p["size_options"])
        return f"{color} / {size}", {"color": color, "size": size}
    dims = lambda s: " x ".join(re.findall(r"\d+", s)) + " in"
    if kind in ("poster", "deskmat"):
        size = dims(parts[0])
        return size, {"size": size}
    if kind == "tote":
        color, size = parts[0], dims(parts[1])
        return f"{color} / {size}", {"color": color, "size": size}
    if kind == "mug":
        size = re.sub(r"(\d+)oz", r"\1 oz", parts[0])
        return size, {"size": size}
    if kind == "candle":  # "Clean Cotton / 9oz"
        return parts[0], {"scent": parts[0]}
    if kind == "calendar":  # '11" x 8.5" / Matte'
        size = parts[0].replace('"', "").replace("x", "x") + " in"
        return size, {"size": size}
    if kind == "cap":  # "Navy / One size"
        return parts[0], {"color": parts[0]}
    if kind == "magnet":  # '3" × 3"'
        size = " x ".join(re.findall(r"\d+", parts[0])) + " in"
        return size, {"size": size}
    if kind == "pin":  # '2.25"'
        size = parts[0].replace('"', "") + " in"
        return size, {"size": size}
    if kind == "puzzle":  # '10" × 8" (120 pcs)'
        pieces = re.search(r"(\d+) pcs", parts[0]).group(1)
        return f"{pieces} pieces", {"pieces": f"{pieces} pieces"}
    if kind == "cards":  # one variant
        return "Poker deck", {"deck": "Poker deck"}
    raise ValueError(kind)


def product_metadata(p, rec, st=None):
    """The metadata kept on a Whop product. `source_slug` is how the storefront finds it by its
    URL; `gallery_tags` names the colour each gallery picture shows, in picture order, so the
    product page can show the picture of the colour a visitor picks."""
    meta = {"brand": "moonday", "printify_product_id": rec["id"], "source_slug": p["slug"]}
    if p.get("personalise"):  # the product page asks for a date; the dynamic variants live on the engine product
        meta["personalise"] = p["personalise"]
        meta["engine_product_id"] = (st or {}).get("engine", "")
    if p.get("gallery_tags"):
        assert len(p["gallery_tags"]) == len(p["gallery"]), p["slug"]
        meta["gallery_tags"] = ",".join(p["gallery_tags"])
    return meta


def variant_metadata(p, rec, st, v):
    meta = {"slug": p["slug"], "printify_product_id": rec["id"], "printify_variant_id": str(v["id"])}
    if p.get("personalise"):
        # Everything the order handler needs to make this variant's artwork for a date, in one place.
        meta.update({"personalise": p["personalise"], "engine_product_id": st["engine"],
                     "layout": p["layouts"][str(v["id"])],
                     "printify_blueprint_id": str(p["blueprint_id"]),
                     "printify_provider_id": str(p["print_provider_id"])})
    return meta


def cmd_sync(state):
    for p in CATALOG["products"]:
        slug = p["slug"]
        rec = PF["products"][slug]
        st = state["products"].setdefault(slug, {"variants": {}})
        if p.get("personalise") and "engine" not in st:
            # Variants made on demand for each date live on a hidden product of their own: a product's variants
            # must all carry the same attribute names, and these carry a date as well as a size.
            engine = whop(
                "products", "create", "--account_id", ACCOUNT, "--title", f"{p['title']} (made-to-order dates)",
                "--headline", "Variants made on demand", "--route", f"{slug}-orders", "--visibility", "hidden",
                "--global_affiliate_status", "disabled", "--member_affiliate_status", "disabled",
            )
            st["engine"] = engine["id"]
            save_state(state)
            print("engine", slug, st["engine"])
        if "id" not in st:
            gallery = [{"id": upload(state, ROOT / f"catalog/images/{slug}/{n}.jpg")} for n in p["gallery"]]
            desc = p["description"] + "\n\n" + SHIPPING_LINE
            assert len(desc) <= 1500 and len(p["title"]) <= 80 and len(p["headline"]) <= 80
            data = whop(
                "products", "create", "--account_id", ACCOUNT, "--title", p["title"],
                "--headline", p["headline"], "--description", desc, "--route", p.get("whop_route", slug),
                "--collect_shipping_address", "--custom_cta", "order_now", "--visibility", "hidden",
                "--global_affiliate_status", "disabled", "--member_affiliate_status", "disabled",
                "--labels", json.dumps([p["collection"]] + (["birthday"] if p.get("personalise") else [])),
                "--metadata", json.dumps(product_metadata(p, rec, st)),
                "--gallery_images", json.dumps(gallery),
            )
            st["id"] = data["id"]
            save_state(state)
            print("product", slug, st["id"])
        existing = {}
        listed = whop("variants", "list", "--account_id", ACCOUNT, "--product_ids", json.dumps([st["id"]]), "--first", "100")
        for w in listed.get("data", []):
            existing[json.dumps(w["attributes"], sort_keys=True)] = w
        for v in rec["variants"]:
            if str(v["id"]) in st["variants"]:
                continue
            title, attrs = variant_label(p, v["title"])
            assert len(title) <= 30
            found = existing.get(json.dumps(attrs, sort_keys=True))
            if found:  # adopt a variant a previous, interrupted run already created
                assert found["unlimited_stock"] is False and found["stock"] == 0
                st["variants"][str(v["id"])] = {"id": found["id"], "title": title, "attributes": attrs,
                                                "price_cents": v["price"], "purchase_url": found["purchase_url"]}
                save_state(state)
                print("  adopted", title, found["id"])
                continue
            args = [
                "variants", "create", "--account_id", ACCOUNT, "--product_id", st["id"],
                "--title", title, "--attributes", json.dumps(attrs), "--billing_type", "one_time",
                "--initial_price", f"{v['price'] / 100:.2f}", "--currency", "usd",
                "--sku", f"{slug}-{v['id']}", "--no-unlimited_stock", "--stock", "0", "--allow_multiple_quantity",
                "--visibility", "hidden",
                "--metadata", json.dumps(variant_metadata(p, rec, st, v)),
            ]
            data = whop(*args)
            assert data.get("unlimited_stock") is False and data.get("stock") == 0, "variant must start with zero stock"
            st["variants"][str(v["id"])] = {"id": data["id"], "title": title, "attributes": attrs,
                                            "price_cents": v["price"], "purchase_url": data["purchase_url"]}
            save_state(state)
            print("  variant", title, data["id"], data["purchase_url"])
            time.sleep(0.4)


def cmd_gallery(state, slugs):
    for p in CATALOG["products"]:
        if slugs and p["slug"] not in slugs:
            continue
        st = state["products"][p["slug"]]
        gallery = []
        for name in p["gallery"]:
            path = ROOT / f"catalog/images/{p['slug']}/{name}.jpg"
            state["files"].pop(str(path.relative_to(ROOT)), None)  # a fresh upload, attached to this product
            gallery.append({"id": upload(state, path)})
        whop("products", "update", st["id"], "--gallery_images", json.dumps(gallery),
             "--metadata", json.dumps(product_metadata(p, PF["products"][p["slug"]], st)))
        print("gallery", p["slug"], len(gallery))


def cmd_meta(state, slugs):
    """Refresh the headline, description and metadata of products that already exist on Whop."""
    for p in CATALOG["products"]:
        if slugs and p["slug"] not in slugs:
            continue
        st = state["products"][p["slug"]]
        whop("products", "update", st["id"], "--headline", p["headline"],
             "--description", p["description"] + "\n\n" + SHIPPING_LINE,
             "--metadata", json.dumps(product_metadata(p, PF["products"][p["slug"]], st)))
        print("meta", p["slug"])


def cmd_toggle(state, live):
    for slug, st in state["products"].items():
        whop("products", "update", st["id"], "--visibility", "visible" if live else "hidden")
        for vid, w in st["variants"].items():
            if live:
                whop("variants", "update", w["id"], "--visibility", "visible", "--unlimited_stock")
            else:
                whop("variants", "update", w["id"], "--visibility", "hidden", "--no-unlimited_stock", "--stock", "0")
            time.sleep(0.3)
        print(("live  " if live else "hidden"), slug)


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    s = load_state()
    if action == "sync":
        cmd_sync(s)
    elif action == "gallery":
        cmd_gallery(s, sys.argv[2:])
    elif action == "meta":
        cmd_meta(s, sys.argv[2:])
    elif action in ("live", "hide"):
        cmd_toggle(s, action == "live")
    else:
        sys.exit(__doc__)

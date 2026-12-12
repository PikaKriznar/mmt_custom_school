#!/usr/bin/env python3
"""Prenese seznam vseh šol v Sloveniji in obrise njihovih stavb iz OpenStreetMap (Overpass)
ter jih shrani kot statične datoteke, ki jih portal naloži brez javnih strežnikov Overpass.

    python3 tools/build_schools.py

Rezultat:
  data/schools-si.json              seznam šol (ime, naslov, koordinate, OSM id)
  data/buildings/<w|r|n><id>.json   stavbe posamezne šole v obliki odgovora Overpass

Teče tedensko v GitHub Actions (.github/workflows/schools-data.yml). Samo standardna knjižnica.
"""
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

MIRRORS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
AREA = 'area["ISO3166-1"="SI"][admin_level=2]->.si;'
KEEP = {"name", "amenity", "building", "building:part", "building:levels", "building:min_level", "height", "min_height",
        "roof:shape", "roof:height", "roof:levels", "building:colour", "roof:colour", "leisure", "description",
        "addr:street", "addr:housenumber", "addr:postcode", "addr:city", "addr:place", "type"}


def overpass(query, timeout=900):
    last = None
    for attempt in range(3):
        for url in MIRRORS:
            try:
                req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": query}).encode(),
                                             headers={"User-Agent": "energetski-utrip-sole (github.com/PikaKriznar)"})
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    return json.load(r)
            except Exception as e:  # noqa: BLE001 - poskusimo naslednji strežnik
                last = e
                print(f"  {url}: {e}", file=sys.stderr)
        time.sleep(30 * (attempt + 1))
    raise RuntimeError(f"Overpass ni dosegljiv: {last}")


def slim(el):
    out = {k: el[k] for k in ("type", "id", "lat", "lon", "center", "bounds") if k in el}
    out["tags"] = {k: v for k, v in el.get("tags", {}).items() if k in KEEP}
    r = lambda g: [{"lat": round(p["lat"], 7), "lon": round(p["lon"], 7)} for p in g]
    if "geometry" in el:
        out["geometry"] = r(el["geometry"])
    if "members" in el:
        out["members"] = [{"role": m.get("role", ""), "geometry": r(m["geometry"])} for m in el["members"] if m.get("geometry")]
    return out


def same(a, b):
    return abs(a["lat"] - b["lat"]) < 1e-9 and abs(a["lon"] - b["lon"]) < 1e-9


def assemble(ways):
    pool, rings = [list(w) for w in ways if len(w) > 1], []
    while pool:
        cur = pool.pop(0)
        for _ in range(500):
            if same(cur[0], cur[-1]):
                break
            i = next((k for k, w in enumerate(pool) if same(w[0], cur[-1]) or same(w[-1], cur[-1])), None)
            if i is None:
                break
            w = pool.pop(i)
            if not same(w[0], cur[-1]):
                w.reverse()
            cur += w[1:]
        if len(cur) > 3 and same(cur[0], cur[-1]):
            rings.append(cur)
    return rings


def outer_rings(el):
    if el["type"] == "way" and len(el.get("geometry", [])) > 3:
        return [el["geometry"]]
    if el["type"] == "relation":
        return assemble([m["geometry"] for m in el.get("members", []) if m.get("role") != "inner" and m.get("geometry")])
    return []


def inside(lon, lat, ring):
    c, j = False, len(ring) - 1
    for i in range(len(ring)):
        xi, yi, xj, yj = ring[i]["lon"], ring[i]["lat"], ring[j]["lon"], ring[j]["lat"]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def centre(el):
    rings = outer_rings(el)
    pts = [p for r in rings for p in r] or ([el["center"]] if "center" in el else [])
    if not pts:
        return None
    return sum(p["lat"] for p in pts) / len(pts), sum(p["lon"] for p in pts) / len(pts)


def norm(s):
    s = unicodedata.normalize("NFD", (s or "").lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def main():
    os.makedirs(os.path.join(OUT, "buildings"), exist_ok=True)
    print("1/3 seznam šol …")
    res = overpass(f"[out:json][timeout:600];{AREA}nwr[\"amenity\"=\"school\"](area.si);out tags geom;")
    schools = [slim(e) for e in res["elements"] if e.get("tags", {}).get("name")]
    index = []
    for e in schools:
        t = e["tags"]
        c = centre(e) if e["type"] != "node" else (e["lat"], e["lon"])
        if not c:
            continue
        street = " ".join(x for x in (t.get("addr:street") or t.get("addr:place"), t.get("addr:housenumber")) if x)
        city = " ".join(x for x in (t.get("addr:postcode"), t.get("addr:city") or t.get("addr:place")) if x)
        n = norm(t["name"])
        index.append({"t": e["type"][0], "id": e["id"], "n": t["name"], "a": ", ".join(x for x in (street, city) if x),
                      "lat": round(c[0], 6), "lon": round(c[1], 6),
                      "os": 1 if re.search(r"osnovna sola|podruznicna|\bos\b", n) else 0})
    index.sort(key=lambda x: (-x["os"], x["n"]))
    with open(os.path.join(OUT, "schools-si.json"), "w", encoding="utf-8") as f:
        json.dump({"generated": time.strftime("%Y-%m-%d"), "source": "© OpenStreetMap contributors (ODbL)", "list": index},
                  f, ensure_ascii=False, separators=(",", ":"))
    print(f"   {len(index)} šol")

    print("2/3 stavbe v šolskih območjih …")
    res = overpass(f"[out:json][timeout:900][maxsize:2000000000];{AREA}"
                   "(way[\"amenity\"=\"school\"](area.si);relation[\"amenity\"=\"school\"](area.si);)->.s;"
                   ".s map_to_area->.a;"
                   "(way[\"building\"](area.a);relation[\"building\"](area.a);"
                   "way[\"building:part\"](area.a);relation[\"building:part\"](area.a););out tags geom;")
    blds = [slim(e) for e in res["elements"]]
    areas = [e for e in schools if e["type"] in ("way", "relation")]
    boxes = []
    for e in areas:
        rings = outer_rings(e)
        if not rings:
            continue
        pts = [p for r in rings for p in r]
        boxes.append((e, rings, min(p["lat"] for p in pts), max(p["lat"] for p in pts), min(p["lon"] for p in pts), max(p["lon"] for p in pts)))
    per = {id(e): [] for e, *_ in boxes}
    for b in blds:
        c = centre(b)
        if not c:
            continue
        for e, rings, la0, la1, lo0, lo1 in boxes:
            if la0 <= c[0] <= la1 and lo0 <= c[1] <= lo1 and any(inside(c[1], c[0], r) for r in rings):
                per[id(e)].append(b)
    written = 0
    for e, *_ in boxes:
        els = [e] + per[id(e)]
        if e.get("tags", {}).get("building") or per[id(e)]:
            with open(os.path.join(OUT, "buildings", f"{e['type'][0]}{e['id']}.json"), "w", encoding="utf-8") as f:
                json.dump({"elements": els}, f, ensure_ascii=False, separators=(",", ":"))
            written += 1
    print(f"   {written} šol z obrisi")

    print("3/3 stavbe okoli šol, vrisanih kot točka …")
    res = overpass(f"[out:json][timeout:900];{AREA}node[\"amenity\"=\"school\"](area.si)->.n;"
                   "(way(around.n:250)[\"building\"];way(around.n:250)[\"building:part\"];"
                   "way(around.n:300)[\"amenity\"=\"school\"];);out tags geom;")
    near = [slim(e) for e in res["elements"]]
    cents = [(b, centre(b)) for b in near]
    for e in schools:
        if e["type"] != "node":
            continue
        kx = math.cos(math.radians(e["lat"])) * 111320
        els = [b for b, c in cents if c and math.hypot((c[1] - e["lon"]) * kx, (c[0] - e["lat"]) * 110540) < 260]
        if els:
            with open(os.path.join(OUT, "buildings", f"n{e['id']}.json"), "w", encoding="utf-8") as f:
                json.dump({"elements": els}, f, ensure_ascii=False, separators=(",", ":"))
            written += 1
    print(f"   skupaj {written} datotek")


if __name__ == "__main__":
    main()

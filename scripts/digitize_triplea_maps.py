"""
Digitizes official TripleA open-source Axis & Allies 1941 (WW2v6_1941) and
Axis & Allies 1942 2nd Edition (WW2v5_1942_2nd) maps into compact, mobile-ready
SVG polygon + game setup JSON files for Axis & Allies Tactical Advisor.
"""

from __future__ import annotations

import json
import math
import re
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

MAPS = [
    {
        "id": "1941",
        "repo": "triplea-maps/world_war_ii_v6_1941",
        "xml": "map/games/WW2v6_1941.xml",
        "out": "web/src/data/maps/map_1941.json",
    },
    {
        "id": "1942",
        "repo": "triplea-maps/world_war_ii_v5_1942",
        "xml": "map/games/WW2v5_1942_2nd.xml",
        "out": "web/src/data/maps/map_1942.json",
    },
]

PLAYER_MAP = {
    "Russians": "ussr",
    "Germans": "germany",
    "British": "uk",
    "Japanese": "japan",
    "Americans": "usa",
    "Italians": "italy",
}

UNIT_MAP = {
    "infantry": "infantry",
    "artillery": "artillery",
    "armour": "tank",
    "armor": "tank",
    "tank": "tank",
    "aaGun": "aa_gun",
    "fighter": "fighter",
    "bomber": "bomber",
    "transport": "transport",
    "submarine": "submarine",
    "destroyer": "destroyer",
    "cruiser": "cruiser",
    "carrier": "carrier",
    "battleship": "battleship",
}


def fetch_text(repo: str, path: str) -> str:
    url = f"https://raw.githubusercontent.com/{repo}/master/{path}"
    with urllib.request.urlopen(url, timeout=30) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def rdp_simplify(pts: list[tuple[int, int]], eps: float) -> list[tuple[int, int]]:
    """Ramer-Douglas-Peucker polyline simplification to keep SVG crisp & lightweight."""
    if len(pts) <= 4:
        return pts
    # Iterative RDP to avoid recursion limits
    keep = [False] * len(pts)
    keep[0] = True
    keep[-1] = True
    stack = [(0, len(pts) - 1)]
    eps2 = eps * eps
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        x1, y1 = pts[a]
        x2, y2 = pts[b]
        dx, dy = x2 - x1, y2 - y1
        len2 = dx * dx + dy * dy
        max_d2 = -1.0
        idx = a
        for i in range(a + 1, b):
            px, py = pts[i]
            if len2 == 0:
                d2 = (px - x1) ** 2 + (py - y1) ** 2
            else:
                t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / len2))
                projx = x1 + t * dx
                projy = y1 + t * dy
                d2 = (px - projx) ** 2 + (py - projy) ** 2
            if d2 > max_d2:
                max_d2 = d2
                idx = i
        if max_d2 > eps2:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    out = [p for p, k in zip(pts, keep) if k]
    return out if len(out) >= 3 else pts[:3]


def parse_polygons(text: str, scale: float) -> dict[str, list[str]]:
    """Parses TripleA polygons.txt ('Territory Name  < (x,y) ... >') into SVG path strings."""
    result: dict[str, list[str]] = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "<" not in line:
            continue
        name = line.split("<", 1)[0].rstrip("= ").strip()
        rest = line[line.index("<") :]
        polys = re.findall(r"<([^>]+)>", rest)
        svg_paths: list[str] = []
        for poly in polys:
            coords = [(int(x), int(y)) for x, y in re.findall(r"\((\d+)\s*,\s*(\d+)\)", poly)]
            if len(coords) < 3:
                continue
            simp = rdp_simplify(coords, eps=5.0)
            scaled = [(round(x * scale, 1), round(y * scale, 1)) for x, y in simp]
            d = "M " + " L ".join(f"{x:g},{y:g}" for x, y in scaled) + " Z"
            svg_paths.append(d)
        if svg_paths:
            result[name] = svg_paths
    return result


def parse_centers(text: str, scale: float) -> dict[str, tuple[float, float]]:
    """Parses TripleA centers.txt ('Territory Name  (x,y)')."""
    centers: dict[str, tuple[float, float]] = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "(" not in line:
            continue
        name = line.split("(", 1)[0].rstrip("= ").strip()
        m = re.search(r"\((\d+)\s*,\s*(\d+)\)", line)
        if m:
            centers[name] = (round(int(m.group(1)) * scale, 1), round(int(m.group(2)) * scale, 1))
    return centers


def parse_map_props(text: str) -> tuple[int, int]:
    w, h = 2500, 1200
    for line in text.splitlines():
        if line.startswith("map.width="):
            w = int(line.split("=", 1)[1].strip())
        elif line.startswith("map.height="):
            h = int(line.split("=", 1)[1].strip())
    return w, h


def digitize_one(cfg: dict[str, str], root: Path) -> None:
    repo = cfg["repo"]
    print(f"Fetching {cfg['id']} from {repo}...")
    props_txt = fetch_text(repo, "map/map.properties")
    polys_txt = fetch_text(repo, "map/polygons.txt")
    centers_txt = fetch_text(repo, "map/centers.txt")
    xml_txt = fetch_text(repo, cfg["xml"])

    orig_w, orig_h = parse_map_props(props_txt)
    # Normalize map width to 1600 SVG units so pan/zoom math is consistent across 1941 and 1942
    target_w = 1600.0
    scale = target_w / float(orig_w)
    target_h = round(orig_h * scale, 1)

    polygons = parse_polygons(polys_txt, scale)
    centers = parse_centers(centers_txt, scale)

    xml_root = ET.fromstring(xml_txt)

    # 1. Territories (land vs sea)
    terr_water: dict[str, bool] = {}
    for t in xml_root.findall("./map/territory"):
        name = t.attrib["name"]
        terr_water[name] = t.attrib.get("water", "false").lower() == "true"

    # 2. Connections (edges)
    edges_raw: list[tuple[str, str]] = []
    seen_edges: set[tuple[str, str]] = set()
    for c in xml_root.findall("./map/connection"):
        t1, t2 = c.attrib["t1"], c.attrib["t2"]
        key = tuple(sorted((t1, t2)))
        if key not in seen_edges:
            seen_edges.add(key)
            edges_raw.append((t1, t2))

    # 3. Territory attachments (IPC, capital, victoryCity)
    terr_ipc: dict[str, int] = {}
    terr_capital: set[str] = set()
    terr_vc: set[str] = set()
    for att in xml_root.findall("./attachmentList/attachment"):
        if att.attrib.get("type") != "territory":
            continue
        tname = att.attrib.get("attachTo", "")
        for opt in att.findall("option"):
            oname = opt.attrib.get("name")
            oval = opt.attrib.get("value", "")
            if oname == "production":
                terr_ipc[tname] = int(oval)
            elif oname == "capital":
                terr_capital.add(tname)
            elif oname == "victoryCity" and int(oval) > 0:
                terr_vc.add(tname)

    # 4. Initial Owners
    terr_owner: dict[str, str] = {}
    for own in xml_root.findall("./initialize/ownerInitialize/territoryOwner"):
        tname = own.attrib["territory"]
        pname = PLAYER_MAP.get(own.attrib["owner"])
        if pname:
            terr_owner[tname] = pname

    # 5. Initial Units + Industrial Complexes
    terr_units: dict[str, dict[str, dict[str, int]]] = {}
    terr_ic: set[str] = set()
    for up in xml_root.findall("./initialize/unitInitialize/unitPlacement"):
        tname = up.attrib["territory"]
        utype_raw = up.attrib["unitType"]
        qty = int(up.attrib.get("quantity", "1"))
        owner_raw = up.attrib.get("owner", "")
        if utype_raw == "factory":
            terr_ic.add(tname)
            continue
        utype = UNIT_MAP.get(utype_raw)
        nation = PLAYER_MAP.get(owner_raw)
        if not utype or not nation or qty <= 0:
            continue
        terr_units.setdefault(tname, {}).setdefault(nation, {})
        terr_units[tname][nation][utype] = terr_units[tname][nation].get(utype, 0) + qty

    # 6. Initial Resources (IPC Treasury)
    treasuries: dict[str, int] = {"ussr": 0, "germany": 0, "uk": 0, "japan": 0, "usa": 0, "italy": 0}
    for res in xml_root.findall("./initialize/resourceInitialize/resourceGiven"):
        if res.attrib.get("resource") == "PUs":
            nation = PLAYER_MAP.get(res.attrib.get("player", ""))
            if nation:
                treasuries[nation] = int(res.attrib.get("quantity", "0"))

    # Build normalized zones & shapes
    zones: list[dict[str, Any]] = []
    name_to_id: dict[str, str] = {}
    for tname, is_water in terr_water.items():
        zid = slugify(tname)
        name_to_id[tname] = zid
        cx, cy = centers.get(tname, (0.0, 0.0))
        paths = polygons.get(tname, [])
        zones.append(
            {
                "id": zid,
                "name": tname,
                "kind": "sea" if is_water else "land",
                "ipc": terr_ipc.get(tname, 0),
                "owner": None if is_water else terr_owner.get(tname),
                "isCapital": tname in terr_capital,
                "isVictoryCity": tname in terr_vc,
                "hasIndustrialComplex": tname in terr_ic,
                "units": terr_units.get(tname, {}),
                "cx": cx,
                "cy": cy,
                "paths": paths,
            }
        )

    edges: list[dict[str, str]] = []
    for t1, t2 in edges_raw:
        if t1 not in name_to_id or t2 not in name_to_id:
            continue
        w1, w2 = terr_water[t1], terr_water[t2]
        ekind = "sea" if (w1 and w2) else ("land" if (not w1 and not w2) else "coastal")
        edges.append({"from": name_to_id[t1], "to": name_to_id[t2], "kind": ekind})

    output = {
        "rulesetId": cfg["id"],
        "width": target_w,
        "height": target_h,
        "treasuries": treasuries,
        "zones": zones,
        "edges": edges,
    }

    out_path = root / cfg["out"]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(output, separators=(",", ":")), encoding="utf-8")
    size_kb = out_path.stat().st_size / 1024.0
    print(
        f"  -> Saved {out_path.name}: {len(zones)} zones ({sum(1 for z in zones if z['kind']=='land')} land, "
        f"{sum(1 for z in zones if z['kind']=='sea')} sea), {len(edges)} edges, {size_kb:.1f} KB"
    )


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    for cfg in MAPS:
        digitize_one(cfg, root)


if __name__ == "__main__":
    main()

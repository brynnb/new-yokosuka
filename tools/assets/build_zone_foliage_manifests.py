#!/usr/bin/env python3
"""Generate Enhanced 3D foliage manifests for Sakuragaoka (JD00) and Dobuita (D000)."""

import json
import math
import pathlib
import random
from collections import Counter

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
SCAN_PATH = pathlib.Path("/var/tmp/zone_foliage_scans.json")
SAKURAGAOKA_OUT = REPO_ROOT / "play/data/sakuragaoka-enhanced-foliage.json"
DOBUITA_OUT = REPO_ROOT / "play/data/dobuita-enhanced-foliage.json"


def cluster_islands(pts, radius_xz, max_dy=6.0):
    used = [False] * len(pts)
    clusters = []
    for i, p in enumerate(pts):
        if used[i]:
            continue
        q = [i]
        used[i] = True
        grp = []
        while q:
            cur = q.pop()
            grp.append(pts[cur])
            cx, cy, cz = pts[cur]["pos"]
            for j, o in enumerate(pts):
                if not used[j]:
                    if math.hypot(o["pos"][0] - cx, o["pos"][2] - cz) <= radius_xz and abs(o["pos"][1] - cy) <= max_dy:
                        used[j] = True
                        q.append(j)
        min_x = min(g["pos"][0] - g["size"][0] * 0.5 for g in grp)
        max_x = max(g["pos"][0] + g["size"][0] * 0.5 for g in grp)
        min_y = min(g["pos"][1] for g in grp)
        max_y = max(g["maxY"] for g in grp)
        min_z = min(g["pos"][2] - g["size"][2] * 0.5 for g in grp)
        max_z = max(g["pos"][2] + g["size"][2] * 0.5 for g in grp)
        clusters.append({
            "pos": [(min_x + max_x) * 0.5, min_y, (min_z + max_z) * 0.5],
            "maxY": max_y,
            "size": [max_x - min_x, max_y - min_y, max_z - min_z],
            "parts": grp,
        })
    return clusters


def build_sakuragaoka(scan):
    islands = scan["islands"]
    rng = random.Random(19861130)
    placements = []

    # 1. Conifer trees (anchored to exact trunks in hash 5329775a48a9)
    conifer_trunks = cluster_islands([x for x in islands if x["hash"] == "5329775a48a9"], radius_xz=1.35, max_dy=4.5)
    conifer_cards = [x for x in islands if x["hash"] in ("e7fb955278f7", "fa2e3b8a1802")]

    for idx, tr in enumerate(sorted(conifer_trunks, key=lambda c: (c["pos"][2], c["pos"][0]))):
        tx, ty, tz = tr["pos"]
        near = [
            c for c in conifer_cards
            if math.hypot(c["pos"][0] - tx, c["pos"][2] - tz) <= 3.2 and c["maxY"] >= ty + 1.8
        ]
        top_y = max((c["maxY"] for c in near), default=tr["maxY"] + 2.8)
        height = max(4.8, min(9.8, top_y - ty + 0.35))
        if near:
            span_w = max(3.6, min(6.2, max(max(c["size"][0], c["size"][2]) for c in near) * 1.15))
        else:
            span_w = height * 0.56
        model = ("fir_tall_a", "fir_tall_b", "fir_med", "fir_spire")[idx % 4]
        if height < 6.4:
            model = "fir_med" if idx % 2 == 0 else "fir_spire"
        placements.append({
            "id": f"sak_conifer_{idx:02d}",
            "category": "conifer",
            "model": model,
            "pos": [round(tx, 2), round(ty - 0.18, 2), round(tz, 2)],
            "size": [round(span_w, 2), round(height + 0.18, 2), round(span_w, 2)],
            "rotY": round(rng.uniform(0.0, math.tau), 3),
        })

    # 2. Broadleaf & Dark Dome trees (anchored to exact trunks in hash 63665a9363b5)
    tree_trunks = cluster_islands([x for x in islands if x["hash"] == "63665a9363b5"], radius_xz=1.35, max_dy=4.0)
    dome_cards = [x for x in islands if x["hash"] in ("b6e0c86d22e7", "50d4d5f4971a")]
    broad_cards = [x for x in islands if x["hash"] in ("c8d27b80d591", "9018a85e209f", "d6c0a04736ed", "25c40d2fc1f6")]

    for idx, tr in enumerate(sorted(tree_trunks, key=lambda c: (c["pos"][2], c["pos"][0]))):
        tx, ty, tz = tr["pos"]
        near_dome = [c for c in dome_cards if math.hypot(c["pos"][0] - tx, c["pos"][2] - tz) <= 3.2]
        near_broad = [c for c in broad_cards if math.hypot(c["pos"][0] - tx, c["pos"][2] - tz) <= 3.2]
        if len(near_broad) > len(near_dome):
            cat = "broadleaf"
            near = near_broad
            model = ("broadleaf_a", "broadleaf_b", "broadleaf_c")[idx % 3]
        else:
            cat = "dome"
            near = near_dome if near_dome else near_broad
            model = ("dome_tree_a", "dome_tree_b", "dome_tree_c")[idx % 3]
        top_y = max((c["maxY"] for c in near), default=tr["maxY"] + 2.2)
        height = max(4.0, min(7.8, top_y - ty + 0.25))
        if near:
            min_cx = min(c["pos"][0] - c["size"][0] * 0.5 for c in near)
            max_cx = max(c["pos"][0] + c["size"][0] * 0.5 for c in near)
            min_cz = min(c["pos"][2] - c["size"][2] * 0.5 for c in near)
            max_cz = max(c["pos"][2] + c["size"][2] * 0.5 for c in near)
            width = max(4.0, min(6.6, 0.5 * ((max_cx - min_cx) + (max_cz - min_cz))))
        else:
            width = 4.6
        placements.append({
            "id": f"sak_{cat}_{idx:02d}",
            "category": cat,
            "model": model,
            "pos": [round(tx, 2), round(ty - 0.15, 2), round(tz, 2)],
            "size": [round(width, 2), round(height + 0.15, 2), round(width, 2)],
            "rotY": round(rng.uniform(0.0, math.tau), 3),
        })

    # 3. Mounded Garden Bushes (hash 9298b31ed149)
    bush_clusters = cluster_islands([x for x in islands if x["hash"] == "9298b31ed149"], radius_xz=1.5, max_dy=2.2)
    b_idx = 0
    for cl in sorted(bush_clusters, key=lambda c: (c["pos"][2], c["pos"][0])):
        bx, by, bz = cl["pos"]
        sx, sy, sz = cl["size"]
        if sy < 0.35 and max(sx, sz) < 0.65:
            continue
        if max(sx, sz) > 3.0:
            steps = max(2, min(4, int(round(max(sx, sz) / 2.1))))
            along_x = sx >= sz
            for k in range(steps):
                t = (k / (steps - 1)) - 0.5
                ox = bx + (t * (sx * 0.68) if along_x else 0.0)
                oz = bz + (0.0 if along_x else t * (sz * 0.68))
                w = max(1.2, min(2.4, (sz if along_x else sx) * 0.85))
                h = max(0.9, min(2.2, sy * 0.92))
                placements.append({
                    "id": f"sak_bush_{b_idx:03d}",
                    "category": "bush",
                    "model": "mound_gold_a" if b_idx % 2 == 0 else "mound_gold_b",
                    "pos": [round(ox, 2), round(by - 0.06, 2), round(oz, 2)],
                    "size": [round(w, 2), round(h, 2), round(w, 2)],
                    "rotY": round(rng.uniform(0.0, math.tau), 3),
                })
                b_idx += 1
        else:
            w = max(1.1, min(2.5, 0.5 * (sx + sz) * 0.88))
            h = max(0.85, min(2.4, sy * 0.94))
            placements.append({
                "id": f"sak_bush_{b_idx:03d}",
                "category": "bush",
                "model": "mound_gold_a" if b_idx % 2 == 0 else "mound_gold_b",
                "pos": [round(bx, 2), round(by - 0.06, 2), round(bz, 2)],
                "size": [round(w, 2), round(h, 2), round(w, 2)],
                "rotY": round(rng.uniform(0.0, math.tau), 3),
            })
            b_idx += 1

    # 4. Ornamental Airy Shrubs (hash 76c9fa1f3f5a)
    shrub_clusters = cluster_islands([x for x in islands if x["hash"] == "76c9fa1f3f5a"], radius_xz=1.5, max_dy=2.5)
    for idx, cl in enumerate(sorted(shrub_clusters, key=lambda c: (c["pos"][2], c["pos"][0]))):
        sx, sy, sz = cl["size"]
        if sy < 0.35 and max(sx, sz) < 0.65:
            continue
        placements.append({
            "id": f"sak_shrub_{idx:02d}",
            "category": "shrub",
            "model": "shrub_airy_a" if idx % 2 == 0 else "shrub_airy_b",
            "pos": [round(cl["pos"][0], 2), round(cl["pos"][1] - 0.05, 2), round(cl["pos"][2], 2)],
            "size": [round(max(1.3, min(3.2, sx * 0.95)), 2), round(max(1.3, min(3.2, sy * 1.05)), 2), round(max(1.3, min(3.2, sz * 0.95)), 2)],
            "rotY": round(rng.uniform(0.0, math.tau), 3),
        })

    return {
        "schema": "new-yokosuka-enhanced-foliage-v1",
        "worldId": "sakuragaoka",
        "replacedMaterialNames": [],
        "replacedLayerHashes": [
            "5329775a48a9",
            "e7fb955278f7",
            "fa2e3b8a1802",
            "63665a9363b5",
            "c8d27b80d591",
            "b6e0c86d22e7",
            "9018a85e209f",
            "50d4d5f4971a",
            "d6c0a04736ed",
            "25c40d2fc1f6",
            "9298b31ed149",
            "76c9fa1f3f5a",
            "7312377c5106",
        ],
        "placements": placements,
    }


def build_dobuita(scan):
    islands = scan["islands"]
    rng = random.Random(19861201)
    placements = []

    # 1. Suzume Park / Dobuita Pine Conifers (hash 026084c0928c)
    pine_clusters = cluster_islands([x for x in islands if x["hash"] == "026084c0928c"], radius_xz=2.0, max_dy=5.5)
    for idx, cl in enumerate(sorted(pine_clusters, key=lambda c: (c["pos"][2], c["pos"][0]))):
        px, py, pz = cl["pos"]
        sx, sy, sz = cl["size"]
        if sy < 1.2 and max(sx, sz) < 1.2:
            continue
        # Cards sit above ground/trunk; anchor trunk base down near ground (py - ~0.9m)
        base_y = max(-0.2, py - 0.9) if py > 0.4 else py - 0.1
        top_y = cl["maxY"]
        height = max(4.2, min(8.8, top_y - base_y + 0.4))
        span_w = max(3.2, min(5.8, max(sx, sz) * 1.15))
        model = ("fir_tall_a", "fir_tall_b", "fir_med", "fir_spire")[idx % 4]
        placements.append({
            "id": f"dob_conifer_{idx:02d}",
            "category": "conifer",
            "model": model,
            "pos": [round(px, 2), round(base_y, 2), round(pz, 2)],
            "size": [round(span_w, 2), round(height, 2), round(span_w, 2)],
            "rotY": round(rng.uniform(0.0, math.tau), 3),
        })

    # 2. Park / Hillside Broadleaf Trees (hash cc1382f5b572)
    broad_clusters = cluster_islands([x for x in islands if x["hash"] == "cc1382f5b572"], radius_xz=2.8, max_dy=7.0)
    for idx, cl in enumerate(sorted(broad_clusters, key=lambda c: (c["pos"][2], c["pos"][0]))):
        px, py, pz = cl["pos"]
        sx, sy, sz = cl["size"]
        if sy < 1.5:
            continue
        base_y = max(0.0, py - 1.5) if py > 1.5 else py - 0.15
        height = max(4.8, min(9.5, cl["maxY"] - base_y + 0.3))
        width = max(4.2, min(7.2, 0.5 * (sx + sz) * 1.05))
        model = ("broadleaf_a", "broadleaf_b", "broadleaf_c")[idx % 3]
        placements.append({
            "id": f"dob_broadleaf_{idx:02d}",
            "category": "broadleaf",
            "model": model,
            "pos": [round(px, 2), round(base_y, 2), round(pz, 2)],
            "size": [round(width, 2), round(height, 2), round(width, 2)],
            "rotY": round(rng.uniform(0.0, math.tau), 3),
        })

    return {
        "schema": "new-yokosuka-enhanced-foliage-v1",
        "worldId": "dobuita",
        "replacedMaterialNames": [],
        "replacedLayerHashes": [
            "026084c0928c",
            "cc1382f5b572",
        ],
        "placements": placements,
    }


def main():
    scans = json.loads(SCAN_PATH.read_text())
    sak = build_sakuragaoka(scans["sakuragaoka"])
    SAKURAGAOKA_OUT.write_text(json.dumps(sak, indent=2) + "\n")
    print("Sakuragaoka:", len(sak["placements"]), dict(Counter(p["category"] for p in sak["placements"])))

    dob = build_dobuita(scans["dobuita"])
    DOBUITA_OUT.write_text(json.dumps(dob, indent=2) + "\n")
    print("Dobuita:", len(dob["placements"]), dict(Counter(p["category"] for p in dob["placements"])))


if __name__ == "__main__":
    main()

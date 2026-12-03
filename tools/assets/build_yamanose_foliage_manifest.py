#!/usr/bin/env python3
"""Generate play/data/yamanose-enhanced-foliage.json from scanned Yamanose (JU00) geometry."""

import json
import math
import pathlib
import random

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
SCAN_PATH = pathlib.Path("/var/tmp/yamanose-scan/yamanose_foliage.json")
OUT_PATH = REPO_ROOT / "play/data/yamanose-enhanced-foliage.json"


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


def main():
    with open(SCAN_PATH) as f:
        scan = json.load(f)
    islands = scan["islands"]

    rng = random.Random(19861129)
    placements = []

    # 1. All 55 Conifer trees (anchored to exact trunk bases in hash 5329775a48a9)
    conifer_trunks = cluster_islands([x for x in islands if x["hash"] == "5329775a48a9"], radius_xz=1.35, max_dy=4.5)
    conifer_cards = [x for x in islands if x["hash"] == "e7fb955278f7"]

    for idx, tr in enumerate(sorted(conifer_trunks, key=lambda c: (c["pos"][2], c["pos"][0]))):
        tx, ty, tz = tr["pos"]
        # Find nearby conifer foliage cards within 3.2m of trunk to measure exact top height & crown span
        near = [
            c for c in conifer_cards
            if math.hypot(c["pos"][0] - tx, c["pos"][2] - tz) <= 3.2 and c["maxY"] >= ty + 2.0
        ]
        top_y = max((c["maxY"] for c in near), default=tr["maxY"] + 2.8)
        height = max(5.2, min(9.8, top_y - ty + 0.35))
        # Conifer width proportional to height (matches Realistic Fir natural aspect)
        if near:
            span_w = max(3.6, min(6.2, max(max(c["size"][0], c["size"][2]) for c in near) * 1.15))
        else:
            span_w = height * 0.56
        model = ("fir_tall_a", "fir_tall_b", "fir_med", "fir_spire")[idx % 4]
        if height < 6.4:
            model = "fir_med" if idx % 2 == 0 else "fir_spire"
        # Embed trunk root slightly (-0.18m) so sloped hillside trunks never float
        placements.append({
            "id": f"yam_conifer_{idx:02d}",
            "category": "conifer",
            "model": model,
            "pos": [round(tx, 2), round(ty - 0.18, 2), round(tz, 2)],
            "size": [round(span_w, 2), round(height + 0.18, 2), round(span_w, 2)],
            "rotY": round(rng.uniform(0.0, math.tau), 3),
        })

    # 2. Broadleaf & Dark Dome trees (anchored to exact trunks in hash 63665a9363b5)
    tree_trunks = cluster_islands([x for x in islands if x["hash"] == "63665a9363b5"], radius_xz=1.35, max_dy=4.0)
    dome_cards = [x for x in islands if x["hash"] == "b6e0c86d22e7"]
    broad_cards = [x for x in islands if x["hash"] == "c8d27b80d591"]

    for idx, tr in enumerate(sorted(tree_trunks, key=lambda c: (c["pos"][2], c["pos"][0]))):
        tx, ty, tz = tr["pos"]
        near_dome = [c for c in dome_cards if math.hypot(c["pos"][0] - tx, c["pos"][2] - tz) <= 3.0]
        near_broad = [c for c in broad_cards if math.hypot(c["pos"][0] - tx, c["pos"][2] - tz) <= 3.0]
        if len(near_broad) > len(near_dome):
            cat = "broadleaf"
            near = near_broad
            model = ("broadleaf_a", "broadleaf_b", "broadleaf_c")[idx % 3]
        else:
            cat = "dome"
            near = near_dome if near_dome else near_broad
            model = ("dome_tree_a", "dome_tree_b", "dome_tree_c")[idx % 3]
        top_y = max((c["maxY"] for c in near), default=tr["maxY"] + 2.2)
        height = max(4.2, min(7.6, top_y - ty + 0.25))
        if near:
            min_cx = min(c["pos"][0] - c["size"][0] * 0.5 for c in near)
            max_cx = max(c["pos"][0] + c["size"][0] * 0.5 for c in near)
            min_cz = min(c["pos"][2] - c["size"][2] * 0.5 for c in near)
            max_cz = max(c["pos"][2] + c["size"][2] * 0.5 for c in near)
            width = max(4.2, min(6.6, 0.5 * ((max_cx - min_cx) + (max_cz - min_cz))))
        else:
            width = 4.8
        placements.append({
            "id": f"yam_{cat}_{idx:02d}",
            "category": cat,
            "model": model,
            "pos": [round(tx, 2), round(ty - 0.15, 2), round(tz, 2)],
            "size": [round(width, 2), round(height + 0.15, 2), round(width, 2)],
            "rotY": round(rng.uniform(0.0, math.tau), 3),
        })

    # 3. Golden-olive Mounded Bushes (hash ed38efccce86, splitting oversized roadside hedges cleanly)
    bush_clusters = cluster_islands([x for x in islands if x["hash"] == "ed38efccce86"], radius_xz=1.6, max_dy=2.5)
    b_idx = 0
    for cl in sorted(bush_clusters, key=lambda c: (c["pos"][2], c["pos"][0])):
        bx, by, bz = cl["pos"]
        sx, sy, sz = cl["size"]
        # Skip tiny (<0.4m) scraps
        if sy < 0.40 and max(sx, sz) < 0.70:
            continue
        # If a hedge cluster is elongated (> 3.2m), place 2-3 overlapping mounds along its major axis
        if max(sx, sz) > 3.2:
            steps = max(2, min(4, int(round(max(sx, sz) / 2.2))))
            along_x = sx >= sz
            for k in range(steps):
                t = (k / (steps - 1)) - 0.5
                ox = bx + (t * (sx * 0.68) if along_x else 0.0)
                oz = bz + (0.0 if along_x else t * (sz * 0.68))
                w = max(1.4, min(2.4, (sz if along_x else sx) * 0.85))
                h = max(1.0, min(2.2, sy * 0.92))
                placements.append({
                    "id": f"yam_bush_{b_idx:03d}",
                    "category": "bush",
                    "model": "mound_gold_a" if b_idx % 2 == 0 else "mound_gold_b",
                    "pos": [round(ox, 2), round(by - 0.06, 2), round(oz, 2)],
                    "size": [round(w, 2), round(h, 2), round(w, 2)],
                    "rotY": round(rng.uniform(0.0, math.tau), 3),
                })
                b_idx += 1
        else:
            w = max(1.2, min(2.6, 0.5 * (sx + sz) * 0.88))
            h = max(0.9, min(2.4, sy * 0.94))
            placements.append({
                "id": f"yam_bush_{b_idx:03d}",
                "category": "bush",
                "model": "mound_gold_a" if b_idx % 2 == 0 else "mound_gold_b",
                "pos": [round(bx, 2), round(by - 0.06, 2), round(bz, 2)],
                "size": [round(w, 2), round(h, 2), round(w, 2)],
                "rotY": round(rng.uniform(0.0, math.tau), 3),
            })
            b_idx += 1

    # 4. Ornamental Airy Shrubs (hash 76c9fa1f3f5a)
    shrub_clusters = cluster_islands([x for x in islands if x["hash"] == "76c9fa1f3f5a"], radius_xz=1.6, max_dy=2.5)
    for idx, cl in enumerate(shrub_clusters):
        sx, sy, sz = cl["size"]
        placements.append({
            "id": f"yam_shrub_{idx:02d}",
            "category": "shrub",
            "model": "shrub_airy_a" if idx % 2 == 0 else "shrub_airy_b",
            "pos": [round(cl["pos"][0], 2), round(cl["pos"][1] - 0.05, 2), round(cl["pos"][2], 2)],
            "size": [round(max(1.4, sx * 0.95), 2), round(max(1.4, sy * 1.05), 2), round(max(1.4, sz * 0.95), 2)],
            "rotY": round(rng.uniform(0.0, math.tau), 3),
        })

    manifest = {
        "schema": "new-yokosuka-enhanced-foliage-v1",
        "worldId": "yamanose",
        "replacedMaterialNames": [],
        "replacedLayerHashes": [
            "e7fb955278f7",
            "562b4b69e392",
            "fa2e3b8a1802",
            "811c09e7e8c3",
            "5329775a48a9",
            "b6e0c86d22e7",
            "212664fb5bad",
            "50d4d5f4971a",
            "cb9e2d0fc54b",
            "c8d27b80d591",
            "503522f74fdd",
            "9018a85e209f",
            "63665a9363b5",
            "ed38efccce86",
            "225f6b40fa7b",
            "76c9fa1f3f5a",
            "f26c7c784f29",
            "7312377c5106"
        ],
        "placements": placements,
    }
    OUT_PATH.write_text(json.dumps(manifest, indent=2) + "\n")
    from collections import Counter
    print("Wrote", OUT_PATH, "total placements:", len(placements))
    print("By category:", Counter(p["category"] for p in placements))


if __name__ == "__main__":
    main()

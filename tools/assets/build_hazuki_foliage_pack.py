#!/usr/bin/env python3
"""Build the Enhanced-mode Hazuki Residence Grounds 3D foliage asset pack.

Combines selected tree and shrub templates from the Shapespark Low-Poly
Exterior Plants Kit and the Realistic Fir Trees Pack (LOD2), packs color-graded
foliage cards into a single 2048x2048 power-of-two WebP atlas plus compact WebP
bark/needle textures, normalizes every template mesh to unit [1, 1, 1] bounds
with bottom-center pivot at (0, 0, 0), bakes smooth outward canopy normals and
subtle core-to-tip vertex ambient occlusion, and writes a lightweight geometry
GLB to public/assets/enhanced-foliage/hazuki-foliage.glb.

Usage:
  python3 tools/assets/build_hazuki_foliage_pack.py --stage textures
  blender --background --python tools/assets/build_hazuki_foliage_pack.py -- --stage geometry
"""

import argparse
import json
import math
import pathlib
import sys


REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
BUILD_ROOT = pathlib.Path("/var/tmp/hazuki-foliage-build")
SHAPESPARK_GLTF = BUILD_ROOT / "shapespark/source/shapespark-low-poly-plants-kit.gltf"
SHAPESPARK_TEX = BUILD_ROOT / "shapespark/textures"
FIR_FBX = BUILD_ROOT / "realistic-fir/source/Christmass trees pack.fbx"
FIR_TEX = BUILD_ROOT / "realistic-fir/textures"
CHERRY_DIR = pathlib.Path("/var/tmp/hazuki-cherry-build")
CHERRY_ZIP = pathlib.Path("/mnt/data6tb/Downloads/japanese-cherry-tree-low-poly.zip")
OUT_DIR = REPO_ROOT / "public/assets/enhanced-foliage"


SHAPESPARK_ZIP = pathlib.Path("/mnt/data6tb/Downloads/shapespark-low-poly-exterior-plants-kit.zip")
FIR_ZIP = pathlib.Path("/mnt/data6tb/Downloads/realistic-fir-trees-pack-lods-gameready.zip")


def ensure_sources_extracted():
    import io
    import zipfile

    if not SHAPESPARK_GLTF.is_file():
        ss_dir = BUILD_ROOT / "shapespark"
        ss_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(SHAPESPARK_ZIP) as zf:
            zf.extractall(ss_dir)
            inner_ss = ss_dir / "source/shapespark-low-poly-plants-kit.zip"
            if inner_ss.is_file():
                with zipfile.ZipFile(inner_ss) as izf:
                    izf.extractall(ss_dir / "source")
    if not FIR_FBX.is_file():
        fir_dir = BUILD_ROOT / "realistic-fir"
        fir_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(FIR_ZIP) as zf:
            zf.extractall(fir_dir)
            inner_fir = fir_dir / "source/Christmass trees pack.zip"
            if inner_fir.is_file():
                with zipfile.ZipFile(inner_fir) as izf:
                    izf.extractall(fir_dir / "source")
    ensure_cherry_extracted()


def ensure_cherry_extracted():
    if (CHERRY_DIR / "prunusserrulata.obj").is_file():
        return
    import io
    import zipfile

    CHERRY_DIR.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(CHERRY_ZIP) as zf:
        with zipfile.ZipFile(io.BytesIO(zf.read("source/prunusserrulata.zip"))) as izf:
            izf.extractall(CHERRY_DIR)


def dilate_alpha_rgb(im, iterations=6, clear_outside_rgb=(0, 0, 0)):
    """Bleed opaque leaf RGB outward into a narrow mip rim, zeroing unused transparent areas for compact WebP streaming."""
    from PIL import Image, ImageFilter

    rgba = im.convert("RGBA")
    r, g, b, orig_a = rgba.split()
    cur_rgb = Image.merge("RGB", (r, g, b))
    cur_mask = orig_a.point(lambda a: 255 if a >= 64 else 0)
    for _ in range(iterations):
        blurred_rgb = cur_rgb.filter(ImageFilter.BoxBlur(2))
        expanded_mask = cur_mask.filter(ImageFilter.MaxFilter(5))
        cur_rgb = Image.composite(cur_rgb, blurred_rgb, cur_mask)
        cur_mask = expanded_mask
    # Zero RGB outside the dilated mip-bleed halo so WebP macroblocks outside leaves compress to near-zero bytes
    flat_bg = Image.new("RGB", rgba.size, clear_outside_rgb)
    keep_mask = Image.composite(
        Image.new("L", rgba.size, 255),
        cur_mask,
        orig_a.point(lambda a: 255 if a > 4 else 0),
    )
    cur_rgb = Image.composite(cur_rgb, flat_bg, keep_mask)
    cr, cg, cb = cur_rgb.split()
    clean_a = orig_a.point(lambda a: 0 if a <= 4 else a)
    return Image.merge("RGBA", (cr, cg, cb, clean_a))


def grade_foliage_tile(im, r_gain, g_gain, b_gain, gamma=1.0, contrast=1.05):
    """Color-grade an RGBA leaf branch card while preserving alpha."""
    from PIL import Image, ImageEnhance

    rgba = im.convert("RGBA")
    r, g, b, a = rgba.split()

    def map_ch(gain):
        lut = []
        for i in range(256):
            v = (i / 255.0) ** gamma
            v = ((v - 0.45) * contrast + 0.45) * gain
            lut.append(max(0, min(255, int(round(v * 255.0)))))
        return lut

    r = r.point(map_ch(r_gain))
    g = g.point(map_ch(g_gain))
    b = b.point(map_ch(b_gain))
    graded = Image.merge("RGBA", (r, g, b, a))
    return dilate_alpha_rgb(graded, iterations=6)


def place_padded_tile(atlas, tile_im, col, row, cell=512, pad=8):
    """Resize tile into inner (cell - 2*pad) box and clamp-extrude edges into pad."""
    from PIL import Image

    inner = cell - 2 * pad
    resized = tile_im.resize((inner, inner), Image.Resampling.LANCZOS)
    cell_im = Image.new("RGBA", (cell, cell), (0, 0, 0, 0))
    cell_im.paste(resized, (pad, pad))
    # Clamp edges so UV inset never samples across tile boundaries
    top_strip = resized.crop((0, 0, inner, 1)).resize((inner, pad), Image.Resampling.NEAREST)
    bot_strip = resized.crop((0, inner - 1, inner, inner)).resize((inner, pad), Image.Resampling.NEAREST)
    cell_im.paste(top_strip, (pad, 0))
    cell_im.paste(bot_strip, (pad, pad + inner))
    left_strip = cell_im.crop((pad, 0, pad + 1, cell)).resize((pad, cell), Image.Resampling.NEAREST)
    right_strip = cell_im.crop((pad + inner - 1, 0, pad + inner, cell)).resize((pad, cell), Image.Resampling.NEAREST)
    cell_im.paste(left_strip, (0, 0))
    cell_im.paste(right_strip, (pad + inner, 0))
    atlas.paste(cell_im, (col * cell, row * cell))


def build_textures():
    from PIL import Image

    ensure_sources_extracted()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # 1024x1024 power-of-two atlas (4x4 grid of 256x256 padded cards; 16x more pixels per card than 64x64 Dreamcast originals)
    atlas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))

    # Row 0: Dark Dome Evergreen (matches Shenmue prepared_80 rich deep Japanese evergreen)
    dome_sources = [
        SHAPESPARK_TEX / "branch-1-01_7.png",
        SHAPESPARK_TEX / "branch-1-02_6.png",
        SHAPESPARK_TEX / "branch-1-03_10.png",
        SHAPESPARK_TEX / "branch-1-04_8.png",
    ]
    for col, src in enumerate(dome_sources):
        tile = grade_foliage_tile(Image.open(src), r_gain=0.60, g_gain=0.72, b_gain=0.66, gamma=1.08, contrast=1.08)
        place_padded_tile(atlas, tile, col, 0, cell=256, pad=4)

    # Row 1: Warm Broadleaf Courtyard Tree (matches Shenmue prepared_77 warm olive-lime)
    broadleaf_sources = [
        SHAPESPARK_TEX / "branch-01_2.png",
        SHAPESPARK_TEX / "branch-02_1.png",
        SHAPESPARK_TEX / "branch-03_5.png",
        SHAPESPARK_TEX / "branch-04_3.png",
    ]
    for col, src in enumerate(broadleaf_sources):
        tile = grade_foliage_tile(Image.open(src), r_gain=1.06, g_gain=1.10, b_gain=0.84, gamma=0.96, contrast=1.08)
        place_padded_tile(atlas, tile, col, 1, cell=256, pad=4)

    # Row 2: Golden-Olive Mounded Garden Bush (matches Shenmue prepared_82 warm golden-olive)
    gold_sources = [
        SHAPESPARK_TEX / "branch-01_2.png",
        SHAPESPARK_TEX / "branch-02_1.png",
        SHAPESPARK_TEX / "branch-03_5.png",
        SHAPESPARK_TEX / "branch-05_4.png",
    ]
    for col, src in enumerate(gold_sources):
        tile = grade_foliage_tile(Image.open(src), r_gain=1.18, g_gain=1.04, b_gain=0.66, gamma=0.98, contrast=1.12)
        place_padded_tile(atlas, tile, col, 2, cell=256, pad=4)

    # Row 3 cols 0..1: Cool Blue-Green Walkway/Gate Bush (matches hash:aeeb7e8e974e)
    cool_sources = [
        SHAPESPARK_TEX / "branch-01_2.png",
        SHAPESPARK_TEX / "branch-02_1.png",
    ]
    for col, src in enumerate(cool_sources):
        tile = grade_foliage_tile(Image.open(src), r_gain=0.66, g_gain=0.88, b_gain=1.12, gamma=1.04, contrast=1.06)
        place_padded_tile(atlas, tile, col, 3, cell=256, pad=4)

    # Row 3 cols 2..3: Bright Airy Ornamental Shrub (matches Shenmue prepared_76 layered garden green)
    airy_sources = [
        SHAPESPARK_TEX / "branch-01_2.png",
        SHAPESPARK_TEX / "branch-03_5.png",
    ]
    for idx, src in enumerate(airy_sources):
        tile = grade_foliage_tile(Image.open(src), r_gain=0.86, g_gain=1.04, b_gain=0.66, gamma=1.00, contrast=1.08)
        place_padded_tile(atlas, tile, 2 + idx, 3, cell=256, pad=4)

    atlas_path = OUT_DIR / "hazuki_foliage_atlas.webp"
    atlas.save(atlas_path, "WEBP", quality=82, alpha_quality=85, method=6)

    # Shapespark Bark (256x512 warm Japanese garden bark; tiles vertically along trunks)
    bark = Image.open(SHAPESPARK_TEX / "bark_0.jpeg").convert("RGB").resize((256, 512), Image.Resampling.LANCZOS)
    br, bg, bb = bark.split()
    bark = Image.merge(
        "RGB",
        (
            br.point(lambda x: min(255, int(x * 1.04))),
            bg.point(lambda x: min(255, int(x * 0.92))),
            bb.point(lambda x: min(255, int(x * 0.78))),
        ),
    )
    bark_path = OUT_DIR / "hazuki_bark.webp"
    bark.save(bark_path, "WEBP", quality=80, method=6)

    # Realistic Fir Needles (4096x4096 -> 512x512 Japanese sugi/fir green with dilated alpha edges)
    fir_needles_raw = Image.open(FIR_TEX / "BrunchesAlbedo.png").convert("RGBA")
    fir_needles_512 = fir_needles_raw.resize((512, 512), Image.Resampling.LANCZOS)
    fir_needles = grade_foliage_tile(
        fir_needles_512, r_gain=0.90, g_gain=0.96, b_gain=1.08, gamma=1.02, contrast=1.06
    )
    fir_needles_path = OUT_DIR / "hazuki_fir_needles.webp"
    fir_needles.save(fir_needles_path, "WEBP", quality=82, alpha_quality=85, method=6)

    # Realistic Fir Bark (1024x2048 -> 256x512)
    fir_bark = Image.open(FIR_TEX / "BarkAlbedo.png").convert("RGB").resize((256, 512), Image.Resampling.LANCZOS)
    fir_bark_path = OUT_DIR / "hazuki_fir_bark.webp"
    fir_bark.save(fir_bark_path, "WEBP", quality=80, method=6)

    for p in (atlas_path, bark_path, fir_needles_path, fir_bark_path):
        print(f"Wrote {p.name}: {p.stat().st_size / 1024:.1f} KB")
    build_cherry_textures()


def build_cherry_textures():
    from PIL import Image

    ensure_cherry_extracted()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # 1024x512 power-of-two sakura blossom atlas (4x2 grid of 256x256 padded tiles)
    # Graded to Shenmue's soft Somei-Yoshino pale blush pink-white petals while
    # neutralizing purple-plum burgundy leaf casts on dark twigs/leaves.
    cherry_atlas = Image.new("RGBA", (1024, 512), (0, 0, 0, 0))
    for i in range(1, 7):
        rgb = (
            Image.open(CHERRY_DIR / f"nature_blossoms_prunusserrulata_01_m_000{i}.jpg")
            .convert("RGB")
            .resize((248, 248), Image.Resampling.LANCZOS)
        )
        alp = (
            Image.open(CHERRY_DIR / f"nature_blossoms_prunusserrulata_01_m_000{i}_t.png")
            .convert("L")
            .resize((248, 248), Image.Resampling.LANCZOS)
        )
        px = rgb.load()
        for y in range(248):
            for x in range(248):
                pr, pg, pb = px[x, y]
                rn, gn, bn = pr / 255.0, pg / 255.0, pb / 255.0
                luma = 0.299 * rn + 0.587 * gn + 0.114 * bn
                petal_t = max(0.0, min(1.0, (luma - 0.22) / 0.30))
                # Soften dark stems/calyces to warm sakura taupe-olive (no harsh black specks)
                avg_gb = 0.5 * (gn + bn)
                dark_r = min(1.0, (avg_gb * 1.05 + rn * 0.22) * 0.82 + 0.14)
                dark_g = min(1.0, (gn * 0.88 + rn * 0.12) * 0.80 + 0.11)
                dark_b = min(1.0, (bn * 0.84 + gn * 0.12) * 0.78 + 0.12)
                # Pale pastel Somei-Yoshino sakura blush-white petals matching Classic Shenmue
                bright_base = luma ** 0.60
                pet_r = min(1.0, bright_base * 1.09 + 0.12)
                pet_g = min(1.0, bright_base * 0.95 + 0.05)
                pet_b = min(1.0, bright_base * 1.01 + 0.08)
                nr = dark_r * (1.0 - petal_t) + pet_r * petal_t
                ng = dark_g * (1.0 - petal_t) + pet_g * petal_t
                nb = dark_b * (1.0 - petal_t) + pet_b * petal_t
                px[x, y] = (
                    max(0, min(255, int(round(nr * 255.0)))),
                    max(0, min(255, int(round(ng * 255.0)))),
                    max(0, min(255, int(round(nb * 255.0)))),
                )
        r, g, b = rgb.split()
        merged = dilate_alpha_rgb(Image.merge("RGBA", (r, g, b, alp)), iterations=5)
        col = (i - 1) % 4
        row = (i - 1) // 4
        place_padded_tile(cherry_atlas, merged, col, row, cell=256, pad=4)

    cherry_blossoms_path = OUT_DIR / "hazuki_cherry_blossoms.webp"
    cherry_atlas.save(cherry_blossoms_path, "WEBP", quality=84, alpha_quality=86, method=6)

    # Warm dark sakura trunk bark (256x512 power-of-two; tiles smoothly along trunk & boughs)
    cbark = (
        Image.open(CHERRY_DIR / "nature_bark_linden_02_m_0001.jpg")
        .convert("RGB")
        .resize((256, 512), Image.Resampling.LANCZOS)
    )
    cbr, cbg, cbb = cbark.split()
    cbark = Image.merge(
        "RGB",
        (
            cbr.point(lambda x: min(255, int(round(((x / 255.0) ** 1.08) * 195)))),
            cbg.point(lambda x: min(255, int(round(((x / 255.0) ** 1.10) * 168)))),
            cbb.point(lambda x: min(255, int(round(((x / 255.0) ** 1.12) * 146)))),
        ),
    )
    cherry_bark_path = OUT_DIR / "hazuki_cherry_bark.webp"
    cbark.save(cherry_bark_path, "WEBP", quality=82, method=6)

    for p in (cherry_blossoms_path, cherry_bark_path):
        print(f"Wrote {p.name}: {p.stat().st_size / 1024:.1f} KB")


def build_geometry():
    import bpy
    import bmesh
    from mathutils import Matrix, Vector

    ensure_sources_extracted()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Create the 4 clean material placeholders (no embedded textures; bound in Babylon)
    def make_mat(name, alpha_clip=False):
        m = bpy.data.materials.new(name=name)
        m.use_nodes = True
        m.use_backface_culling = not alpha_clip
        if alpha_clip and hasattr(m, "blend_method"):
            m.blend_method = "CLIP"
        return m

    mat_leaves = make_mat("hazuki_leaves", alpha_clip=True)
    mat_bark = make_mat("hazuki_bark", alpha_clip=False)
    mat_fir_needles = make_mat("hazuki_fir_needles", alpha_clip=True)
    mat_fir_bark = make_mat("hazuki_fir_bark", alpha_clip=False)
    mat_cherry_blossoms = make_mat("hazuki_cherry_blossoms", alpha_clip=True)
    mat_cherry_bark = make_mat("hazuki_cherry_bark", alpha_clip=False)

    # Import Shapespark kit into temporary collection
    bpy.ops.import_scene.gltf(filepath=str(SHAPESPARK_GLTF))
    ss_objects = {o.name: o for o in bpy.data.objects if o.type == "MESH"}

    # Import Realistic Fir FBX
    before_objs = set(bpy.data.objects)
    bpy.ops.wm.fbx_import(filepath=str(FIR_FBX))
    fir_objects = {o.name: o for o in (set(bpy.data.objects) - before_objs) if o.type == "MESH"}

    export_collection = bpy.data.collections.new("HazukiExport")
    bpy.context.scene.collection.children.link(export_collection)

    CELL_PAD = 4.0 / 256.0
    CELL_SPAN = 1.0 - 2.0 * CELL_PAD

    def remap_uv_to_cell(uv_x, uv_y, col, row):
        # Sketchfab's external textures/*.png folder is vertically flipped relative
        # to the embedded PNGs inside shapespark-low-poly-plants-kit.gltf (where
        # stems are at the top and leafy tips at the bottom). Invert V here so
        # woody stems attach inward at the core/ground and leafy tips fan outward.
        u_clamped = max(0.0, min(1.0, uv_x))
        v_clamped = 1.0 - max(0.0, min(1.0, uv_y))
        u_inner = CELL_PAD + u_clamped * CELL_SPAN
        v_inner = CELL_PAD + v_clamped * CELL_SPAN
        u_bl = col * 0.25 + u_inner * 0.25
        v_bl = (3 - row) * 0.25 + v_inner * 0.25
        return u_bl, v_bl

    def clone_mesh_baked(src_obj, new_name, rot_z=0.0, scale_xyz=(1.0, 1.0, 1.0), offset_xyz=(0.0, 0.0, 0.0)):
        me = src_obj.data.copy()
        me.name = new_name
        # Bake world matrix first so vertices are in world Z-up meters
        me.transform(src_obj.matrix_world)
        # Center X/Y and zero min Z before applying extra local transform
        xs = [v.co.x for v in me.vertices]
        ys = [v.co.y for v in me.vertices]
        zs = [v.co.z for v in me.vertices]
        cx = 0.5 * (min(xs) + max(xs))
        cy = 0.5 * (min(ys) + max(ys))
        min_z = min(zs)
        me.transform(Matrix.Translation(Vector((-cx, -cy, -min_z))))
        if rot_z != 0.0:
            me.transform(Matrix.Rotation(rot_z, 4, "Z"))
        if scale_xyz != (1.0, 1.0, 1.0):
            sm = Matrix.Identity(4)
            sm[0][0], sm[1][1], sm[2][2] = scale_xyz
            me.transform(sm)
        if offset_xyz != (0.0, 0.0, 0.0):
            me.transform(Matrix.Translation(Vector(offset_xyz)))
        obj = bpy.data.objects.new(new_name, me)
        export_collection.objects.link(obj)
        return obj

    def join_cloned_meshes(parts, new_name):
        bm = bmesh.new()
        mat_list = []
        mat_map = {}
        uv_name = "UVMap"
        for part_obj in parts:
            me = part_obj.data
            # Ensure consistent material table
            part_remap = {}
            for idx, m in enumerate(me.materials):
                key = m.name if m else "__none__"
                if key not in mat_map:
                    mat_map[key] = len(mat_list)
                    mat_list.append(m)
                part_remap[idx] = mat_map[key]
            temp_bm = bmesh.new()
            temp_bm.from_mesh(me)
            for f in temp_bm.faces:
                f.material_index = part_remap.get(f.material_index, 0)
            temp_me = bpy.data.meshes.new("_tmp_join")
            temp_bm.to_mesh(temp_me)
            temp_bm.free()
            bm.from_mesh(temp_me)
            bpy.data.meshes.remove(temp_me)
            bpy.data.objects.remove(part_obj, do_unlink=True)
            bpy.data.meshes.remove(me)
        out_me = bpy.data.meshes.new(new_name)
        bm.to_mesh(out_me)
        bm.free()
        for m in mat_list:
            out_me.materials.append(m)
        obj = bpy.data.objects.new(new_name, out_me)
        export_collection.objects.link(obj)
        return obj

    def assign_shapespark_materials(obj, family_row, col_choices):
        me = obj.data
        orig_mats = [m.name if m else "" for m in me.materials]
        poly_orig_names = [
            orig_mats[poly.material_index] if poly.material_index < len(orig_mats) else ""
            for poly in me.polygons
        ]
        has_bark = any("trunk" in n for n in poly_orig_names)
        uv_layer = me.uv_layers.active.data

        me.materials.clear()
        if has_bark:
            me.materials.append(mat_bark)
            me.materials.append(mat_leaves)
        else:
            me.materials.append(mat_leaves)

        for poly, mname in zip(me.polygons, poly_orig_names):
            if "trunk" in mname:
                poly.material_index = 0
            else:
                slot_idx = 0
                for tok in ("01", "02", "03", "04", "05"):
                    if tok in mname:
                        slot_idx = int(tok) - 1
                        break
                col = col_choices[slot_idx % len(col_choices)]
                for li in poly.loop_indices:
                    ux, uy = uv_layer[li].uv
                    nu, nv = remap_uv_to_cell(ux, uy, col, family_row)
                    uv_layer[li].uv = (nu, nv)
                poly.material_index = 1 if has_bark else 0

    def assign_fir_materials(obj):
        me = obj.data
        orig_mats = [m.name if m else "" for m in me.materials]
        poly_orig_names = [
            orig_mats[poly.material_index] if poly.material_index < len(orig_mats) else ""
            for poly in me.polygons
        ]
        me.materials.clear()
        me.materials.append(mat_fir_bark)
        me.materials.append(mat_fir_needles)
        for poly, mname in zip(me.polygons, poly_orig_names):
            poly.material_index = 0 if "Bark" in mname else 1

    def finalize_unit_template(
        obj,
        canopy_center_z=0.55,
        ao_floor=0.64,
        leaf_mat_names=("hazuki_leaves", "hazuki_fir_needles"),
        clamp_ground=False,
        dome_round=0.0,
    ):
        me = obj.data
        # Optional mound dome shaping & ground tucking for bushes
        if clamp_ground:
            zs = [v.co.z for v in me.vertices]
            max_z = max(zs) if zs else 1.0
            for v in me.vertices:
                if v.co.z < 0.0:
                    v.co.z = 0.0
            if dome_round > 0.0:
                rs = [math.hypot(v.co.x, v.co.y) for v in me.vertices]
                max_r = max(rs) if rs and max(rs) > 1e-4 else 1.0
                for v in me.vertices:
                    r_norm = min(1.0, math.hypot(v.co.x, v.co.y) / max_r)
                    # Gently pull outer upper corners down into a natural rounded garden mound
                    dome_cap = max_z * math.sqrt(max(0.08, 1.0 - 0.72 * (r_norm ** 2)))
                    if v.co.z > dome_cap:
                        v.co.z = v.co.z * (1.0 - dome_round) + dome_cap * dome_round

        # Normalize to exact [1.0, 1.0, 1.0] unit bounds with bottom-center at (0, 0, 0)
        xs = [v.co.x for v in me.vertices]
        ys = [v.co.y for v in me.vertices]
        zs = [v.co.z for v in me.vertices]
        min_x, max_x = min(xs), max(xs)
        min_y, max_y = min(ys), max(ys)
        min_z, max_z = min(zs), max(zs)
        cx = 0.5 * (min_x + max_x)
        cy = 0.5 * (min_y + max_y)
        sx = max(1e-4, max_x - min_x)
        sy = max(1e-4, max_y - min_y)
        sz = max(1e-4, max_z - min_z)
        for v in me.vertices:
            v.co.x = (v.co.x - cx) / sx
            v.co.y = (v.co.y - cy) / sy
            v.co.z = (v.co.z - min_z) / sz

        # Identify which material indices are foliage cards vs solid bark
        leaf_indices = {
            i for i, m in enumerate(me.materials) if m and m.name in leaf_mat_names
        }

        # Smooth canopy outward normals for foliage loops (keeps original smooth normals on bark)
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        center = Vector((0.0, 0.0, canopy_center_z))
        loop_normals = []
        for poly in me.polygons:
            is_leaf = poly.material_index in leaf_indices
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                co = me.vertices[vi].co
                if is_leaf:
                    radial = Vector((co.x - center.x, co.y - center.y, (co.z - center.z) * 0.85))
                    if radial.length < 1e-4:
                        radial = Vector((0.0, 0.0, 1.0))
                    else:
                        radial.normalize()
                    blended = (radial * 0.76 + Vector((0.0, 0.0, 1.0)) * 0.24).normalized()
                    loop_normals.append(blended)
                else:
                    n = me.vertices[vi].normal.copy()
                    if n.length < 1e-4:
                        n = poly.normal.copy()
                    loop_normals.append(n.normalized())
        me.normals_split_custom_set(loop_normals)

        # Subtle vertex-color AO (darker inner core/underside, bright sun-kissed outer tips)
        while me.color_attributes:
            me.color_attributes.remove(me.color_attributes[0])
        col_attr = me.color_attributes.new(name="COLOR_0", type="BYTE_COLOR", domain="CORNER")
        for poly in me.polygons:
            is_leaf = poly.material_index in leaf_indices
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                co = me.vertices[vi].co
                if is_leaf:
                    r_dist = min(1.0, math.hypot(co.x, co.y) / 0.45)
                    h_fac = max(0.0, min(1.0, co.z))
                    exposure = 0.55 * r_dist + 0.45 * h_fac
                    shade = ao_floor + (1.0 - ao_floor) * (exposure ** 0.85)
                    # Slight warm sunlit lift at outer top tips
                    cr = min(1.0, shade * 1.02)
                    cg = min(1.0, shade * 1.01)
                    cb = min(1.0, shade * 0.97)
                    col_attr.data[li].color = (cr, cg, cb, 1.0)
                else:
                    h_fac = max(0.0, min(1.0, co.z / 0.5))
                    shade = 0.72 + 0.28 * h_fac
                    col_attr.data[li].color = (shade, shade, shade, 1.0)

    templates = {}

    # 1. Realistic Fir Conifers (hybrid: clean LOD2 trunk bark + full lush LOD1 pine needles for compact browser streaming!)
    def build_hybrid_fir(out_name, lod2_name, needle_lod_name):
        lod2_bark = clone_mesh_baked(fir_objects[lod2_name], f"_{out_name}_bark")
        bm_b = bmesh.new()
        bm_b.from_mesh(lod2_bark.data)
        b_mats = [m.name if m else "" for m in lod2_bark.data.materials]
        for f in list(bm_b.faces):
            if "Bark" not in (b_mats[f.material_index] if f.material_index < len(b_mats) else ""):
                bm_b.faces.remove(f)
        bm_b.to_mesh(lod2_bark.data)
        bm_b.free()

        lod_needles = clone_mesh_baked(fir_objects[needle_lod_name], f"_{out_name}_needles")
        bm_n = bmesh.new()
        bm_n.from_mesh(lod_needles.data)
        n_mats = [m.name if m else "" for m in lod_needles.data.materials]
        for f in list(bm_n.faces):
            if "Bark" in (n_mats[f.material_index] if f.material_index < len(n_mats) else ""):
                bm_n.faces.remove(f)
        bm_n.to_mesh(lod_needles.data)
        bm_n.free()

        joined = join_cloned_meshes([lod2_bark, lod_needles], out_name)
        assign_fir_materials(joined)
        return joined

    fir_specs = [
        ("fir_tall_a", "Christmas tree_2_LOD2", "Christmas tree_2_LOD1", 0.45, 0.66),
        ("fir_tall_b", "Christmas tree_3_LOD2", "Christmas tree_3_LOD1", 0.45, 0.66),
        ("fir_med", "Christmas tree_6_LOD2", "Christmas tree_6_LOD1", 0.42, 0.66),
        ("fir_spire", "Christmas tree_5_LOD2", "Christmas tree_5_LOD1", 0.48, 0.68),
    ]
    for out_name, lod2_name, lod0_name, cz, ao in fir_specs:
        obj = build_hybrid_fir(out_name, lod2_name, lod0_name)
        finalize_unit_template(obj, canopy_center_z=cz, ao_floor=ao)
        templates[out_name] = sum(len(p.vertices) - 2 for p in obj.data.polygons)

    # 2. Dark Dome Evergreens (Shapespark Tree-02-1..3, Row 0)
    dome_specs = [
        ("dome_tree_a", "Tree-02-1"),
        ("dome_tree_b", "Tree-02-2"),
        ("dome_tree_c", "Tree-02-3"),
    ]
    for out_name, src_name in dome_specs:
        obj = clone_mesh_baked(ss_objects[src_name], out_name)
        # Lower foliage skirt slightly so dark evergreen domes match Shenmue's lush low dome silhouette
        orig_mats = [m.name if m else "" for m in obj.data.materials]
        leaf_verts = set()
        for p in obj.data.polygons:
            if "trunk" not in orig_mats[p.material_index]:
                leaf_verts.update(p.vertices)
        for vi in leaf_verts:
            v = obj.data.vertices[vi]
            v.co.z = max(0.25, v.co.z * 0.90 - 0.35)
        assign_shapespark_materials(obj, family_row=0, col_choices=[0, 1, 2, 3, 1])
        finalize_unit_template(obj, canopy_center_z=0.56, ao_floor=0.62)
        templates[out_name] = sum(len(p.vertices) - 2 for p in obj.data.polygons)

    # 3. Warm Broadleaf Courtyard Trees (Shapespark Tree-01-2, Tree-01-3, Tree-03-2 + fuller rounded crown, Row 1)
    broadleaf_specs = [
        ("broadleaf_a", "Tree-01-2"),
        ("broadleaf_b", "Tree-01-3"),
        ("broadleaf_c", "Tree-03-2"),
    ]
    for out_name, src_name in broadleaf_specs:
        base_t = clone_mesh_baked(ss_objects[src_name], f"_{out_name}_base")
        # Gently round protruding top twigs into a sculpted Japanese courtyard canopy
        zs = [v.co.z for v in base_t.data.vertices]
        max_z = max(zs)
        rs = [math.hypot(v.co.x, v.co.y) for v in base_t.data.vertices]
        max_r = max(rs) if rs else 1.0
        orig_mats = [m.name if m else "" for m in base_t.data.materials]
        leaf_verts = set()
        for p in base_t.data.polygons:
            if "trunk" not in orig_mats[p.material_index]:
                leaf_verts.update(p.vertices)
        for vi in leaf_verts:
            v = base_t.data.vertices[vi]
            r_norm = min(1.0, math.hypot(v.co.x, v.co.y) / max(1e-4, max_r))
            cap_z = max_z * (0.91 - 0.16 * (r_norm ** 2))
            if v.co.z > cap_z:
                v.co.z = cap_z + (v.co.z - cap_z) * 0.28
            v.co.x *= 1.08
            v.co.y *= 1.08
        base_t.name = out_name
        base_t.data.name = out_name
        assign_shapespark_materials(base_t, family_row=1, col_choices=[0, 1, 2, 3, 2])
        finalize_unit_template(base_t, canopy_center_z=0.64, ao_floor=0.66)
        templates[out_name] = sum(len(p.vertices) - 2 for p in base_t.data.polygons)

    # 4. Golden-Olive Mounded Garden Bushes (lush crossed Bush-01/02 mounds, Row 2)
    p1 = clone_mesh_baked(ss_objects["Bush-01"], "_mg1a", rot_z=0.0, offset_xyz=(0.0, 0.0, -0.10))
    p2 = clone_mesh_baked(ss_objects["Bush-02"], "_mg1b", rot_z=1.57, scale_xyz=(0.94, 0.94, 0.92), offset_xyz=(0.0, 0.0, -0.12))
    mound_gold_a = join_cloned_meshes([p1, p2], "mound_gold_a")
    assign_shapespark_materials(mound_gold_a, family_row=2, col_choices=[0, 1, 2, 3, 0])
    finalize_unit_template(mound_gold_a, canopy_center_z=0.38, ao_floor=0.62, clamp_ground=True, dome_round=0.45)
    templates["mound_gold_a"] = sum(len(p.vertices) - 2 for p in mound_gold_a.data.polygons)

    p3 = clone_mesh_baked(ss_objects["Bush-02"], "_mg2a", rot_z=0.5, offset_xyz=(0.0, 0.0, -0.10))
    p4 = clone_mesh_baked(ss_objects["Bush-01"], "_mg2b", rot_z=2.45, scale_xyz=(0.96, 0.92, 0.88), offset_xyz=(0.0, 0.0, -0.12))
    mound_gold_b = join_cloned_meshes([p3, p4], "mound_gold_b")
    assign_shapespark_materials(mound_gold_b, family_row=2, col_choices=[1, 2, 3, 0, 2])
    finalize_unit_template(mound_gold_b, canopy_center_z=0.36, ao_floor=0.62, clamp_ground=True, dome_round=0.50)
    templates["mound_gold_b"] = sum(len(p.vertices) - 2 for p in mound_gold_b.data.polygons)

    # 5. Cool Blue-Green Walkway/Gate Mounded Bush (Row 3 cols 0..1)
    p5 = clone_mesh_baked(ss_objects["Bush-02"], "_mc1a", rot_z=0.2, offset_xyz=(0.0, 0.0, -0.10))
    p6 = clone_mesh_baked(ss_objects["Bush-01"], "_mc1b", rot_z=1.85, scale_xyz=(0.95, 0.95, 0.92), offset_xyz=(0.0, 0.0, -0.12))
    mound_cool_a = join_cloned_meshes([p5, p6], "mound_cool_a")
    assign_shapespark_materials(mound_cool_a, family_row=3, col_choices=[0, 1, 0, 1, 1])
    finalize_unit_template(mound_cool_a, canopy_center_z=0.38, ao_floor=0.64, clamp_ground=True, dome_round=0.48)
    templates["mound_cool_a"] = sum(len(p.vertices) - 2 for p in mound_cool_a.data.polygons)

    # 6. Bright Airy Ornamental Shrubs (multi-stem layered Japanese garden shrubs from Bush-05, Row 3 cols 2..3)
    shrub_airy_a = clone_mesh_baked(ss_objects["Bush-05"], "shrub_airy_a")
    assign_shapespark_materials(shrub_airy_a, family_row=3, col_choices=[2, 3, 2, 3, 2])
    finalize_unit_template(shrub_airy_a, canopy_center_z=0.55, ao_floor=0.66)
    templates["shrub_airy_a"] = sum(len(p.vertices) - 2 for p in shrub_airy_a.data.polygons)

    shrub_airy_b = clone_mesh_baked(ss_objects["Bush-05"], "shrub_airy_b", rot_z=2.1, scale_xyz=(0.92, 1.08, 0.94))
    assign_shapespark_materials(shrub_airy_b, family_row=3, col_choices=[3, 2, 3, 2, 3])
    finalize_unit_template(shrub_airy_b, canopy_center_z=0.52, ao_floor=0.66)
    templates["shrub_airy_b"] = sum(len(p.vertices) - 2 for p in shrub_airy_b.data.polygons)

    # 7. Courtyard Cherry Tree (prunusserrulata.obj, root-anchored in native meters!)
    ensure_cherry_extracted()
    before_cherry = set(bpy.data.objects)
    bpy.ops.wm.obj_import(
        filepath=str(CHERRY_DIR / "prunusserrulata.obj"),
        forward_axis="NEGATIVE_Z",
        up_axis="Y",
    )
    cherry_src = [o for o in (set(bpy.data.objects) - before_cherry) if o.type == "MESH"][0]
    cherry_me = cherry_src.data.copy()
    cherry_me.name = "cherry_tree"
    cherry_me.transform(cherry_src.matrix_world)

    c_orig_mats = [m.name if m else "" for m in cherry_me.materials]
    c_poly_mats = [
        c_orig_mats[p.material_index] if p.material_index < len(c_orig_mats) else ""
        for p in cherry_me.polygons
    ]
    bark_vis = {
        vi
        for p, mn in zip(cherry_me.polygons, c_poly_mats)
        if "bark" in mn
        for vi in p.vertices
    }
    min_cz = min(cherry_me.vertices[vi].co.z for vi in bark_vis)
    base_cvs = [
        cherry_me.vertices[vi].co
        for vi in bark_vis
        if cherry_me.vertices[vi].co.z <= min_cz + 0.45
    ]
    root_cx = sum(v.x for v in base_cvs) / len(base_cvs)
    root_cy = sum(v.y for v in base_cvs) / len(base_cvs)
    cherry_me.transform(Matrix.Translation(Vector((-root_cx, -root_cy, -min_cz))))

    # Sculpt trunk girth, subtle extra trunk lean, and lower-canopy clearance (~1.9m)
    # to match Shenmue's mature courtyard cherry tree silhouette
    trunk_slice_2m = [
        cherry_me.vertices[vi].co
        for vi in bark_vis
        if 1.6 <= cherry_me.vertices[vi].co.z <= 2.4
    ]
    lean_dir = Vector((
        sum(v.x for v in trunk_slice_2m) / len(trunk_slice_2m),
        sum(v.y for v in trunk_slice_2m) / len(trunk_slice_2m),
        0.0,
    ))
    if lean_dir.length > 1e-4:
        lean_dir.normalize()

    for vi, v in enumerate(cherry_me.vertices):
        z = v.co.z
        # Smooth extra ~0.36m lean along the natural trunk lean axis up to z=3.2m
        lean_amt = 0.36 * min(1.0, max(0.0, z / 3.2))
        if vi in bark_vis and z < 3.2:
            # Thicken mature old-growth lower trunk around its local centerline
            axis_t = z / 3.2
            girth = 1.32 - 0.32 * axis_t
            cx_z = lean_dir.x * (0.42 * axis_t)
            cy_z = lean_dir.y * (0.42 * axis_t)
            v.co.x = cx_z + (v.co.x - cx_z) * girth
            v.co.y = cy_z + (v.co.y - cy_z) * girth
        v.co.x += lean_dir.x * lean_amt
        v.co.y += lean_dir.y * lean_amt
        # Tuck low-hanging blossom sprigs up to ~1.95m so the leaning trunk is clearly visible
        if vi not in bark_vis and z < 3.0:
            v.co.z = 1.92 + max(0.0, z - 0.55) * (1.08 / 2.45)

    # Remap 6 blossom materials into 4x2 atlas (2048x1024) and keep bark repeating UVs
    c_uv = cherry_me.uv_layers.active.data
    cherry_me.materials.clear()
    cherry_me.materials.append(mat_cherry_bark)
    cherry_me.materials.append(mat_cherry_blossoms)

    for poly, mname in zip(cherry_me.polygons, c_poly_mats):
        if "bark" in mname:
            poly.material_index = 0
        else:
            b_idx = 0
            for k in range(1, 7):
                if f"000{k}" in mname:
                    b_idx = k - 1
                    break
            col = b_idx % 4
            row = b_idx // 4
            for li in poly.loop_indices:
                ux, uy = c_uv[li].uv
                u_inner = CELL_PAD + max(0.0, min(1.0, ux)) * CELL_SPAN
                v_inner = CELL_PAD + max(0.0, min(1.0, uy)) * CELL_SPAN
                c_uv[li].uv = (col * 0.25 + u_inner * 0.25, (1 - row) * 0.50 + v_inner * 0.50)
            poly.material_index = 1

    # Smooth outward sakura canopy normals + airy luminous vertex AO (0.76..1.00)
    blos_vis = {
        vi for p in cherry_me.polygons if p.material_index == 1 for vi in p.vertices
    }
    b_coords = [cherry_me.vertices[vi].co for vi in blos_vis]
    canopy_ctr = Vector((
        sum(v.x for v in b_coords) / len(b_coords),
        sum(v.y for v in b_coords) / len(b_coords),
        sum(v.z for v in b_coords) / len(b_coords),
    ))
    max_cr = max(math.hypot(v.x - canopy_ctr.x, v.y - canopy_ctr.y) for v in b_coords)
    max_ch = max(v.co.z for v in cherry_me.vertices)

    cherry_me.polygons.foreach_set("use_smooth", [True] * len(cherry_me.polygons))
    c_normals = []
    for poly in cherry_me.polygons:
        is_blossom = poly.material_index == 1
        for li in poly.loop_indices:
            vi = cherry_me.loops[li].vertex_index
            co = cherry_me.vertices[vi].co
            if is_blossom:
                rad_v = Vector((co.x - canopy_ctr.x, co.y - canopy_ctr.y, (co.z - canopy_ctr.z) * 0.85))
                if rad_v.length < 1e-4:
                    rad_v = Vector((0.0, 0.0, 1.0))
                else:
                    rad_v.normalize()
                c_normals.append((rad_v * 0.72 + Vector((0.0, 0.0, 1.0)) * 0.28).normalized())
            else:
                n = cherry_me.vertices[vi].normal.copy()
                if n.length < 1e-4:
                    n = poly.normal.copy()
                c_normals.append(n.normalized())
    cherry_me.normals_split_custom_set(c_normals)

    while cherry_me.color_attributes:
        cherry_me.color_attributes.remove(cherry_me.color_attributes[0])
    c_col = cherry_me.color_attributes.new(name="COLOR_0", type="BYTE_COLOR", domain="CORNER")
    for poly in cherry_me.polygons:
        is_blossom = poly.material_index == 1
        for li in poly.loop_indices:
            vi = cherry_me.loops[li].vertex_index
            co = cherry_me.vertices[vi].co
            if is_blossom:
                r_dist = min(1.0, math.hypot(co.x - canopy_ctr.x, co.y - canopy_ctr.y) / max(1e-4, max_cr * 0.85))
                h_fac = max(0.0, min(1.0, co.z / max(1e-4, max_ch)))
                exp = 0.55 * r_dist + 0.45 * h_fac
                sh = 0.76 + 0.24 * (exp ** 0.8)
                c_col.data[li].color = (min(1.0, sh * 1.02), sh, min(1.0, sh * 1.01), 1.0)
            else:
                h_fac = max(0.0, min(1.0, co.z / 3.5))
                sh = 0.78 + 0.22 * h_fac
                c_col.data[li].color = (sh, sh, sh, 1.0)

    cherry_obj = bpy.data.objects.new("cherry_tree", cherry_me)
    export_collection.objects.link(cherry_obj)
    # Gently decimate only the dense upper-branch bark triangles (preserving 100% of sakura blossom cards!)
    vg = cherry_obj.vertex_groups.new(name="bark_only")
    bark_vert_indices = sorted({
        vi for p in cherry_me.polygons if p.material_index == 0 for vi in p.vertices
    })
    blos_vert_indices = {
        vi for p in cherry_me.polygons if p.material_index == 1 for vi in p.vertices
    }
    vg.add([vi for vi in bark_vert_indices if vi not in blos_vert_indices], 1.0, "REPLACE")
    dec = cherry_obj.modifiers.new(name="DecimateBark", type="DECIMATE")
    dec.ratio = 0.55
    dec.vertex_group = "bark_only"
    bpy.context.view_layer.objects.active = cherry_obj
    bpy.ops.object.modifier_apply(modifier=dec.name)
    templates["cherry_tree"] = sum(len(p.vertices) - 2 for p in cherry_obj.data.polygons)

    # Remove all imported source objects not in HazukiExport
    keep_objs = set(export_collection.objects)
    for obj in list(bpy.data.objects):
        if obj not in keep_objs:
            bpy.data.objects.remove(obj, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in keep_objs:
        obj.select_set(True)

    glb_path = OUT_DIR / "hazuki-foliage.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_materials="EXPORT",
    )
    quantize_glb_in_place(glb_path)
    print(f"Wrote {glb_path.name}: {glb_path.stat().st_size / 1024:.1f} KB")
    print("Templates:", json.dumps(templates, indent=2))


def quantize_glb_in_place(glb_path):
    """Apply KHR_mesh_quantization (BYTE normalized normals + USHORT normalized [0..1] UVs + BYTE_COLOR) to cut GLB streaming size."""
    import struct

    raw = glb_path.read_bytes()
    magic, version, _total_len = struct.unpack_from("<III", raw, 0)
    if magic != 0x46546C67:
        return
    json_len, json_type = struct.unpack_from("<II", raw, 12)
    gltf = json.loads(raw[20 : 20 + json_len].decode("utf-8"))
    bin_offset = 20 + json_len
    if bin_offset >= len(raw):
        return
    bin_len, _bin_type = struct.unpack_from("<II", raw, bin_offset)
    bin_data = raw[bin_offset + 8 : bin_offset + 8 + bin_len]

    accessors = gltf.get("accessors", [])
    buffer_views = gltf.get("bufferViews", [])

    # Collect which accessors are used for which semantic
    pos_accs = set()
    normal_accs = set()
    uv_accs = set()
    color_accs = set()
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "POSITION" in attrs:
                pos_accs.add(attrs["POSITION"])
            if "NORMAL" in attrs:
                normal_accs.add(attrs["NORMAL"])
            if "TEXCOORD_0" in attrs:
                uv_accs.add(attrs["TEXCOORD_0"])
            if "COLOR_0" in attrs:
                color_accs.add(attrs["COLOR_0"])

    # Rebuild compact binary buffer view-by-view
    bv_to_acc = {}
    for ai, acc in enumerate(accessors):
        if "bufferView" in acc and acc.get("byteOffset", 0) == 0:
            bv_to_acc.setdefault(acc["bufferView"], []).append(ai)

    new_bin = bytearray()
    used_quant = False

    for bvi, bv in enumerate(buffer_views):
        old_off = bv.get("byteOffset", 0)
        old_len = bv["byteLength"]
        chunk = bin_data[old_off : old_off + old_len]
        ais = bv_to_acc.get(bvi, [])
        if len(ais) == 1 and bv.get("byteStride") is None:
            ai = ais[0]
            acc = accessors[ai]
            cnt = acc["count"]
            ctype = acc["componentType"]
            atype = acc["type"]
            if ai in pos_accs and ctype == 5126 and atype == "VEC3" and old_len == cnt * 12:
                pts = [struct.unpack_from("<fff", chunk, i * 12) for i in range(cnt)]
                min_c = min(min(p) for p in pts)
                max_c = max(max(p) for p in pts)
                if min_c >= -1.0001 and max_c <= 1.0001:
                    # Unit-normalized [-1..1] template: quantize VEC3 float -> 8-byte aligned normalized SHORT (0.03mm precision)
                    out = bytearray(cnt * 8)
                    mins = [32767, 32767, 32767]
                    maxs = [-32767, -32767, -32767]
                    for i, (px, py, pz) in enumerate(pts):
                        qx = max(-32767, min(32767, int(round(max(-1.0, min(1.0, px)) * 32767.0))))
                        qy = max(-32767, min(32767, int(round(max(-1.0, min(1.0, py)) * 32767.0))))
                        qz = max(-32767, min(32767, int(round(max(-1.0, min(1.0, pz)) * 32767.0))))
                        struct.pack_into("<hhhh", out, i * 8, qx, qy, qz, 0)
                        mins = [min(mins[0], qx), min(mins[1], qy), min(mins[2], qz)]
                        maxs = [max(maxs[0], qx), max(maxs[1], qy), max(maxs[2], qz)]
                    chunk = bytes(out)
                    bv["byteStride"] = 8
                    acc["componentType"] = 5122
                    acc["normalized"] = True
                    acc["min"] = mins
                    acc["max"] = maxs
                    used_quant = True
            elif ai in normal_accs and ctype == 5126 and atype == "VEC3" and old_len == cnt * 12:
                # Quantize VEC3 float normals -> 4-byte aligned normalized BYTE (stride 4)
                out = bytearray(cnt * 4)
                mins = [127, 127, 127]
                maxs = [-127, -127, -127]
                for i in range(cnt):
                    nx, ny, nz = struct.unpack_from("<fff", chunk, i * 12)
                    qx = max(-127, min(127, int(round(nx * 127.0))))
                    qy = max(-127, min(127, int(round(ny * 127.0))))
                    qz = max(-127, min(127, int(round(nz * 127.0))))
                    struct.pack_into("<bbbb", out, i * 4, qx, qy, qz, 0)
                    mins = [min(mins[0], qx), min(mins[1], qy), min(mins[2], qz)]
                    maxs = [max(maxs[0], qx), max(maxs[1], qy), max(maxs[2], qz)]
                chunk = bytes(out)
                bv["byteStride"] = 4
                acc["componentType"] = 5120
                acc["normalized"] = True
                acc["min"] = mins
                acc["max"] = maxs
                used_quant = True
            elif ai in uv_accs and ctype == 5126 and atype == "VEC2" and old_len == cnt * 8:
                uv_vals = [struct.unpack_from("<ff", chunk, i * 8) for i in range(cnt)]
                min_u = min(u for u, _ in uv_vals)
                max_u = max(u for u, _ in uv_vals)
                min_v = min(v for _, v in uv_vals)
                max_v = max(v for _, v in uv_vals)
                if min_u >= -1e-4 and max_u <= 1.0001 and min_v >= -1e-4 and max_v <= 1.0001:
                    out = bytearray(cnt * 4)
                    mins = [65535, 65535]
                    maxs = [0, 0]
                    for i, (u, v) in enumerate(uv_vals):
                        qu = max(0, min(65535, int(round(max(0.0, min(1.0, u)) * 65535.0))))
                        qv = max(0, min(65535, int(round(max(0.0, min(1.0, v)) * 65535.0))))
                        struct.pack_into("<HH", out, i * 4, qu, qv)
                        mins = [min(mins[0], qu), min(mins[1], qv)]
                        maxs = [max(maxs[0], qu), max(maxs[1], qv)]
                    chunk = bytes(out)
                    acc["componentType"] = 5123
                    acc["normalized"] = True
                    acc["min"] = mins
                    acc["max"] = maxs
                    used_quant = True
            elif ai in color_accs and ctype in (5123, 5126) and atype == "VEC4":
                # Convert USHORT/FLOAT VEC4 vertex colors -> 4-byte UNSIGNED_BYTE normalized (standard glTF 2.0!)
                out = bytearray(cnt * 4)
                for i in range(cnt):
                    if ctype == 5126:
                        r, g, b, a = struct.unpack_from("<ffff", chunk, i * 16)
                    else:
                        ru, gu, bu, au = struct.unpack_from("<HHHH", chunk, i * 8)
                        r, g, b, a = ru / 65535.0, gu / 65535.0, bu / 65535.0, au / 65535.0
                    struct.pack_into(
                        "<BBBB",
                        out,
                        i * 4,
                        max(0, min(255, int(round(r * 255.0)))),
                        max(0, min(255, int(round(g * 255.0)))),
                        max(0, min(255, int(round(b * 255.0)))),
                        max(0, min(255, int(round(a * 255.0)))),
                    )
                chunk = bytes(out)
                acc["componentType"] = 5121
                acc["normalized"] = True
                acc.pop("min", None)
                acc.pop("max", None)

        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        bv["byteOffset"] = len(new_bin)
        bv["byteLength"] = len(chunk)
        new_bin.extend(chunk)

    while len(new_bin) % 4 != 0:
        new_bin.append(0)
    gltf["buffers"][0]["byteLength"] = len(new_bin)

    if used_quant:
        ext_used = gltf.setdefault("extensionsUsed", [])
        if "KHR_mesh_quantization" not in ext_used:
            ext_used.append("KHR_mesh_quantization")
        ext_req = gltf.setdefault("extensionsRequired", [])
        if "KHR_mesh_quantization" not in ext_req:
            ext_req.append("KHR_mesh_quantization")

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
    out_glb = bytearray()
    out_glb.extend(struct.pack("<III", 0x46546C67, 2, total_len))
    out_glb.extend(struct.pack("<II", len(json_bytes), 0x4E4F534A))
    out_glb.extend(json_bytes)
    out_glb.extend(struct.pack("<II", len(new_bin), 0x004E4942))
    out_glb.extend(new_bin)
    glb_path.write_bytes(bytes(out_glb))


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=("textures", "geometry"), required=True)
    args = parser.parse_args(argv)
    if args.stage == "textures":
        build_textures()
    else:
        build_geometry()


if __name__ == "__main__":
    main()

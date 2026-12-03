#!/usr/bin/env python3
"""Build the Enhanced-mode Potted Plants & Bonsai streaming asset pack.

Combines and optimizes selected bonsai, houseplants, succulents, orchids, herbs,
and ceramic/terracotta/stoneware pots from:
  - house-plants.zip
  - bonsai.zip
  - vietnamese-bonsai.zip
  - japanese-maple-bonsai.zip

Outputs two compact power-of-two WebP atlases and a quantized GLB template pack
to public/assets/enhanced-plants/:
  - potted_plants_opaque.webp (1024x1024 RGB, 4x4 grid of 256x256 padded tiles)
  - potted_plants_alpha.webp  (2048x1024 RGBA, 4x2 grid of 512x512 padded tiles)
  - potted-plants.glb         (unit [1, 1, 1] bottom-centered templates, quantized)

Usage:
  blender --background --disable-autoexec --python tools/assets/build_enhanced_potted_plants.py -- --stage extract
  python3 tools/assets/build_enhanced_potted_plants.py --stage textures
  blender --background --disable-autoexec --python tools/assets/build_enhanced_potted_plants.py -- --stage geometry
"""

import argparse
import json
import math
import pathlib
import random
import sys
import zipfile


REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
BUILD_ROOT = pathlib.Path("/var/tmp/hazuki-plants-build")
PACKED_TEX_DIR = BUILD_ROOT / "_packed_native"
OUT_DIR = REPO_ROOT / "public/assets/enhanced-plants"

ZIPS = {
    "house-plants": pathlib.Path("/mnt/data6tb/Downloads/house-plants.zip"),
    "bonsai": pathlib.Path("/mnt/data6tb/Downloads/bonsai.zip"),
    "vietnamese-bonsai": pathlib.Path("/mnt/data6tb/Downloads/vietnamese-bonsai.zip"),
    "japanese-maple": pathlib.Path("/mnt/data6tb/Downloads/japanese-maple-bonsai.zip"),
}

HP_BLEND = BUILD_ROOT / "house-plants/source/Sketchfab_2023_04_19_23_25_22.blend"
BONSAI_FBX = BUILD_ROOT / "bonsai/source/Bonsai.fbx"
BONSAI_TEX = BUILD_ROOT / "bonsai/textures"
VIET_FBX = BUILD_ROOT / "vietnamese-bonsai/source/bonsai trees.fbx"
MAPLE_BLEND = BUILD_ROOT / "japanese-maple/source/JapaneseMapleBonsai.blend"


def ensure_archives_extracted():
    for folder_name, zip_path in ZIPS.items():
        dest = BUILD_ROOT / folder_name
        if dest.is_dir() and any(dest.iterdir()):
            continue
        dest.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zip_path) as zf:
            zf.extractall(dest)
        for inner in dest.glob("source/*.zip"):
            with zipfile.ZipFile(inner) as izf:
                izf.extractall(dest / "source")


def stage_extract_packed_images():
    """Extract packed native images directly from .blend / .fbx files via Blender (--disable-autoexec)."""
    import bpy

    ensure_archives_extracted()
    PACKED_TEX_DIR.mkdir(parents=True, exist_ok=True)

    def save_img(img, out_name):
        out_path = PACKED_TEX_DIR / out_name
        img.filepath_raw = str(out_path)
        img.file_format = "PNG"
        img.save()
        print(f"Extracted packed image -> {out_path.name} ({img.size[0]}x{img.size[1]})")

    # 1. house-plants .blend packed images
    bpy.ops.wm.open_mainfile(filepath=str(HP_BLEND))
    hp_wanted = {
        "AloeVera_A_basecolor.TGA": "hp_aloe_base.png",
        "Cactus_A_basecolor.TGA": "hp_cactus_base.png",
        "Foliage_Kitchen_A_basecolor.tga": "hp_kitchen_rgb.png",
        "Foliage_Kitchen_A_Alpha.tga": "hp_kitchen_alpha.png",
        "gt2032-TexturesCom_SoilMud0091_1_seamless_S.png": "hp_soil.png",
        "Money_Bonsai_A_basecolor.TGA": "hp_money_base.png",
        "Orchid_A_basecolor.TGA": "hp_orchid_base.png",
        "Pot_Plant_A_basecolor.tga": "hp_pot_terracotta.png",
        "Zink_A_basecolor.tga": "hp_zink.png",
    }
    for bname, out_name in hp_wanted.items():
        if bname in bpy.data.images:
            save_img(bpy.data.images[bname], out_name)

    # 2. vietnamese-bonsai .fbx packed images
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.fbx_import(filepath=str(VIET_FBX))
    if "pot.png" in bpy.data.images:
        save_img(bpy.data.images["pot.png"], "vb_pot.png")
    if "trees.png" in bpy.data.images:
        save_img(bpy.data.images["trees.png"], "vb_trees.png")

    # 3. japanese-maple .blend packed image
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.open_mainfile(filepath=str(MAPLE_BLEND))
    if "PlantTexture_002.png" in bpy.data.images:
        save_img(bpy.data.images["PlantTexture_002.png"], "jm_maple.png")


def dilate_alpha_rgb(im, iterations=6, clear_outside_rgb=(0, 0, 0)):
    """Bleed opaque leaf RGB into a narrow mip rim and zero outer transparent pixels for compact WebP."""
    from PIL import Image, ImageFilter

    rgba = im.convert("RGBA")
    r, g, b, orig_a = rgba.split()
    cur_rgb = Image.merge("RGB", (r, g, b))
    cur_mask = orig_a.point(lambda a: 255 if a >= 56 else 0)
    for _ in range(iterations):
        blurred_rgb = cur_rgb.filter(ImageFilter.BoxBlur(2))
        expanded_mask = cur_mask.filter(ImageFilter.MaxFilter(5))
        cur_rgb = Image.composite(cur_rgb, blurred_rgb, cur_mask)
        cur_mask = expanded_mask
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


def multiply_ao(rgb_im, ao_path, strength=0.45):
    from PIL import Image

    rgb = rgb_im.convert("RGB")
    if not ao_path or not pathlib.Path(ao_path).is_file():
        return rgb
    ao = Image.open(ao_path).convert("L").resize(rgb.size, Image.Resampling.LANCZOS)
    r, g, b = rgb.split()
    rp, gp, bp = r.load(), g.load(), b.load()
    ap = ao.load()
    w, h = rgb.size
    for y in range(h):
        for x in range(w):
            fac = (1.0 - strength) + strength * (ap[x, y] / 255.0)
            rp[x, y] = max(0, min(255, int(round(rp[x, y] * fac))))
            gp[x, y] = max(0, min(255, int(round(gp[x, y] * fac))))
            bp[x, y] = max(0, min(255, int(round(bp[x, y] * fac))))
    return Image.merge("RGB", (r, g, b))


def grade_rgb(im, r_gain=1.0, g_gain=1.0, b_gain=1.0, gamma=1.0):
    from PIL import Image

    rgb = im.convert("RGB")
    r, g, b = rgb.split()

    def lut(gain):
        return [
            max(0, min(255, int(round(((i / 255.0) ** gamma) * gain * 255.0))))
            for i in range(256)
        ]

    return Image.merge("RGB", (r.point(lut(r_gain)), g.point(lut(g_gain)), b.point(lut(b_gain))))


def make_ceramic_glaze_tile(top_rgb, mid_rgb, bot_rgb, rim_rgb, size=256, seed=1):
    """Synthesize a realistic Japanese kiln-glazed ceramic bonsai pot texture."""
    from PIL import Image

    rng = random.Random(seed)
    im = Image.new("RGB", (size, size))
    px = im.load()
    for y in range(size):
        # Note: y=0 is top of image (uv_y=1 near pot lip), y=size-1 is bottom (uv_y=0 near foot)
        t = y / max(1, size - 1)
        if t < 0.10:
            # Subtle kiln-pulled lighter/toasted lip glaze at rim
            u = t / 0.10
            br = rim_rgb[0] * (1.0 - u) + top_rgb[0] * u
            bg = rim_rgb[1] * (1.0 - u) + top_rgb[1] * u
            bb = rim_rgb[2] * (1.0 - u) + top_rgb[2] * u
        elif t < 0.62:
            u = (t - 0.10) / 0.52
            br = top_rgb[0] * (1.0 - u) + mid_rgb[0] * u
            bg = top_rgb[1] * (1.0 - u) + mid_rgb[1] * u
            bb = top_rgb[2] * (1.0 - u) + mid_rgb[2] * u
        else:
            u = (t - 0.62) / 0.38
            br = mid_rgb[0] * (1.0 - u) + bot_rgb[0] * u
            bg = mid_rgb[1] * (1.0 - u) + bot_rgb[1] * u
            bb = mid_rgb[2] * (1.0 - u) + bot_rgb[2] * u
        for x in range(size):
            # Subtle organic stoneware speckle + horizontal throwing striation
            wave = math.sin(y * 0.32) * 2.2 + math.sin(x * 0.18 + y * 0.09) * 1.8
            speck = rng.uniform(-3.5, 3.5)
            d = wave + speck
            px[x, y] = (
                max(0, min(255, int(round(br + d)))),
                max(0, min(255, int(round(bg + d)))),
                max(0, min(255, int(round(bb + d)))),
            )
    return im


def place_padded_tile(atlas, tile_im, col, row, cell, pad):
    from PIL import Image

    inner = cell - 2 * pad
    mode = atlas.mode
    resized = tile_im.convert(mode).resize((inner, inner), Image.Resampling.LANCZOS)
    bg = (0, 0, 0, 0) if mode == "RGBA" else (0, 0, 0)
    cell_im = Image.new(mode, (cell, cell), bg)
    cell_im.paste(resized, (pad, pad))
    top_strip = resized.crop((0, 0, inner, 1)).resize((inner, pad), Image.Resampling.NEAREST)
    bot_strip = resized.crop((0, inner - 1, inner, inner)).resize((inner, pad), Image.Resampling.NEAREST)
    cell_im.paste(top_strip, (pad, 0))
    cell_im.paste(bot_strip, (pad, pad + inner))
    left_strip = cell_im.crop((pad, 0, pad + 1, cell)).resize((pad, cell), Image.Resampling.NEAREST)
    right_strip = cell_im.crop((pad + inner - 1, 0, pad + inner, cell)).resize((pad, cell), Image.Resampling.NEAREST)
    cell_im.paste(left_strip, (0, 0))
    cell_im.paste(right_strip, (pad + inner, 0))
    atlas.paste(cell_im, (col * cell, row * cell))


def stage_build_textures():
    from PIL import Image

    ensure_archives_extracted()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    hp_tex_ext = BUILD_ROOT / "house-plants/textures"

    # --- 1. Opaque Atlas: 1024x1024 RGB (4x4 grid of 256x256 tiles, pad=4) ---
    opaque_atlas = Image.new("RGB", (1024, 1024), (38, 34, 30))

    # Row 0
    pot_terra = multiply_ao(
        Image.open(PACKED_TEX_DIR / "hp_pot_terracotta.png"),
        hp_tex_ext / "Pot_Plant_A_AO.tga.png",
        strength=0.35,
    )
    pot_terra = grade_rgb(pot_terra, r_gain=1.06, g_gain=0.98, b_gain=0.92, gamma=0.92)
    place_padded_tile(opaque_atlas, pot_terra, 0, 0, cell=256, pad=4)

    soil_im = grade_rgb(Image.open(PACKED_TEX_DIR / "hp_soil.png"), r_gain=0.72, g_gain=0.66, b_gain=0.58, gamma=1.05)
    place_padded_tile(opaque_atlas, soil_im, 1, 0, cell=256, pad=4)

    aloe_im = multiply_ao(
        Image.open(PACKED_TEX_DIR / "hp_aloe_base.png"),
        hp_tex_ext / "AloeVera_A_AO.tga.png",
        strength=0.38,
    )
    aloe_im = grade_rgb(aloe_im, r_gain=0.88, g_gain=1.02, b_gain=0.82, gamma=0.96)
    place_padded_tile(opaque_atlas, aloe_im, 2, 0, cell=256, pad=4)

    zink_im = grade_rgb(Image.open(PACKED_TEX_DIR / "hp_zink.png"), r_gain=0.66, g_gain=0.68, b_gain=0.72, gamma=1.05)
    place_padded_tile(opaque_atlas, zink_im, 3, 0, cell=256, pad=4)

    # Row 1: Bonsai.fbx + Vietnamese Bonsai opaque parts
    b_pot = grade_rgb(Image.open(BONSAI_TEX / "plant_pot_BaseColor.png"), r_gain=1.08, g_gain=1.06, b_gain=1.04, gamma=0.92)
    place_padded_tile(opaque_atlas, b_pot, 0, 1, cell=256, pad=4)

    b_ground = multiply_ao(
        Image.open(BONSAI_TEX / "plant_ground_Diffuse.png"),
        BONSAI_TEX / "plant_ground_AO.png",
        strength=0.42,
    )
    b_ground = grade_rgb(b_ground, r_gain=1.05, g_gain=1.10, b_gain=0.95, gamma=0.92)
    place_padded_tile(opaque_atlas, b_ground, 1, 1, cell=256, pad=4)

    b_trunk = multiply_ao(
        Image.open(BONSAI_TEX / "plant_trunk_Albedo.png"),
        BONSAI_TEX / "plant_trunk_AO.png",
        strength=0.38,
    )
    b_trunk = grade_rgb(b_trunk, r_gain=1.22, g_gain=1.16, b_gain=1.08, gamma=0.86)
    place_padded_tile(opaque_atlas, b_trunk, 2, 1, cell=256, pad=4)

    vb_pot = grade_rgb(Image.open(PACKED_TEX_DIR / "vb_pot.png"), r_gain=1.02, g_gain=0.98, b_gain=0.94, gamma=0.96)
    place_padded_tile(opaque_atlas, vb_pot, 3, 1, cell=256, pad=4)

    # Row 2: 4 Japanese artisanal glazed ceramic finishes for Vase_A / Vase_B / Vase_C
    celadon = make_ceramic_glaze_tile(
        top_rgb=(144, 174, 156), mid_rgb=(112, 146, 128), bot_rgb=(78, 106, 92), rim_rgb=(176, 194, 178), seed=11
    )
    place_padded_tile(opaque_atlas, celadon, 0, 2, cell=256, pad=4)

    indigo = make_ceramic_glaze_tile(
        top_rgb=(66, 96, 142), mid_rgb=(44, 70, 114), bot_rgb=(28, 46, 80), rim_rgb=(108, 132, 166), seed=22
    )
    place_padded_tile(opaque_atlas, indigo, 1, 2, cell=256, pad=4)

    ivory = make_ceramic_glaze_tile(
        top_rgb=(228, 222, 208), mid_rgb=(208, 200, 184), bot_rgb=(168, 158, 142), rim_rgb=(238, 234, 224), seed=33
    )
    place_padded_tile(opaque_atlas, ivory, 2, 2, cell=256, pad=4)

    charcoal = make_ceramic_glaze_tile(
        top_rgb=(76, 78, 82), mid_rgb=(54, 56, 60), bot_rgb=(36, 38, 42), rim_rgb=(104, 102, 98), seed=44
    )
    place_padded_tile(opaque_atlas, charcoal, 3, 2, cell=256, pad=4)

    # Row 3 col 0: Terracotta dark unglazed stoneware variant (Tokoname brown-red bonsai clay)
    tokoname_clay = make_ceramic_glaze_tile(
        top_rgb=(132, 78, 60), mid_rgb=(108, 60, 46), bot_rgb=(78, 42, 32), rim_rgb=(152, 96, 74), seed=55
    )
    place_padded_tile(opaque_atlas, tokoname_clay, 0, 3, cell=256, pad=4)

    opaque_path = OUT_DIR / "potted_plants_opaque.webp"
    opaque_atlas.save(opaque_path, "WEBP", quality=82, method=6)

    # --- 2. Alpha Atlas: 2048x1024 RGBA (4x2 grid of 512x512 tiles, pad=8) ---
    alpha_atlas = Image.new("RGBA", (2048, 1024), (0, 0, 0, 0))

    def pack_alpha_tile(rgba_im, col, row, r_gain=1.0, g_gain=1.0, b_gain=1.0, gamma=1.0, ao_path=None, ao_str=0.32):
        rgba = rgba_im.convert("RGBA").resize((496, 496), Image.Resampling.LANCZOS)
        r, g, b, a = rgba.split()
        rgb = Image.merge("RGB", (r, g, b))
        if ao_path:
            rgb = multiply_ao(rgb, ao_path, strength=ao_str)
        rgb = grade_rgb(rgb, r_gain=r_gain, g_gain=g_gain, b_gain=b_gain, gamma=gamma)
        gr, gg, gb = rgb.split()
        dilated = dilate_alpha_rgb(Image.merge("RGBA", (gr, gg, gb, a)), iterations=6)
        place_padded_tile(alpha_atlas, dilated, col, row, cell=512, pad=8)

    # (0, 0): Money_Bonsai_A (lift dark UE4 linear basecolor into natural sunlit pachira green + warm bark)
    pack_alpha_tile(
        Image.open(PACKED_TEX_DIR / "hp_money_base.png"),
        0, 0,
        r_gain=1.34, g_gain=1.42, b_gain=1.18, gamma=0.78,
        ao_path=hp_tex_ext / "Money_Bonsai_A_AO.tga.png", ao_str=0.28,
    )

    # (1, 0): Orchid_A (crisp white petals + deep green leaves)
    pack_alpha_tile(
        Image.open(PACKED_TEX_DIR / "hp_orchid_base.png"),
        1, 0,
        r_gain=1.04, g_gain=1.05, b_gain=1.02, gamma=0.94,
        ao_path=hp_tex_ext / "Orchid_A_AO.tga.png", ao_str=0.26,
    )

    # (2, 0): Cactus_A (ribbed green stems + fine spines)
    pack_alpha_tile(
        Image.open(PACKED_TEX_DIR / "hp_cactus_base.png"),
        2, 0,
        r_gain=0.98, g_gain=1.06, b_gain=0.92, gamma=0.94,
        ao_path=hp_tex_ext / "Cactus_A_AO.tga.png", ao_str=0.34,
    )

    # (3, 0): Foliage_Kitchen_A (combine RGB + Alpha .tga!)
    kit_rgb = Image.open(PACKED_TEX_DIR / "hp_kitchen_rgb.png").convert("RGB")
    kit_a = Image.open(PACKED_TEX_DIR / "hp_kitchen_alpha.png").convert("L")
    kr, kg, kb = kit_rgb.split()
    pack_alpha_tile(
        Image.merge("RGBA", (kr, kg, kb, kit_a)),
        3, 0,
        r_gain=0.96, g_gain=1.06, b_gain=0.88, gamma=0.92,
        ao_path=hp_tex_ext / "Foliage_Kitchen_A_AO.tga.png", ao_str=0.30,
    )

    # (0, 1): Bonsai.fbx Leaf_0
    b_l0_rgb = Image.open(BONSAI_TEX / "Leaf_0_1K_Albedo.png").convert("RGB")
    b_l0_a = Image.open(BONSAI_TEX / "Leaf_0_1K_Opacity.png").convert("L")
    r0, g0, b0 = b_l0_rgb.split()
    pack_alpha_tile(
        Image.merge("RGBA", (r0, g0, b0, b_l0_a)),
        0, 1,
        r_gain=1.06, g_gain=1.14, b_gain=0.94, gamma=0.90,
        ao_path=BONSAI_TEX / "Leaf_0_1K_AO.png", ao_str=0.25,
    )

    # (1, 1): Bonsai.fbx leaf_1
    b_l1_rgb = Image.open(BONSAI_TEX / "leaf_1_1K_Albedo.png").convert("RGB")
    b_l1_a = Image.open(BONSAI_TEX / "leaf_1_1K_Opacity.png").convert("L")
    r1, g1, b1 = b_l1_rgb.split()
    pack_alpha_tile(
        Image.merge("RGBA", (r1, g1, b1, b_l1_a)),
        1, 1,
        r_gain=1.04, g_gain=1.12, b_gain=0.92, gamma=0.90,
        ao_path=BONSAI_TEX / "leaf_1_1K_AO.png", ao_str=0.25,
    )

    # (2, 1): Vietnamese Bonsai juniper needles (use external RGBA trees.png which carries the true alpha cutout mask!)
    pack_alpha_tile(
        Image.open(BUILD_ROOT / "vietnamese-bonsai/textures/trees.png"),
        2, 1,
        r_gain=1.02, g_gain=1.16, b_gain=0.94, gamma=0.88,
    )

    # (3, 1): Japanese Maple Bonsai (rich crimson-scarlet momiji foliage + dark woody trunk)
    pack_alpha_tile(
        Image.open(PACKED_TEX_DIR / "jm_maple.png"),
        3, 1,
        r_gain=1.08, g_gain=0.96, b_gain=0.92, gamma=0.95,
    )

    alpha_path = OUT_DIR / "potted_plants_alpha.webp"
    alpha_atlas.save(alpha_path, "WEBP", quality=82, alpha_quality=85, method=6)

    for p in (opaque_path, alpha_path):
        print(f"Wrote {p.name}: {p.stat().st_size / 1024:.1f} KB")


def stage_build_geometry():
    import bpy
    import bmesh
    from mathutils import Matrix, Vector
    from tools.assets.build_hazuki_foliage_pack import quantize_glb_in_place

    ensure_archives_extracted()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # Load all source meshes into a single clean Blender session by appending/importing
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Append objects from house-plants .blend
    with bpy.data.libraries.load(str(HP_BLEND), link=False) as (data_from, data_to):
        data_to.objects = list(data_from.objects)
    hp_objs = {o.name: o for o in data_to.objects if o and o.type == "MESH"}
    for o in hp_objs.values():
        bpy.context.scene.collection.objects.link(o)

    # Append Plant.A.006 from japanese-maple .blend
    with bpy.data.libraries.load(str(MAPLE_BLEND), link=False) as (data_from, data_to):
        data_to.objects = [n for n in data_from.objects if "Plant" in n]
    jm_objs = {o.name: o for o in data_to.objects if o and o.type == "MESH"}
    for o in jm_objs.values():
        bpy.context.scene.collection.objects.link(o)

    # Import Bonsai.fbx
    before = set(bpy.data.objects)
    bpy.ops.wm.fbx_import(filepath=str(BONSAI_FBX))
    bonsai_fbx_obj = [o for o in (set(bpy.data.objects) - before) if o.type == "MESH"][0]

    # Import Vietnamese Bonsai .fbx
    before = set(bpy.data.objects)
    bpy.ops.wm.fbx_import(filepath=str(VIET_FBX))
    vb_objs = {o.name: o for o in (set(bpy.data.objects) - before) if o.type == "MESH"}

    export_col = bpy.data.collections.new("PottedPlantsExport")
    bpy.context.scene.collection.children.link(export_col)

    def make_mat(name, alpha_clip=False):
        m = bpy.data.materials.new(name=name)
        m.use_nodes = True
        m.use_backface_culling = not alpha_clip
        if alpha_clip and hasattr(m, "blend_method"):
            m.blend_method = "CLIP"
        return m

    mat_opaque = make_mat("potted_opaque", alpha_clip=False)
    mat_alpha = make_mat("potted_alpha", alpha_clip=True)

    OPQ_PAD = 4.0 / 256.0
    OPQ_SPAN = 1.0 - 2.0 * OPQ_PAD
    ALP_PAD = 8.0 / 512.0
    ALP_SPAN = 1.0 - 2.0 * ALP_PAD

    def wrap01(v):
        if -0.002 <= v <= 1.002:
            return max(0.0, min(1.0, v))
        frac = v - math.floor(v)
        if frac < 1e-4 and v > 0.5:
            return 1.0
        return max(0.0, min(1.0, frac))

    def map_opaque_uv(ux, uy, col, row):
        u = OPQ_PAD + wrap01(ux) * OPQ_SPAN
        v = OPQ_PAD + wrap01(uy) * OPQ_SPAN
        return (col * 0.25 + u * 0.25, (3 - row) * 0.25 + v * 0.25)

    def map_alpha_uv(ux, uy, col, row):
        u = ALP_PAD + wrap01(ux) * ALP_SPAN
        v = ALP_PAD + wrap01(uy) * ALP_SPAN
        return (col * 0.25 + u * 0.25, (1 - row) * 0.50 + v * 0.50)

    def clone_centered(src_obj, name, rot_z=0.0, scale_xyz=(1.0, 1.0, 1.0), offset_xyz=(0.0, 0.0, 0.0)):
        me = src_obj.data.copy()
        me.name = name
        # Keep only the primary texture UV layer (discarding UE4 LightMapUV / .001 secondary layers)
        # and normalize its name to "UVMap" so bmesh joins never split UVs across mismatched layer names.
        if len(me.uv_layers) > 1:
            preferred = [
                u for u in me.uv_layers
                if "lightmap" not in u.name.lower() and not u.name.endswith(".001")
            ]
            keep_uv = preferred[0] if preferred else me.uv_layers.active
            for u in list(me.uv_layers):
                if u != keep_uv:
                    me.uv_layers.remove(u)
        if me.uv_layers:
            me.uv_layers[0].name = "UVMap"
            me.uv_layers.active_index = 0
        me.transform(src_obj.matrix_world)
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
        obj = bpy.data.objects.new(name, me)
        export_col.objects.link(obj)
        return obj

    def decimate_obj(obj, ratio, only_mat_substrings=None, exclude_mat_substrings=None):
        if ratio >= 0.999:
            return
        me = obj.data
        vg_name = None
        effective_ratio = ratio
        if only_mat_substrings or exclude_mat_substrings:
            orig_mats = [m.name if m else "" for m in me.materials]
            keep_vis = set()
            skip_vis = set()
            group_polys = 0
            total_polys = max(1, len(me.polygons))
            for p in me.polygons:
                mn = orig_mats[p.material_index] if p.material_index < len(orig_mats) else ""
                match_only = True if not only_mat_substrings else any(s in mn for s in only_mat_substrings)
                match_excl = False if not exclude_mat_substrings else any(s in mn for s in exclude_mat_substrings)
                if match_only and not match_excl:
                    keep_vis.update(p.vertices)
                    group_polys += 1
                else:
                    skip_vis.update(p.vertices)
            target_vis = sorted(keep_vis - skip_vis)
            if not target_vis or group_polys == 0:
                return
            # Blender's DECIMATE ratio is relative to the entire mesh's face count, not just the vertex group
            effective_ratio = ((total_polys - group_polys) + ratio * group_polys) / total_polys
            vg = obj.vertex_groups.new(name="_dec_vg")
            vg.add(target_vis, 1.0, "REPLACE")
            vg_name = vg.name
        dec = obj.modifiers.new(name="Dec", type="DECIMATE")
        dec.ratio = max(0.02, min(0.999, effective_ratio))
        if vg_name:
            dec.vertex_group = vg_name
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=dec.name)
        if vg_name and vg_name in obj.vertex_groups:
            obj.vertex_groups.remove(obj.vertex_groups[vg_name])

    def remap_single_part(obj, is_alpha, col, row):
        me = obj.data
        uv = me.uv_layers.active.data
        for poly in me.polygons:
            for li in poly.loop_indices:
                ux, uy = uv[li].uv
                uv[li].uv = map_alpha_uv(ux, uy, col, row) if is_alpha else map_opaque_uv(ux, uy, col, row)
        me.materials.clear()
        me.materials.append(mat_alpha if is_alpha else mat_opaque)
        for poly in me.polygons:
            poly.material_index = 0

    def join_parts(parts, out_name):
        bm = bmesh.new()
        for part in parts:
            me = part.data
            has_opq = any(m and m.name == "potted_opaque" for m in me.materials)
            has_alp = any(m and m.name == "potted_alpha" for m in me.materials)
            part_remap = {}
            for idx, m in enumerate(me.materials):
                part_remap[idx] = 1 if (m and m.name == "potted_alpha") else 0
            tbm = bmesh.new()
            tbm.from_mesh(me)
            for f in tbm.faces:
                f.material_index = part_remap.get(f.material_index, 0)
            tme = bpy.data.meshes.new("_tmp_p")
            tbm.to_mesh(tme)
            tbm.free()
            bm.from_mesh(tme)
            bpy.data.meshes.remove(tme)
            bpy.data.objects.remove(part, do_unlink=True)
            bpy.data.meshes.remove(me)
        out_me = bpy.data.meshes.new(out_name)
        bm.to_mesh(out_me)
        bm.free()
        # Only attach materials actually referenced so single-material meshes stay 1 primitive
        used_indices = {p.material_index for p in out_me.polygons}
        if used_indices == {0}:
            out_me.materials.append(mat_opaque)
        elif used_indices == {1}:
            out_me.materials.append(mat_alpha)
            for p in out_me.polygons:
                p.material_index = 0
        else:
            out_me.materials.append(mat_opaque)
            out_me.materials.append(mat_alpha)
        out_obj = bpy.data.objects.new(out_name, out_me)
        export_col.objects.link(out_obj)
        return out_obj

    template_meta = {}

    def finalize_plant_template(obj, ao_floor=0.74):
        me = obj.data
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

        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))

        # Subtle vertical + radial vertex AO on POINT domain (compact 4-byte COLOR_0!)
        while me.color_attributes:
            me.color_attributes.remove(me.color_attributes[0])
        col_attr = me.color_attributes.new(name="COLOR_0", type="BYTE_COLOR", domain="POINT")
        for vi, v in enumerate(me.vertices):
            h_fac = max(0.0, min(1.0, v.co.z))
            r_fac = min(1.0, math.hypot(v.co.x, v.co.y) / 0.45)
            exp = 0.60 * h_fac + 0.40 * r_fac
            sh = ao_floor + (1.0 - ao_floor) * (exp ** 0.85)
            col_attr.data[vi].color = (sh, sh, sh, 1.0)

        tris = sum(len(p.vertices) - 2 for p in me.polygons)
        # Report natural Babylon [width_X, height_Y, depth_Z] proportions
        template_meta[obj.name] = {
            "tris": tris,
            "naturalSize": [round(sx, 3), round(sz, 3), round(sy, 3)],
        }

    def make_soil_disc(name, radius_x, radius_y, z_height):
        bpy.ops.mesh.primitive_circle_add(vertices=14, radius=1.0, fill_type="TRIFAN", location=(0, 0, 0))
        disc = bpy.context.active_object
        for c in list(disc.users_collection):
            c.objects.unlink(disc)
        export_col.objects.link(disc)
        disc.name = name
        disc.data.name = name
        sm = Matrix.Identity(4)
        sm[0][0], sm[1][1], sm[2][2] = (radius_x, radius_y, 1.0)
        disc.data.transform(sm)
        disc.data.transform(Matrix.Translation(Vector((0.0, 0.0, z_height))))
        for p in disc.data.polygons:
            if p.normal.z < 0.0:
                p.flip()
        if not disc.data.uv_layers:
            disc.data.uv_layers.new(name="UVMap")
        else:
            disc.data.uv_layers[0].name = "UVMap"
        uv = disc.data.uv_layers.active.data
        for poly in disc.data.polygons:
            for li in poly.loop_indices:
                vi = disc.data.loops[li].vertex_index
                vx = disc.data.vertices[vi].co.x / max(1e-4, radius_x)
                vy = disc.data.vertices[vi].co.y / max(1e-4, radius_y)
                uv[li].uv = map_opaque_uv(0.5 + 0.45 * vx, 0.5 + 0.45 * vy, 1, 0)
        disc.data.materials.clear()
        disc.data.materials.append(mat_opaque)
        return disc

    # --- 1. bonsai_pine_stoneware (Bonsai.fbx: keep 358-tri stoneware pot intact; decimate dense trunk & moss mound) ---
    b1 = clone_centered(bonsai_fbx_obj, "bonsai_pine_stoneware")
    decimate_obj(b1, ratio=0.18, only_mat_substrings=("bonsai_trunk",))
    decimate_obj(b1, ratio=0.26, only_mat_substrings=("plant_ground",))
    decimate_obj(b1, ratio=0.50, only_mat_substrings=("Leaf_0", "Leaf_1"))
    b1_orig = [m.name if m else "" for m in b1.data.materials]
    b1_pmats = [b1_orig[p.material_index] for p in b1.data.polygons]
    b1_uv = b1.data.uv_layers.active.data
    b1.data.materials.clear()
    b1.data.materials.append(mat_opaque)
    b1.data.materials.append(mat_alpha)
    for poly, mn in zip(b1.data.polygons, b1_pmats):
        if "plant_pot" in mn:
            for li in poly.loop_indices:
                ux, uy = b1_uv[li].uv
                b1_uv[li].uv = map_opaque_uv(ux, uy, 0, 1)
            poly.material_index = 0
        elif "plant_ground" in mn:
            for li in poly.loop_indices:
                ux, uy = b1_uv[li].uv
                b1_uv[li].uv = map_opaque_uv(ux - 1.0, uy, 1, 1)
            poly.material_index = 0
        elif "bonsai_trunk" in mn:
            for li in poly.loop_indices:
                ux, uy = b1_uv[li].uv
                b1_uv[li].uv = map_opaque_uv(ux - 2.0, uy, 2, 1)
            poly.material_index = 0
        elif "Leaf_0" in mn:
            for li in poly.loop_indices:
                ux, uy = b1_uv[li].uv
                b1_uv[li].uv = map_alpha_uv(ux - 3.0, uy, 0, 1)
            poly.material_index = 1
        else:
            for li in poly.loop_indices:
                ux, uy = b1_uv[li].uv
                b1_uv[li].uv = map_alpha_uv(ux, uy, 1, 1)
            poly.material_index = 1
    finalize_plant_template(b1, ao_floor=0.76)

    # --- 2 & 3. Vietnamese Bonsai (bonsai_juniper_rect & bonsai_juniper_round) ---
    vb_rect_key = "Cube.001" if "Cube.001" in vb_objs else "Cube"
    for out_name, src_key in (("bonsai_juniper_rect", vb_rect_key), ("bonsai_juniper_round", "Cylinder")):
        vb = clone_centered(vb_objs[src_key], out_name, scale_xyz=(0.11, 0.11, 0.11))
        decimate_obj(vb, ratio=0.55)
        vb_orig = [m.name if m else "" for m in vb.data.materials]
        vb_pmats = [vb_orig[p.material_index] for p in vb.data.polygons]
        vb_uv = vb.data.uv_layers.active.data
        vb.data.materials.clear()
        vb.data.materials.append(mat_opaque)
        vb.data.materials.append(mat_alpha)
        for poly, mn in zip(vb.data.polygons, vb_pmats):
            if "trees" in mn:
                for li in poly.loop_indices:
                    ux, uy = vb_uv[li].uv
                    vb_uv[li].uv = map_alpha_uv(ux, uy, 2, 1)
                poly.material_index = 1
            else:
                for li in poly.loop_indices:
                    ux, uy = vb_uv[li].uv
                    vb_uv[li].uv = map_opaque_uv(ux, uy, 3, 1)
                poly.material_index = 0
        finalize_plant_template(vb, ao_floor=0.74)

    # --- 4. bonsai_maple_celadon (Crimson Japanese Maple in Celadon Oval Bonsai Bowl Vase_A) ---
    jm_src = list(jm_objs.values())[0]
    va1 = clone_centered(hp_objs["Vase_A"], "_va1", scale_xyz=(0.82, 0.85, 0.72))
    decimate_obj(va1, 0.45)
    remap_single_part(va1, False, 0, 2)  # Celadon Jade
    vad1 = clone_centered(hp_objs["Vase_A_Dirt"], "_vad1", scale_xyz=(0.81, 0.84, 1.0), offset_xyz=(0, 0, 0.112))
    remap_single_part(vad1, False, 1, 0)  # Soil
    maple1 = clone_centered(jm_src, "_mp1", scale_xyz=(0.32, 0.30, 0.46), offset_xyz=(0.01, 0.0, 0.105))
    decimate_obj(maple1, 0.72)
    remap_single_part(maple1, True, 3, 1)
    bonsai_maple_celadon = join_parts([va1, vad1, maple1], "bonsai_maple_celadon")
    finalize_plant_template(bonsai_maple_celadon, ao_floor=0.78)

    # --- 5. bonsai_maple_indigo (Compact Japanese Maple in Tokoname Indigo Round Bowl Vase_C) ---
    vc1 = clone_centered(hp_objs["Vase_C"], "_vc1", scale_xyz=(1.08, 1.08, 0.85))
    decimate_obj(vc1, 0.45)
    remap_single_part(vc1, False, 1, 2)  # Tokoname Indigo Blue
    vcd1 = clone_centered(hp_objs["Vase_C_Dirt"], "_vcd1", scale_xyz=(1.06, 1.06, 1.0), offset_xyz=(0, 0, 0.118))
    remap_single_part(vcd1, False, 1, 0)
    maple2 = clone_centered(jm_src, "_mp2", rot_z=2.35, scale_xyz=(0.27, 0.27, 0.42), offset_xyz=(-0.01, 0.01, 0.110))
    decimate_obj(maple2, 0.68)
    remap_single_part(maple2, True, 3, 1)
    bonsai_maple_indigo = join_parts([vc1, vcd1, maple2], "bonsai_maple_indigo")
    finalize_plant_template(bonsai_maple_indigo, ao_floor=0.78)

    # --- 6. bonsai_money_indigo (Braided Pachira Bonsai in Tokoname Indigo Oval Bowl Vase_A) ---
    va2 = clone_centered(hp_objs["Vase_A"], "_va2", scale_xyz=(0.76, 0.82, 0.78))
    decimate_obj(va2, 0.45)
    remap_single_part(va2, False, 1, 2)  # Tokoname Indigo Blue
    vad2 = clone_centered(hp_objs["Vase_A_Dirt"], "_vad2", scale_xyz=(0.75, 0.81, 1.0), offset_xyz=(0, 0, 0.122))
    remap_single_part(vad2, False, 1, 0)
    mt_b = clone_centered(hp_objs["Money_Tree"], "_mtb", rot_z=0.6, scale_xyz=(0.66, 0.66, 0.46), offset_xyz=(0, 0, 0.112))
    decimate_obj(mt_b, 0.48)
    remap_single_part(mt_b, True, 0, 0)
    bonsai_money_indigo = join_parts([va2, vad2, mt_b], "bonsai_money_indigo")
    finalize_plant_template(bonsai_money_indigo, ao_floor=0.76)

    # --- 7. potted_orchid_ivory (White Phalaenopsis Orchid in Warm Ivory Porcelain Bowl Vase_C) ---
    vc2 = clone_centered(hp_objs["Vase_C"], "_vc2", scale_xyz=(0.95, 0.95, 0.95))
    decimate_obj(vc2, 0.45)
    remap_single_part(vc2, False, 2, 2)  # Warm Ivory Porcelain
    vcd2 = clone_centered(hp_objs["Vase_C_Dirt"], "_vcd2", scale_xyz=(0.93, 0.93, 1.0), offset_xyz=(0, 0, 0.132))
    remap_single_part(vcd2, False, 1, 0)
    orch = clone_centered(hp_objs["Orchid_A"], "_orch", scale_xyz=(0.72, 0.78, 0.74), offset_xyz=(0, 0, 0.118))
    decimate_obj(orch, 0.30)
    remap_single_part(orch, True, 1, 0)
    potted_orchid_ivory = join_parts([vc2, vcd2, orch], "potted_orchid_ivory")
    finalize_plant_template(potted_orchid_ivory, ao_floor=0.80)

    # --- 8. potted_aloe_terracotta (Aloe Vera Rosette in Terracotta Pot_Plant_A) ---
    pt1 = clone_centered(hp_objs["Pot_Plant_A"], "_pt1", scale_xyz=(1.12, 1.12, 0.95))
    decimate_obj(pt1, 0.55)
    remap_single_part(pt1, False, 0, 0)
    sd1 = make_soil_disc("_sd1", 0.098, 0.098, 0.158)
    aloe = clone_centered(hp_objs["Aloe_Vera_A"], "_aloe", scale_xyz=(0.78, 0.78, 0.92), offset_xyz=(0, 0, 0.145))
    decimate_obj(aloe, 0.22)
    remap_single_part(aloe, False, 2, 0)
    potted_aloe_terracotta = join_parts([pt1, sd1, aloe], "potted_aloe_terracotta")
    finalize_plant_template(potted_aloe_terracotta, ao_floor=0.76)

    # --- 9. potted_cactus_slate (3-Stem Ribbed Cactus in Sumi Charcoal Stoneware Bowl Vase_C) ---
    vc3 = clone_centered(hp_objs["Vase_C"], "_vc3", scale_xyz=(0.96, 0.96, 0.92))
    decimate_obj(vc3, 0.45)
    remap_single_part(vc3, False, 3, 2)  # Sumi Charcoal
    vcd3 = clone_centered(hp_objs["Vase_C_Dirt"], "_vcd3", scale_xyz=(0.94, 0.94, 1.0), offset_xyz=(0, 0, 0.128))
    remap_single_part(vcd3, False, 1, 0)
    cac = clone_centered(hp_objs["Cactus_A"], "_cac", scale_xyz=(0.95, 0.95, 0.95), offset_xyz=(0, 0, 0.120))
    decimate_obj(cac, 0.14)
    remap_single_part(cac, True, 2, 0)
    potted_cactus_slate = join_parts([vc3, vcd3, cac], "potted_cactus_slate")
    finalize_plant_template(potted_cactus_slate, ao_floor=0.76)

    # --- 10. potted_herbs_terracotta (Lush Basil + Rosemary + Mint in Terracotta Pot_Plant_A) ---
    pt2 = clone_centered(hp_objs["Pot_Plant_A"], "_pt2", scale_xyz=(1.15, 1.15, 1.0))
    decimate_obj(pt2, 0.55)
    remap_single_part(pt2, False, 0, 0)
    sd2 = make_soil_disc("_sd2", 0.102, 0.102, 0.168)
    hb1 = clone_centered(hp_objs["Basil"], "_hb1", scale_xyz=(1.05, 1.05, 1.05), offset_xyz=(-0.02, 0.01, 0.158))
    decimate_obj(hb1, 0.45)
    remap_single_part(hb1, True, 3, 0)
    hb2 = clone_centered(hp_objs["Rosemary"], "_hb2", rot_z=1.7, scale_xyz=(0.75, 0.75, 0.90), offset_xyz=(0.02, -0.02, 0.155))
    remap_single_part(hb2, True, 3, 0)
    hb3 = clone_centered(hp_objs["Mint"], "_hb3", rot_z=3.4, scale_xyz=(0.78, 0.78, 0.85), offset_xyz=(0.01, 0.02, 0.155))
    decimate_obj(hb3, 0.30)
    remap_single_part(hb3, True, 3, 0)
    potted_herbs_terracotta = join_parts([pt2, sd2, hb1, hb2, hb3], "potted_herbs_terracotta")
    finalize_plant_template(potted_herbs_terracotta, ao_floor=0.74)

    # --- 11. floor_money_terracotta (Tall Lush Braided Pachira Floor Plant in Terracotta Pot) ---
    pt3 = clone_centered(hp_objs["Pot_Plant_A"], "_pt3", scale_xyz=(1.85, 1.85, 1.80))
    decimate_obj(pt3, 0.55)
    remap_single_part(pt3, False, 0, 0)
    sd3 = make_soil_disc("_sd3", 0.165, 0.165, 0.305)
    mt1 = clone_centered(hp_objs["Money_Tree"], "_mt1", scale_xyz=(1.25, 1.25, 1.18), offset_xyz=(0.0, 0.0, 0.285))
    decimate_obj(mt1, 0.45)
    remap_single_part(mt1, True, 0, 0)
    mt2 = clone_centered(hp_objs["Money_Tree"], "_mt2", rot_z=2.25, scale_xyz=(0.98, 0.98, 0.88), offset_xyz=(0.02, -0.01, 0.285))
    decimate_obj(mt2, 0.38)
    remap_single_part(mt2, True, 0, 0)
    floor_money_terracotta = join_parts([pt3, sd3, mt1, mt2], "floor_money_terracotta")
    finalize_plant_template(floor_money_terracotta, ao_floor=0.74)

    # --- 12. floor_money_ceramic (Tall Braided Pachira Floor Plant in Sleek Ivory Ceramic Vase_B) ---
    vb1 = clone_centered(hp_objs["Vase_B"], "_vb1", scale_xyz=(1.42, 1.42, 1.28))
    decimate_obj(vb1, 0.50)
    remap_single_part(vb1, False, 2, 2)  # Warm Ivory Porcelain
    vbd1 = clone_centered(hp_objs["Vase_B_Dirt"], "_vbd1", scale_xyz=(1.40, 1.40, 1.0), offset_xyz=(0, 0, 0.335))
    remap_single_part(vbd1, False, 1, 0)
    mt3 = clone_centered(hp_objs["Money_Tree"], "_mt3", rot_z=0.8, scale_xyz=(1.28, 1.28, 1.18), offset_xyz=(0, 0, 0.315))
    decimate_obj(mt3, 0.45)
    remap_single_part(mt3, True, 0, 0)
    mt4 = clone_centered(hp_objs["Money_Tree"], "_mt4", rot_z=3.6, scale_xyz=(1.02, 1.02, 0.86), offset_xyz=(-0.02, 0.02, 0.315))
    decimate_obj(mt4, 0.38)
    remap_single_part(mt4, True, 0, 0)
    floor_money_ceramic = join_parts([vb1, vbd1, mt3, mt4], "floor_money_ceramic")
    finalize_plant_template(floor_money_ceramic, ao_floor=0.75)

    # --- 13. floor_shrub_slate (Lush Multi-Stem Leafy Indoor Shrub in Sumi Charcoal Ceramic Vase_B) ---
    vb2 = clone_centered(hp_objs["Vase_B"], "_vb2", scale_xyz=(1.38, 1.38, 1.24))
    decimate_obj(vb2, 0.50)
    remap_single_part(vb2, False, 3, 2)  # Sumi Charcoal
    vbd2 = clone_centered(hp_objs["Vase_B_Dirt"], "_vbd2", scale_xyz=(1.36, 1.36, 1.0), offset_xyz=(0, 0, 0.325))
    remap_single_part(vbd2, False, 1, 0)
    sh1 = clone_centered(hp_objs["Basil"], "_sh1", scale_xyz=(2.4, 2.4, 3.6), offset_xyz=(0.0, 0.0, 0.305))
    decimate_obj(sh1, 0.45)
    remap_single_part(sh1, True, 3, 0)
    sh2 = clone_centered(hp_objs["Basil"], "_sh2", rot_z=1.95, scale_xyz=(2.2, 2.2, 2.9), offset_xyz=(0.02, -0.02, 0.305))
    decimate_obj(sh2, 0.42)
    remap_single_part(sh2, True, 3, 0)
    sh3 = clone_centered(hp_objs["Rosemary"], "_sh3", rot_z=0.9, scale_xyz=(1.7, 1.7, 2.7), offset_xyz=(-0.02, 0.02, 0.305))
    remap_single_part(sh3, True, 3, 0)
    floor_shrub_slate = join_parts([vb2, vbd2, sh1, sh2, sh3], "floor_shrub_slate")
    finalize_plant_template(floor_shrub_slate, ao_floor=0.74)

    # --- 14. planter_flowerbox_zinc (Rectangular Balcony/Window Flowerbox) ---
    fb_box = clone_centered(hp_objs["FlowerBox_A"], "_fb_box")
    remap_single_part(fb_box, False, 3, 0)
    fb_dirt = clone_centered(hp_objs["Flowerbox_A_Dirt"], "_fb_dirt", offset_xyz=(0, 0, 0.135))
    remap_single_part(fb_dirt, False, 1, 0)
    fb_pl = clone_centered(hp_objs["Flowerbox_A_Plants"], "_fb_pl", offset_xyz=(0, 0, 0.125))
    decimate_obj(fb_pl, 0.75)
    remap_single_part(fb_pl, True, 3, 0)
    planter_flowerbox_zinc = join_parts([fb_box, fb_dirt, fb_pl], "planter_flowerbox_zinc")
    finalize_plant_template(planter_flowerbox_zinc, ao_floor=0.76)

    # Clean up all non-export objects
    keep_objs = set(export_col.objects)
    for obj in list(bpy.data.objects):
        if obj not in keep_objs:
            bpy.data.objects.remove(obj, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in keep_objs:
        obj.select_set(True)

    glb_path = OUT_DIR / "potted-plants.glb"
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
    print("Templates:", json.dumps(template_meta, indent=2))


def main():
    # Ensure repo root is on sys.path when invoked under Blender
    if str(REPO_ROOT) not in sys.path:
        sys.path.insert(0, str(REPO_ROOT))
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=("extract", "textures", "geometry"), required=True)
    args = parser.parse_args(argv)
    if args.stage == "extract":
        stage_extract_packed_images()
    elif args.stage == "textures":
        stage_build_textures()
    else:
        stage_build_geometry()


if __name__ == "__main__":
    main()

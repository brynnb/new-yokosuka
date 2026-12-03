#!/usr/bin/env python3
"""Build compressed WebP Enhanced-mode HD textures for New Yokosuka.

Inputs:
  1. Better Textures for Shenmue v4.1 RAR (TAD/TAC archives + 15 mod MT5 files)
  2. HD Clothes-2-1.zip (Special K DDS overrides for Ryo's jacket, jeans, sleeves)

Outputs:
  - public/textures/hd/<name>.webp  (canonical upright orientation, max 1024px, WebP Q=88)
  - public/textures/hd/manifest.json (maps 16-char Shenmue textureIdHex -> .webp filename)

Sources are streamed directly from the RAR via libarchive without writing the
5.6 GB uncompressed TAC payloads to disk.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import ctypes
import hashlib
import io
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "tools" / "assets"))
from pvr_decoder import decode_pvr  # noqa: E402

DEFAULT_BETTER_TEXTURES_RAR = (
    "/mnt/data6tb/Downloads/Better Textures for Shenmue v4.1-30-4-1-1632865011.rar"
)
DEFAULT_HD_CLOTHES_ZIP = "/mnt/data6tb/Downloads/HD Clothes-2-1.zip"
DEFAULT_OUT_DIR = REPO_ROOT / "public" / "textures" / "hd"

# Exact Special K DDS -> Shenmue 8-byte texture IDs for Ryo's clothes (verified
# visually against decoded Dreamcast PVR textures for both gameplay KH_* and
# cutscene/world KB_* variants).
HD_CLOTHES_MAPPINGS = {
    "F782F84F.dds": (
        "ryo_jacket_hd",
        ["a64b485f4a414c5f", "a64b425f4a414c5f"],  # KH_JAL_, KB_JAL_
    ),
    "4EF880C2.dds": (
        "ryo_jeans_hd",
        ["a64b485f4d424a5f", "a64b425f4d424a5f"],  # KH_MBJ_, KB_MBJ_
    ),
    "12358329.dds": (
        "ryo_sleeves_hd",
        ["a64b485f554a495f", "a64b425f554a495f"],  # KH_UJI_, KB_UJI_
    ),
}


def sm_murmur2(data: bytes) -> int:
    m = 0x5BD1E995
    r = 24
    length = len(data)
    h = (length ^ 0x66EE5D0) & 0xFFFFFFFF
    rem = length & 3
    for i in range(0, length - rem, 4):
        k = (struct.unpack_from("<I", data, i)[0] * m) & 0xFFFFFFFF
        k = (((k >> r) ^ k) * m) & 0xFFFFFFFF
        h = ((h * m) ^ k) & 0xFFFFFFFF
    if rem:
        buf = bytearray(4)
        for j in range(rem):
            buf[j] = data[length - rem + j]
        h = ((h ^ struct.unpack("<I", buf)[0]) * m) & 0xFFFFFFFF
    edx = (((h >> 13) ^ h) * m) & 0xFFFFFFFF
    return ((edx >> 15) ^ edx) & 0xFFFFFFFF


def tad_hash(filepath: str, second_hash: bool = True) -> tuple[int, int]:
    fp = filepath.replace("\\", "/").lower()
    if not fp.startswith("/"):
        fp = "/" + fp
    fp_hash = 0
    if second_hash:
        fp_hash = sm_murmur2(fp.encode("ascii"))
        if "?" in fp:
            fp = fp[: fp.rfind("?")]
        fp = f"{fp}.{fp_hash:08x}"
    stripped = ("/tex/assets/" + fp).replace("/", "").replace("-", "").lower()
    h = sm_murmur2(stripped.encode("ascii"))
    total_len = len(stripped) + (9 if second_hash else 0)
    final_hash = (h * 0x0001003F + len(stripped) * total_len * 0x0002001F) & 0xFFFFFFFF
    return final_hash, fp_hash


def load_libarchive():
    lib = ctypes.CDLL("libarchive.so.13")
    lib.archive_read_new.restype = ctypes.c_void_p
    lib.archive_read_support_filter_all.argtypes = [ctypes.c_void_p]
    lib.archive_read_support_format_all.argtypes = [ctypes.c_void_p]
    lib.archive_read_open_filename.argtypes = [
        ctypes.c_void_p,
        ctypes.c_char_p,
        ctypes.c_size_t,
    ]
    lib.archive_read_next_header.argtypes = [
        ctypes.c_void_p,
        ctypes.POINTER(ctypes.c_void_p),
    ]
    lib.archive_entry_pathname.argtypes = [ctypes.c_void_p]
    lib.archive_entry_pathname.restype = ctypes.c_char_p
    lib.archive_entry_size.argtypes = [ctypes.c_void_p]
    lib.archive_entry_size.restype = ctypes.c_int64
    lib.archive_read_data.argtypes = [
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_size_t,
    ]
    lib.archive_read_data.restype = ctypes.c_ssize_t
    lib.archive_read_data_skip.argtypes = [ctypes.c_void_p]
    lib.archive_read_free.argtypes = [ctypes.c_void_p]
    lib.archive_error_string.argtypes = [ctypes.c_void_p]
    lib.archive_error_string.restype = ctypes.c_char_p
    return lib


def read_exact_archive(lib, a, size: int) -> bytes:
    buf = ctypes.create_string_buffer(size)
    got = 0
    while got < size:
        n = lib.archive_read_data(a, ctypes.byref(buf, got), size - got)
        if n <= 0:
            break
        got += n
    return buf.raw[:got]


def skip_bytes_archive(lib, a, count: int) -> None:
    if count <= 0:
        return
    chunk = min(count, 4 * 1024 * 1024)
    buf = ctypes.create_string_buffer(chunk)
    rem = count
    while rem > 0:
        n = lib.archive_read_data(a, buf, min(rem, chunk))
        if n <= 0:
            break
        rem -= n


def scan_repo_mt5_and_packs(repo_root: Path) -> tuple[set[str], dict[str, list[str | None]]]:
    all_ids: set[str] = set()
    mt5_tex_ids: dict[str, list[str | None]] = {}
    for base in [
        repo_root / "public" / "models",
        repo_root / "play" / "assets",
        repo_root / "public" / "assets",
    ]:
        if not base.exists():
            continue
        for dp, _, fns in os.walk(base):
            for fn in fns:
                fl = fn.lower()
                p = os.path.join(dp, fn)
                if fl.endswith(".bin") and "texture" in fl:
                    data = Path(p).read_bytes()
                    pos = 0
                    while pos < len(data) - 12:
                        ln = struct.unpack_from("<I", data, pos + 8)[0]
                        if ln == 0 or ln > 0x1000000 or pos + 12 + ln > len(data):
                            break
                        all_ids.add(data[pos : pos + 8].hex())
                        pos += 12 + ln
                elif fl.endswith(".mt5"):
                    data = Path(p).read_bytes()
                    if len(data) < 16 or data[:4] != b"HRCM":
                        continue
                    tex_off = struct.unpack_from("<I", data, 4)[0]
                    if tex_off <= 0 or tex_off + 12 > len(data) or data[tex_off : tex_off + 4] != b"TEXD":
                        continue
                    hdr_sz, nb_tex = struct.unpack_from("<II", data, tex_off + 4)
                    off = tex_off + hdr_sz
                    ids: list[str | None] = []
                    while len(ids) < nb_tex and off + 8 <= len(data):
                        mk = data[off : off + 4]
                        nsz = struct.unpack_from("<I", data, off + 4)[0]
                        if nsz < 8 or off + nsz > len(data):
                            break
                        if mk == b"TEXN":
                            hx = data[off + 8 : off + 16].hex()
                            ids.append(hx)
                            all_ids.add(hx)
                        elif mk == b"NAME":
                            for i in range((nsz - 8) // 8):
                                if len(ids) >= nb_tex:
                                    break
                                hx = data[off + 8 + i * 8 : off + 16 + i * 8].hex()
                                ids.append(hx)
                                all_ids.add(hx)
                        elif mk == b"PVRT":
                            ids.append(None)
                        off += nsz
                    mt5_tex_ids[fl] = ids
    return all_ids, mt5_tex_ids


def parse_tad(tad_bytes: bytes) -> dict[tuple[int, int], tuple[int, int, int]]:
    count = struct.unpack_from("<I", tad_bytes, 0x30)[0]
    entries: dict[tuple[int, int], tuple[int, int, int]] = {}
    for idx in range(count):
        h1, h2, _h3, _h4, off, sz = struct.unpack_from("<IIIIQQ", tad_bytes, 60 + idx * 32)
        entries[(h1, h2)] = (idx, off, sz)
    return entries


def dilate_transparent_rgb(img: Image.Image) -> Image.Image:
    """Fill RGB of fully transparent pixels from nearest opaque neighbors so
    bilinear filtering and mipmaps do not bleed black/white fringes."""
    if img.mode != "RGBA":
        return img
    w, h = img.size
    rgba = bytearray(img.tobytes())
    # Fast 2-pass 4-neighbor bleed for transparent pixels touching opaque pixels
    for _ in range(3):
        updated = False
        src = bytes(rgba)
        for y in range(h):
            row_off = y * w * 4
            for x in range(w):
                idx = row_off + x * 4
                if src[idx + 3] > 0:
                    continue
                r = g = b = cnt = 0
                if x > 0 and src[idx - 1] > 0:
                    r += src[idx - 4]; g += src[idx - 3]; b += src[idx - 2]; cnt += 1
                if x + 1 < w and src[idx + 7] > 0:
                    r += src[idx + 4]; g += src[idx + 5]; b += src[idx + 6]; cnt += 1
                if y > 0 and src[idx - w * 4 + 3] > 0:
                    u = idx - w * 4
                    r += src[u]; g += src[u + 1]; b += src[u + 2]; cnt += 1
                if y + 1 < h and src[idx + w * 4 + 3] > 0:
                    d = idx + w * 4
                    r += src[d]; g += src[d + 1]; b += src[d + 2]; cnt += 1
                if cnt:
                    rgba[idx] = r // cnt
                    rgba[idx + 1] = g // cnt
                    rgba[idx + 2] = b // cnt
                    rgba[idx + 3] = 1  # temp mark for next dilation pass
                    updated = True
        if not updated:
            break
    # Restore original alpha channel verbatim
    orig_a = img.getchannel("A").tobytes()
    for i in range(w * h):
        rgba[i * 4 + 3] = orig_a[i]
    return Image.frombytes("RGBA", (w, h), bytes(rgba))


def decode_dds_to_image(dds_path: str) -> Image.Image:
    """Decode any DXGI/BC1/BC3/BC7/RGBA DDS reliably via Pillow or ImageMagick."""
    try:
        im = Image.open(dds_path)
        im.load()
        return im
    except Exception:
        # ImageMagick handles BC7 / DX10 DDS formats Pillow may skip
        proc = subprocess.run(
            ["magick", f"{dds_path}[0]", "PNG:-"],
            capture_output=True,
            check=True,
        )
        im = Image.open(io.BytesIO(proc.stdout))
        im.load()
        return im


def compress_image_to_webp(
    src_path: str,
    out_path: str,
    max_dim: int,
    quality: int,
    delete_src: bool = False,
) -> tuple[str, int, int, int, int, bool, int]:
    """Worker task: decode DDS/PNG -> resize if > max_dim -> clean alpha -> WebP."""
    try:
        if src_path.lower().endswith(".dds"):
            im = decode_dds_to_image(src_path)
        else:
            im = Image.open(src_path)
            im.load()

        orig_w, orig_h = im.size
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGBA" if "A" in im.getbands() else "RGB")

        has_alpha = False
        has_zero_alpha = False
        if im.mode == "RGBA":
            a_min, _a_max = im.getchannel("A").getextrema()
            if a_min < 255:
                has_alpha = True
                has_zero_alpha = a_min == 0
            else:
                im = im.convert("RGB")

        # Preserve aspect ratio while capping longest dimension at max_dim
        w, h = im.size
        if max(w, h) > max_dim:
            scale = max_dim / float(max(w, h))
            new_w = max(1, int(round(w * scale)))
            new_h = max(1, int(round(h * scale)))
            im = im.resize((new_w, new_h), Image.Resampling.LANCZOS)
            w, h = im.size

        if has_alpha and has_zero_alpha:
            im = dilate_transparent_rgb(im)

        im.save(
            out_path,
            format="WEBP",
            quality=quality,
            method=6,
        )
        out_bytes = os.path.getsize(out_path)
        return out_path, orig_w, orig_h, w, h, has_alpha, out_bytes
    finally:
        if delete_src:
            try:
                os.unlink(src_path)
            except OSError:
                pass


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rar", default=DEFAULT_BETTER_TEXTURES_RAR)
    parser.add_argument("--clothes-zip", default=DEFAULT_HD_CLOTHES_ZIP)
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR))
    parser.add_argument("--max-dim", type=int, default=1024)
    parser.add_argument("--quality", type=int, default=88)
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()

    t0 = time.time()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stage_dir = Path(tempfile.mkdtemp(prefix="ny-hd-stage-", dir="/var/tmp"))
    print(f"[HD Build] Staging in {stage_dir}, output -> {out_dir}, workers={args.workers}")

    try:
        # 1. Scan repo texture IDs & MT5 layouts
        all_ny_ids, mt5_tex_ids = scan_repo_mt5_and_packs(REPO_ROOT)
        print(f"[HD Build] Indexed {len(all_ny_ids)} unique repo texture IDs across {len(mt5_tex_ids)} MT5s")

        # 2. First pass over RAR: extract TADs, mod MT5s, and Entry 0 mapping JSONs
        lib = load_libarchive()
        tads: dict[str, bytes] = {}
        mod_mt5s: dict[str, bytes] = {}
        tac_json_sizes: dict[str, int] = {}

        a = lib.archive_read_new()
        lib.archive_read_support_filter_all(a)
        lib.archive_read_support_format_all(a)
        assert lib.archive_read_open_filename(a, args.rar.encode(), 65536) == 0
        entry = ctypes.c_void_p()
        while lib.archive_read_next_header(a, ctypes.byref(entry)) == 0:
            name = lib.archive_entry_pathname(entry).decode("utf-8", "replace")
            sz = lib.archive_entry_size(entry)
            bn = os.path.basename(name)
            if name.endswith(".tad") and sz > 0:
                tads[bn] = read_exact_archive(lib, a, sz)
            elif name.endswith(".mt5") and sz > 0:
                mod_mt5s[name] = read_exact_archive(lib, a, sz)
            else:
                lib.archive_read_data_skip(a)
        lib.archive_read_free(a)

        tad_entries: dict[str, dict[tuple[int, int], tuple[int, int, int]]] = {}
        entry0_key = tad_hash("/textureoverride/sdtextureoverride.json", True)
        for bn, data in tads.items():
            tac_bn = bn[:-4] + ".tac"
            parsed = parse_tad(data)
            tad_entries[tac_bn] = parsed
            if entry0_key in parsed:
                _idx, off, sz = parsed[entry0_key]
                assert off == 0
                tac_json_sizes[tac_bn] = sz

        # Read Entry 0 JSONs from both TACs
        all_mappings: list[dict] = []
        a = lib.archive_read_new()
        lib.archive_read_support_filter_all(a)
        lib.archive_read_support_format_all(a)
        assert lib.archive_read_open_filename(a, args.rar.encode(), 65536) == 0
        entry = ctypes.c_void_p()
        while lib.archive_read_next_header(a, ctypes.byref(entry)) == 0:
            name = lib.archive_entry_pathname(entry).decode("utf-8", "replace")
            bn = os.path.basename(name)
            if bn in tac_json_sizes:
                jbytes = read_exact_archive(lib, a, tac_json_sizes[bn])
                all_mappings.extend(json.loads(jbytes.decode("utf-8"))["Mappings"])
            lib.archive_read_data_skip(a)
        lib.archive_read_free(a)

        # Match JSON Destination paths -> exact TAC (part, offset, size)
        dest_set = {m["Destination"] for m in all_mappings}
        # part2 overrides part1 when same destination exists in both
        dest_to_tac: dict[str, tuple[str, int, int]] = {}
        for tac_bn in sorted(tad_entries.keys()):
            entries = tad_entries[tac_bn]
            for dest in dest_set:
                for sh in (True, False):
                    k = tad_hash(dest, sh)
                    if k in entries:
                        _idx, off, sz = entries[k]
                        dest_to_tac[dest] = (tac_bn, off, sz)
                        break

        # Build strict Shenmue textureIdHex -> Destination map
        id_to_dest: dict[str, str] = {}
        for m in all_mappings:
            dest = m["Destination"]
            if dest not in dest_to_tac:
                continue
            tid = (m.get("TextureID") or "").strip().lower()
            if tid and len(tid) <= 16 and re.fullmatch(r"[0-9a-f]+", tid):
                rev = bytes.fromhex(tid.zfill(16))[::-1].hex()
                id_to_dest[rev] = dest
                continue
            bm = re.search(r"/tex_([0-9a-f]{1,16})_replacement\.dds$", dest.lower())
            if bm:
                rev = bytes.fromhex(bm.group(1).zfill(16))[::-1].hex()
                id_to_dest[rev] = dest
                continue
            src = m.get("Source", "").lower()
            sm = re.search(
                r"/scene/0([1-3])/([a-z0-9]+)/.*?([a-z0-9_]+)\.(?:mt5|mapm)_/[^/]+_(\d+)\.dds$",
                src,
            )
            if sm:
                disc, area, base, idx_s = sm.group(1), sm.group(2), sm.group(3), int(sm.group(4))
                ids = mt5_tex_ids.get(f"s{disc}_{area}_{base}.mt5")
                if ids and 0 <= idx_s < len(ids) and ids[idx_s]:
                    id_to_dest.setdefault(ids[idx_s], dest)
            im = re.search(r"/model/(?:item|chara|obj)/([a-z0-9_]+)\.mt5_/[^/]+_(\d+)\.dds$", src)
            if im:
                base, idx_s = im.group(1) + ".mt5", int(im.group(2))
                if not base.startswith("map"):
                    for fn, ids in mt5_tex_ids.items():
                        if fn.endswith("_" + base) or fn == base:
                            if 0 <= idx_s < len(ids) and ids[idx_s]:
                                id_to_dest.setdefault(ids[idx_s], dest)

        # Exclude Ryo IDs that HD Clothes-2-1.zip will override with higher priority
        clothes_override_ids = {
            hx for _slug, hxs in HD_CLOTHES_MAPPINGS.values() for hx in hxs
        }
        needed_dests_by_tac: dict[str, list[tuple[int, int, str]]] = {}
        dest_to_slug: dict[str, str] = {}
        id_to_slug: dict[str, str] = {}

        for hx, dest in sorted(id_to_dest.items()):
            if hx in clothes_override_ids:
                continue
            if dest not in dest_to_slug:
                base_slug = re.sub(r"[^a-z0-9_]+", "_", Path(dest).stem.lower()).strip("_")
                if not base_slug or base_slug in dest_to_slug.values():
                    base_slug = f"hd_{hashlib.sha1(dest.encode()).hexdigest()[:12]}"
                dest_to_slug[dest] = base_slug
                tac_bn, off, sz = dest_to_tac[dest]
                needed_dests_by_tac.setdefault(tac_bn, []).append((off, sz, dest))
            id_to_slug[hx] = dest_to_slug[dest]

        total_tac_dds = sum(len(v) for v in needed_dests_by_tac.values())
        print(
            f"[HD Build] Streaming {total_tac_dds} unique DDS textures "
            f"({len(id_to_slug)} texture IDs) directly from RAR..."
        )

        # 3-6. Stream RAR + extract mod MT5s + HD Clothes, compressing in parallel
        # while streaming so peak temporary disk stays tiny (<150 MB).
        dds_stage = stage_dir / "dds"
        dds_stage.mkdir()
        mt5_stage = stage_dir / "mod_mt5_png"
        mt5_stage.mkdir()
        clothes_stage = stage_dir / "clothes"
        clothes_stage.mkdir()

        total_out_bytes = 0
        resized_count = 0
        alpha_count = 0
        failed: list[tuple[str, str]] = []
        done = 0
        submitted = 0
        in_flight: dict = {}

        def drain_completed(limit_pending: int) -> None:
            nonlocal total_out_bytes, resized_count, alpha_count, done
            while len(in_flight) > limit_pending:
                fut = next(as_completed(in_flight))
                slug = in_flight.pop(fut)
                try:
                    _out, ow, oh, nw, nh, has_alpha, sz = fut.result()
                    total_out_bytes += sz
                    if (ow, oh) != (nw, nh):
                        resized_count += 1
                    if has_alpha:
                        alpha_count += 1
                except Exception as exc:
                    failed.append((slug, str(exc)))
                done += 1
                if done % 150 == 0:
                    print(
                        f"  [{done}/{submitted}] {total_out_bytes / (1024*1024):.1f} MB WebP "
                        f"({time.time() - t0:.1f}s)",
                        flush=True,
                    )

        with ProcessPoolExecutor(max_workers=args.workers) as pool:
            # 3. Single sequential stream pass over the RAR to pull ONLY needed DDS slices
            a = lib.archive_read_new()
            lib.archive_read_support_filter_all(a)
            lib.archive_read_support_format_all(a)
            assert lib.archive_read_open_filename(a, args.rar.encode(), 65536) == 0
            entry = ctypes.c_void_p()
            while lib.archive_read_next_header(a, ctypes.byref(entry)) == 0:
                name = lib.archive_entry_pathname(entry).decode("utf-8", "replace")
                bn = os.path.basename(name)
                if bn in needed_dests_by_tac:
                    targets = sorted(needed_dests_by_tac[bn], key=lambda item: item[0])
                    cursor = 0
                    for off, sz, dest in targets:
                        if off < cursor:
                            raise RuntimeError(f"Overlapping TAC offset in {bn}: {off} < {cursor}")
                        if off > cursor:
                            skip_bytes_archive(lib, a, off - cursor)
                            cursor = off
                        payload = read_exact_archive(lib, a, sz)
                        cursor += len(payload)
                        slug = dest_to_slug[dest]
                        ext = ".png" if payload[:8] == b"\x89PNG\r\n\x1a\n" else ".dds"
                        src_file = str(dds_stage / f"{slug}{ext}")
                        Path(src_file).write_bytes(payload)
                        fut = pool.submit(
                            compress_image_to_webp,
                            src_file,
                            str(out_dir / f"{slug}.webp"),
                            args.max_dim,
                            args.quality,
                            True,
                        )
                        in_flight[fut] = slug
                        submitted += 1
                        drain_completed(args.workers * 3)
                    print(
                        f"[HD Build] Streamed {len(targets)} textures from {bn} ({time.time() - t0:.1f}s)",
                        flush=True,
                    )
                lib.archive_read_data_skip(a)
            lib.archive_read_free(a)

            # 4. Extract HD embedded PVRTs from the 15 Better Textures mod .mt5 files
            mod_mt5_added = 0
            for name, data in sorted(mod_mt5s.items()):
                if len(data) < 16 or data[:4] != b"HRCM":
                    continue
                tex_off = struct.unpack_from("<I", data, 4)[0]
                if tex_off <= 0 or data[tex_off : tex_off + 4] != b"TEXD":
                    continue
                hdr_sz, nb_tex = struct.unpack_from("<II", data, tex_off + 4)
                off = tex_off + hdr_sz
                for _ in range(nb_tex):
                    if off + 8 > len(data):
                        break
                    mk = data[off : off + 4]
                    nsz = struct.unpack_from("<I", data, off + 4)[0]
                    if nsz < 8 or off + nsz > len(data):
                        break
                    if mk == b"TEXN":
                        hx = data[off + 8 : off + 16].hex()
                        if hx not in clothes_override_ids and hx not in id_to_slug:
                            pi = data.find(b"PVRT", off + 16, off + nsz)
                            if pi >= 0:
                                pvr_len = struct.unpack_from("<I", data, pi + 4)[0]
                                pvr = data[pi : pi + 8 + pvr_len]
                                try:
                                    img, _meta = decode_pvr(pvr)
                                    if max(img.size) >= 512:
                                        slug = f"mod_mt5_{hx}"
                                        src_file = str(mt5_stage / f"{slug}.png")
                                        img.save(src_file)
                                        id_to_slug[hx] = slug
                                        fut = pool.submit(
                                            compress_image_to_webp,
                                            src_file,
                                            str(out_dir / f"{slug}.webp"),
                                            args.max_dim,
                                            args.quality,
                                            True,
                                        )
                                        in_flight[fut] = slug
                                        submitted += 1
                                        mod_mt5_added += 1
                                except Exception:
                                    pass
                    off += nsz
            print(f"[HD Build] Queued {mod_mt5_added} additional HD textures from mod MT5 files", flush=True)

            # 5. Extract HD Clothes-2-1.zip (overrides Ryo's jacket, jeans, sleeves)
            with zipfile.ZipFile(args.clothes_zip) as zf:
                for member in zf.namelist():
                    bn = os.path.basename(member)
                    if bn in HD_CLOTHES_MAPPINGS:
                        slug, hxs = HD_CLOTHES_MAPPINGS[bn]
                        src_file = str(clothes_stage / bn)
                        Path(src_file).write_bytes(zf.read(member))
                        for hx in hxs:
                            id_to_slug[hx] = slug
                        fut = pool.submit(
                            compress_image_to_webp,
                            src_file,
                            str(out_dir / f"{slug}.webp"),
                            args.max_dim,
                            args.quality,
                            True,
                        )
                        in_flight[fut] = slug
                        submitted += 1
            print(f"[HD Build] Queued {len(HD_CLOTHES_MAPPINGS)} HD Clothes textures for Ryo", flush=True)

            drain_completed(0)

        if failed:
            print(f"[HD Build] WARNING: {len(failed)} textures failed:", failed[:10])
            failed_slugs = {s for s, _ in failed}
            id_to_slug = {hx: s for hx, s in id_to_slug.items() if s not in failed_slugs}

        # 7. Write compact manifest mapping Shenmue textureIdHex -> "<slug>.webp"
        manifest = {
            "schema": "new-yokosuka-enhanced-textures-v1",
            "format": "webp",
            "maxDimension": args.max_dim,
            "quality": args.quality,
            "uniqueFiles": len(set(id_to_slug.values())),
            "mappedTextureIds": len(id_to_slug),
            "textures": {hx: f"{slug}.webp" for hx, slug in sorted(id_to_slug.items())},
        }
        manifest_path = out_dir / "manifest.json"
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

        print(
            f"[HD Build] DONE in {time.time() - t0:.1f}s: "
            f"{manifest['uniqueFiles']} WebP files ({total_out_bytes / (1024*1024):.2f} MB total, "
            f"avg {total_out_bytes / max(1, manifest['uniqueFiles']) / 1024:.1f} KB/file), "
            f"{manifest['mappedTextureIds']} mapped IDs, "
            f"{resized_count} downscaled to <= {args.max_dim}px, {alpha_count} with alpha."
        )
        return 0
    finally:
        shutil.rmtree(stage_dir, ignore_errors=True)
        print(f"[HD Build] Cleaned temporary staging directory {stage_dir}")


if __name__ == "__main__":
    raise SystemExit(main())

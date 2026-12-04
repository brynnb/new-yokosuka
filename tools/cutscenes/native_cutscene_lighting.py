#!/usr/bin/env python3
"""Extract Shenmue I MAPINFO cutscene lighting (LGHT) and fog/background (FOG/BACK) presets."""

from __future__ import annotations

import math
import struct
from typing import Any

CHILD_HEADER_SIZE = 0x18
RECORD_SIZE = 0x20
FOG_RECORD_SIZE = 80
DEMO_SUBCHUNK_SIZE = 12
FOG_SUBCHUNK_SIZE = 28
BACK_SUBCHUNK_SIZE = 40

LIGHT_KIND_BY_NATIVE_TYPE = {
    2: "directional",
    10: "directional",
    3: "point",
    11: "point",
    4: "spot",
    12: "spot",
}

LIGHTING_SEMANTIC_IDS = frozenset({
    "native-light-preset-select",
    "native-environment-preset-select",
    "native-fog-table-configuration-write",
    "native-fog-enable-control",
})


def _half_to_float(raw: int) -> float:
    sign = -1.0 if (raw & 0x8000) else 1.0
    exponent = (raw >> 10) & 0x1F
    fraction = raw & 0x03FF
    if exponent == 0x1F:
        return math.nan if fraction else sign * math.inf
    if exponent == 0:
        return sign * (2.0 ** -14) * (fraction / 0x400)
    return sign * (2.0 ** (exponent - 15)) * (1.0 + fraction / 0x400)


def _parse_lght_scene_at(data: bytes, root_offset: int) -> dict[str, Any] | None:
    if root_offset + 8 > len(data) or data[root_offset:root_offset + 4] != b"LGHT":
        return None
    root_size = struct.unpack_from("<I", data, root_offset + 4)[0]
    root_end = root_offset + root_size
    if root_size < 8 or root_end > len(data):
        return None
    children: list[dict[str, Any]] = []
    offset = root_offset + 8
    while offset < root_end:
        if offset + CHILD_HEADER_SIZE > root_end or data[offset:offset + 4] != b"LGHT":
            return None
        child_size = struct.unpack_from("<I", data, offset + 4)[0]
        if child_size < CHILD_HEADER_SIZE or offset + child_size > root_end:
            return None
        scalar = struct.unpack_from("<f", data, offset + 0x08)[0]
        count = struct.unpack_from("<H", data, offset + 0x0C)[0]
        mode = struct.unpack_from("<H", data, offset + 0x0E)[0]
        if child_size != CHILD_HEADER_SIZE + count * RECORD_SIZE:
            return None
        global_values = [
            _half_to_float(struct.unpack_from("<H", data, offset + 0x10 + i * 2)[0])
            for i in range(4)
        ]
        if not math.isfinite(scalar) or not all(math.isfinite(v) for v in global_values):
            return None
        records: list[dict[str, Any]] = []
        for idx in range(count):
            rec_off = offset + CHILD_HEADER_SIZE + idx * RECORD_SIZE
            slot, enabled, native_type = struct.unpack_from("<HHH", data, rec_off)
            vals = [
                _half_to_float(struct.unpack_from("<H", data, rec_off + 0x06 + i * 2)[0])
                for i in range(12)
            ]
            if not all(math.isfinite(v) for v in vals):
                return None
            angular = struct.unpack_from("<H", data, rec_off + 0x1E)[0]
            if enabled == 1:
                records.append({
                    "slot": slot,
                    "enabled": enabled,
                    "nativeType": native_type,
                    "lightKind": LIGHT_KIND_BY_NATIVE_TYPE.get(native_type, "point"),
                    "color": vals[0:3],
                    "intensity": vals[3],
                    "scalarA": vals[4],
                    "scalarB": vals[5],
                    "position": vals[6:9],
                    "direction": vals[9:12],
                    "angularParameter": angular,
                    "sourceOffset": rec_off,
                })
        children.append({
            "childIndex": len(children),
            "sourceOffset": offset,
            "mode": mode,
            "scalar": scalar,
            "globalValues": global_values,
            "ambientColor": global_values[0:3],
            "sourceRecordCount": count,
            "records": records,
        })
        offset += child_size
    if not children:
        return None
    return {
        "sourceOffset": root_offset,
        "byteLength": root_size,
        "presets": children,
    }


def parse_lght_presets(mapinfo: bytes) -> dict[str, Any] | None:
    """Locate and parse the structurally valid LGHT root table in MAPINFO bytes."""
    pos = 0
    while True:
        pos = mapinfo.find(b"LGHT", pos)
        if pos < 0:
            return None
        parsed = _parse_lght_scene_at(mapinfo, pos)
        if parsed is not None:
            return parsed
        pos += 4


def _parse_fog_table_at(data: bytes, root_offset: int) -> dict[str, Any] | None:
    if root_offset + 8 > len(data) or data[root_offset:root_offset + 4] != b"FOG ":
        return None
    root_size = struct.unpack_from("<I", data, root_offset + 4)[0]
    root_end = root_offset + root_size
    payload_size = root_size - 8
    if (
        root_size < 8 + FOG_RECORD_SIZE
        or root_end > len(data)
        or payload_size % FOG_RECORD_SIZE != 0
    ):
        return None
    count = payload_size // FOG_RECORD_SIZE
    presets: list[dict[str, Any]] = []
    for idx in range(count):
        rec_off = root_offset + 8 + idx * FOG_RECORD_SIZE
        if data[rec_off:rec_off + 4] != b"DEMO":
            return None
        demo_size = struct.unpack_from("<I", data, rec_off + 4)[0]
        if demo_size != DEMO_SUBCHUNK_SIZE:
            return None
        demo_flag = struct.unpack_from("<I", data, rec_off + 8)[0]

        fog_off = rec_off + DEMO_SUBCHUNK_SIZE
        if data[fog_off:fog_off + 4] != b"FOG ":
            return None
        fog_size = struct.unpack_from("<I", data, fog_off + 4)[0]
        if fog_size != FOG_SUBCHUNK_SIZE:
            return None
        near, far, density = struct.unpack_from("<3f", data, fog_off + 8)
        packed_color, enabled = struct.unpack_from("<2I", data, fog_off + 20)
        if not all(math.isfinite(v) for v in (near, far, density)):
            return None

        back_off = fog_off + FOG_SUBCHUNK_SIZE
        if data[back_off:back_off + 4] != b"BACK":
            return None
        back_size = struct.unpack_from("<I", data, back_off + 4)[0]
        if back_size != BACK_SUBCHUNK_SIZE:
            return None
        raw_rgba = list(struct.unpack_from("<4f", data, back_off + 8))
        back_valid = all(math.isfinite(v) and 0.0 <= v <= 1.0 for v in raw_rgba)

        presets.append({
            "index": idx,
            "sourceOffset": rec_off,
            "demoFlag": demo_flag,
            "fog": {
                "near": near,
                "far": far,
                "density": density,
                "packedColor": packed_color,
                "color": [
                    ((packed_color >> 16) & 0xFF) / 255.0,
                    ((packed_color >> 8) & 0xFF) / 255.0,
                    (packed_color & 0xFF) / 255.0,
                ],
                "enabled": enabled != 0,
            },
            "background": {
                "valid": back_valid,
                "color": raw_rgba if back_valid else None,
            },
        })
    return {
        "sourceOffset": root_offset,
        "byteLength": root_size,
        "presets": presets,
    }


def parse_fog_presets(mapinfo: bytes) -> dict[str, Any] | None:
    """Locate and parse the outer FOG/BACK preset table in MAPINFO bytes."""
    pos = 0
    while True:
        pos = mapinfo.find(b"FOG ", pos)
        if pos < 0:
            return None
        parsed = _parse_fog_table_at(mapinfo, pos)
        if parsed is not None:
            return parsed
        pos += 4


def extract_cutscene_lighting_overrides(
    functions: list[dict[str, Any]],
    mapinfo: bytes | None,
) -> dict[str, Any] | None:
    """Extract MAPINFO LGHT/FOG presets and referenced lighting operations."""
    lght_table = parse_lght_presets(mapinfo) if mapinfo is not None else None
    fog_table = parse_fog_presets(mapinfo) if mapinfo is not None else None

    referenced_light_indices: set[int] = set()
    referenced_env_indices: set[int] = set()
    operations: list[dict[str, Any]] = []

    for function in functions:
        for block in function.get("blocks", []):
            for action in block.get("actions", []):
                if action.get("kind") != "engineOperation":
                    continue
                sem = action.get("semanticId")
                if sem not in LIGHTING_SEMANTIC_IDS:
                    continue
                args = action.get("arguments", [])
                arg0 = args[0] if args else None
                const_val = (
                    arg0.get("value")
                    if isinstance(arg0, dict) and arg0.get("kind") == "constant"
                    else None
                )
                if sem == "native-light-preset-select" and isinstance(const_val, int):
                    referenced_light_indices.add(const_val)
                elif sem == "native-environment-preset-select" and isinstance(const_val, int):
                    referenced_env_indices.add(const_val)
                operations.append({
                    "functionId": function.get("id"),
                    "blockId": block.get("id"),
                    "callFileOffset": action.get("callFileOffset"),
                    "operationHex": action.get("operationHex"),
                    "semanticId": sem,
                    **({"constantArgument0": const_val} if const_val is not None else {}),
                })

    if lght_table is None and fog_table is None and not operations:
        return None

    return {
        "lightPresets": lght_table["presets"] if lght_table else [],
        "environmentPresets": fog_table["presets"] if fog_table else [],
        "referencedLightPresetIndices": sorted(referenced_light_indices),
        "referencedEnvironmentPresetIndices": sorted(referenced_env_indices),
        "operations": operations,
    }


PARTICLE_MODE_KINDS = {
    0: "create",
    1: "start",
    2: "stop",
    3: "release",
    6: "transform",
    8: "size",
    9: "color",
    11: "alpha",
    12: "lifetime",
    13: "size",
    15: "reset",
}


def extract_native_particle_cues(
    functions: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Extract structured native EFPT particle cue records (0x0047 / 0x0100)."""
    cues: list[dict[str, Any]] = []
    for function in functions:
        for block in function.get("blocks", []):
            for action in block.get("actions", []):
                if action.get("kind") != "engineOperation":
                    continue
                sem = action.get("semanticId")
                op_hex = action.get("operationHex")
                is_primary = sem == "native-efpt-primary-controller" or op_hex == "0x0100"
                is_secondary = sem == "native-efpt-controller" or op_hex == "0x0047"
                if not (is_primary or is_secondary):
                    continue
                args = action.get("arguments", [])
                arg0 = args[0] if args else None
                mode = (
                    arg0.get("value")
                    if isinstance(arg0, dict) and arg0.get("kind") == "constant"
                    else None
                )
                arg1 = args[1] if len(args) > 1 else None
                handle = (
                    arg1.get("value")
                    if isinstance(arg1, dict) and arg1.get("kind") == "constant"
                    else None
                )
                cue: dict[str, Any] = {
                    "functionId": function.get("id"),
                    "blockId": block.get("id"),
                    "callFileOffset": action.get("callFileOffset"),
                    "operationHex": "0x0100" if is_primary else "0x0047",
                    "bank": "primary" if is_primary else "secondary",
                    "kind": PARTICLE_MODE_KINDS.get(mode, f"mode-{mode}") if isinstance(mode, int) else "dynamic",
                }
                if isinstance(mode, int):
                    cue["mode"] = mode
                if isinstance(handle, int) and mode not in (0, 15):
                    cue["handle"] = handle
                cues.append(cue)
    return cues

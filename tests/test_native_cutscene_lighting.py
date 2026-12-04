import struct
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

from tools.cutscenes.native_cutscene_lighting import (  # noqa: E402
    extract_cutscene_lighting_overrides,
    parse_fog_presets,
    parse_lght_presets,
)


def _lght_fixture() -> bytes:
    buf = bytearray(0x40)
    buf[0:4] = b"LGHT"
    struct.pack_into("<I", buf, 4, 0x40)
    buf[8:12] = b"LGHT"
    struct.pack_into("<I", buf, 0x0C, 0x38)
    struct.pack_into("<f", buf, 0x10, 1.25)
    struct.pack_into("<HH", buf, 0x14, 1, 2)
    for i in range(4):
        struct.pack_into("<H", buf, 0x18 + i * 2, 0x3800)  # 0.5
    struct.pack_into("<HHH", buf, 0x20, 1, 1, 2)  # slot=1, enabled=1, directional
    for i in range(12):
        struct.pack_into("<H", buf, 0x26 + i * 2, 0x3C00)  # 1.0
    struct.pack_into("<H", buf, 0x3E, 1820)
    return bytes(buf)


def _fog_fixture() -> bytes:
    buf = bytearray(8 + 80)
    buf[0:4] = b"FOG "
    struct.pack_into("<I", buf, 4, 88)
    buf[8:12] = b"DEMO"
    struct.pack_into("<II", buf, 12, 12, 1)
    buf[20:24] = b"FOG "
    struct.pack_into("<I3f2I", buf, 24, 28, 5.0, 460.0, 0.2, 0xFF0B0B21, 1)
    buf[48:52] = b"BACK"
    struct.pack_into("<I4f", buf, 52, 40, 0.1, 0.2, 0.3, 1.0)
    return bytes(buf)


class NativeCutsceneLightingCompilerTest(unittest.TestCase):
    def test_parses_lght_and_fog_presets_and_script_references(self):
        mapinfo = _lght_fixture() + _fog_fixture()
        lght = parse_lght_presets(mapinfo)
        self.assertIsNotNone(lght)
        self.assertEqual(len(lght["presets"]), 1)
        self.assertEqual(lght["presets"][0]["records"][0]["lightKind"], "directional")
        self.assertEqual(lght["presets"][0]["ambientColor"], [0.5, 0.5, 0.5])

        fog = parse_fog_presets(mapinfo)
        self.assertIsNotNone(fog)
        self.assertEqual(len(fog["presets"]), 1)
        self.assertEqual(fog["presets"][0]["fog"]["near"], 5.0)
        self.assertTrue(fog["presets"][0]["background"]["valid"])

        functions = [{
            "id": "0x100",
            "blocks": [{
                "id": "b0",
                "actions": [
                    {
                        "kind": "engineOperation",
                        "callFileOffset": "0x104",
                        "operationHex": "0x010f",
                        "semanticId": "native-light-preset-select",
                        "arguments": [{"kind": "constant", "value": 0}],
                    },
                    {
                        "kind": "engineOperation",
                        "callFileOffset": "0x108",
                        "operationHex": "0x0128",
                        "semanticId": "native-environment-preset-select",
                        "arguments": [{"kind": "constant", "value": 0}],
                    },
                ],
            }],
        }]
        extracted = extract_cutscene_lighting_overrides(functions, mapinfo)
        self.assertIsNotNone(extracted)
        self.assertEqual(extracted["referencedLightPresetIndices"], [0])
        self.assertEqual(extracted["referencedEnvironmentPresetIndices"], [0])
        self.assertEqual(len(extracted["operations"]), 2)

    def test_extracts_real_op02_mapinfo_presets_when_present(self):
        op02 = ROOT / "extracted_files/data/SCENE/01/OP02/MAPINFO.BIN"
        if not op02.exists():
            return
        lght = parse_lght_presets(op02.read_bytes())
        self.assertIsNotNone(lght)
        self.assertEqual(len(lght["presets"]), 2)
        self.assertEqual(lght["presets"][0]["records"][0]["lightKind"], "directional")


if __name__ == "__main__":
    unittest.main()

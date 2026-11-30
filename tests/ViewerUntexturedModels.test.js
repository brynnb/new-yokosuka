import assert from "node:assert/strict";
import test from "node:test";
import { isUntexturedMt5 } from "../tools/assets/audit_mt5_model_state.js";
import excluded from "../src/data/viewer-untextured-models.generated.json" with { type: "json" };

function triangle(opcode, { texReference = false, terminate = true } = {}) {
  const bytes = Buffer.alloc(240);
  bytes.write("HRCM");
  bytes.writeUInt32LE(12, 8);
  bytes.writeUInt32LE(76, 16);
  bytes.writeUInt32LE(108, 80);
  bytes.writeUInt32LE(3, 84);
  bytes.writeUInt32LE(180, 88);
  let p = 180;
  if (texReference) {
    bytes.writeUInt16LE(0x09, p);
    p += 4;
  }
  const stride = opcode === 0x11 ? 6 : 2;
  bytes.writeUInt16LE(opcode, p);
  bytes.writeUInt16LE(4 + 3 * stride, p + 2);
  bytes.writeUInt16LE(1, p + 4);
  bytes.writeUInt16LE(3, p + 6);
  for (let i = 0; i < 3; i++) bytes.writeUInt16LE(i, p + 8 + stride * i);
  if (terminate) bytes.writeUInt16LE(0x8000, p + 8 + stride * 3);
  return bytes;
}

test("only a complete strip stream with no texture evidence is eligible for hiding", () => {
  assert.equal(isUntexturedMt5(triangle(0x10)), true);
  assert.equal(isUntexturedMt5(triangle(0x11)), false, "UVs can use an external texture pack");
  assert.equal(isUntexturedMt5(triangle(0x13)), false, "this opcode uses generated UVs");
  assert.equal(isUntexturedMt5(triangle(0x10, { texReference: true })), false);
  assert.equal(isUntexturedMt5(triangle(0x10, { terminate: false })), false);
});

test("both identically untextured SYD copies are excluded", () => {
  assert.ok(excluded.shenmue.includes("G_CHARA_SYD_S.MT5"));
  assert.ok(excluded.shenmue.includes("G_OBJ_SYD_S.MT5"));
  assert.equal(excluded.shenmue.length, new Set(excluded.shenmue).size);
});

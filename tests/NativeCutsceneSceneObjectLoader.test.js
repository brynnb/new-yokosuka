import assert from "node:assert/strict";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";

import { createNativeCutsceneSceneObjectLoader } from "../play/cutscenes/NativeCutsceneSceneObjectLoader.js";
import { NativeAseqSceneObjectRuntime } from "../play/events/NativeAseqSceneObjectRuntime.js";
import { Mt7Loader } from "../src/Mt7Loader.js";

function createMt7PropFixture({ textureIdHex = null } = {}) {
  const hasTexTable = Boolean(textureIdHex);
  const rootOffset = hasTexTable ? 0x30 : 0x10;
  const meshOffset = rootOffset + 0x40;
  const bytes = new Uint8Array(meshOffset + 0x130);
  const view = new DataView(bytes.buffer);
  const ascii = (offset, value) => {
    for (let i = 0; i < value.length; i += 1) bytes[offset + i] = value.charCodeAt(i);
  };
  const u32 = (offset, value) => view.setUint32(offset, value >>> 0, true);
  const f32 = (offset, value) => view.setFloat32(offset, value, true);

  ascii(0, "MDP7");
  u32(4, bytes.length);
  u32(8, rootOffset);
  u32(12, hasTexTable ? 1 : 0);

  if (hasTexTable) {
    // 1 texture entry: 16 bytes metadata at 0x10, 8 bytes ID at 0x20
    view.setUint16(0x10, 8, true);
    view.setUint16(0x12, 8, true);
    for (let i = 0; i < 8; i += 1) {
      bytes[0x20 + i] = parseInt(textureIdHex.slice(i * 2, i * 2 + 2), 16);
    }
  }

  // Root node
  u32(rootOffset, (3 << 16) | 0xffff);
  f32(rootOffset + 28, 1);
  f32(rootOffset + 32, 1);
  f32(rootOffset + 36, 1);
  u32(rootOffset + 40, meshOffset);

  // Mesh
  u32(meshOffset, 1);
  u32(meshOffset + 4, 1);
  f32(meshOffset + 20, 1);
  u32(meshOffset + 24, 0x80000000);
  u32(meshOffset + 36, 3 << 26);
  u32(meshOffset + 56, 0); // textureIndex = 0
  u32(meshOffset + 100, 8 + 3 * 32);
  u32(meshOffset + 104, 0x56);
  u32(meshOffset + 108, 3);
  let cursor = meshOffset + 112;
  for (const pos of [[0, 0, 0], [1, 0, 0], [0, 1, 0]]) {
    for (const v of pos) { f32(cursor, v); cursor += 4; }
    for (const v of [0, 0, 1]) { f32(cursor, v); cursor += 4; }
    for (const v of [pos[0], pos[1]]) { f32(cursor, v); cursor += 4; }
  }
  return bytes;
}

function createEmptyTexturePack(textureIdHex) {
  // 8-byte texture ID + 4-byte length + minimal invalid/tiny payload won't crash decodeTexture
  // Better: create a valid 8x8 ARGB1555 twiddled PVRT payload so PvrDecoder decodes it cleanly.
  const pvr = new Uint8Array(16 + 8 * 8 * 2);
  const pvrView = new DataView(pvr.buffer);
  pvr.set([0x50, 0x56, 0x52, 0x54], 0); // PVRT
  pvrView.setUint32(4, pvr.length - 8, true);
  pvr[8] = 0x00; // ARGB1555
  pvr[9] = 0x01; // TWIDDLED
  pvrView.setUint16(12, 8, true);
  pvrView.setUint16(14, 8, true);
  pvr.fill(0xff, 16);

  const pack = new Uint8Array(12 + pvr.length);
  const packView = new DataView(pack.buffer);
  for (let i = 0; i < 8; i += 1) {
    pack[i] = parseInt(textureIdHex.slice(i * 2, i * 2 + 2), 16);
  }
  packView.setUint32(8, pvr.length, true);
  pack.set(pvr, 12);
  return pack;
}

test("loads MT7 scene objects via Mt7Loader with texture pack and preserves ownership", async (t) => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });

  const texId = "0102030405060708";
  const mt7Bytes = createMt7PropFixture({ textureIdHex: texId });
  const texPackBytes = createEmptyTexturePack(texId);
  const requestedPaths = [];

  const loadSceneObject = createNativeCutsceneSceneObjectLoader({
    scene,
    loadAsset: async (assetPath) => {
      requestedPaths.push(assetPath);
      if (assetPath === "play/assets/shenmue2/bag-theft/props/BLAC2M3G.MT7") return mt7Bytes;
      if (assetPath === "play/assets/shenmue2/bag-theft/props/BLAC2M3G_textures.bin") return texPackBytes;
      throw new Error(`Unexpected asset path: ${assetPath}`);
    },
  });

  const roots = await loadSceneObject({
    actorTag: "AA79",
    assetFormat: "MT7",
    assetPath: "play/assets/shenmue2/bag-theft/props/BLAC2M3G.MT7",
    textureAssetPath: "play/assets/shenmue2/bag-theft/props/BLAC2M3G_textures.bin",
    browserFilename: "BLAC2M3G.MT7",
  });

  assert.deepEqual(requestedPaths, [
    "play/assets/shenmue2/bag-theft/props/BLAC2M3G.MT7",
    "play/assets/shenmue2/bag-theft/props/BLAC2M3G_textures.bin",
  ]);
  assert.equal(roots.length, 1);
  const [root] = roots;
  assert.equal(root._filename, "BLAC2M3G.MT7");
  assert.ok(root._mt7Loader instanceof Mt7Loader);
  assert.equal(root._mt5Loader, undefined);
  assert.equal(root.metadata.format, "MT7");
  assert.equal(root.metadata.sourceFilename, "BLAC2M3G.MT7");
  assert.equal(root.getChildMeshes().length, 1);
  assert.ok(root.getChildMeshes()[0].material?.diffuseTexture);
});

test("NativeAseqSceneObjectRuntime passes assetFormat MT7 to instantiateAsset and defaults to MT5", async (t) => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  t.after(() => {
    scene.dispose();
    engine.dispose();
  });

  const mt7Bytes = createMt7PropFixture();
  const seenFormats = [];
  const baseLoader = createNativeCutsceneSceneObjectLoader({
    scene,
    loadAsset: async () => mt7Bytes,
  });

  const runtime = new NativeAseqSceneObjectRuntime({
    definitions: {
      AA79: {
        model: "BLAC2M3G",
        browserFilename: "BLAC2M3G.MT7",
        assetPath: "play/assets/shenmue2/bag-theft/props/BLAC2M3G.MT7",
        assetFormat: "MT7",
      },
    },
    instantiateAsset: async (definition) => {
      seenFormats.push(definition.assetFormat);
      return baseLoader(definition);
    },
  });

  const count = await runtime.load([]);
  assert.equal(count, 1);
  assert.deepEqual(seenFormats, ["MT7"]);
  const record = runtime.objects.get("AA79");
  assert.equal(record.root._filename, "BLAC2M3G.MT7");
  assert.ok(record.root._mt7Loader instanceof Mt7Loader);
  assert.equal(record.root.isEnabled(), false);

  runtime.clear();
  assert.equal(record.root.isDisposed(), true);

  // Verify default MT5 and validation of unknown formats
  const defaultRuntime = new NativeAseqSceneObjectRuntime({
    definitions: {
      PROP: {
        model: "PROP",
        browserFilename: "PROP.MT5",
      },
    },
  });
  assert.equal(defaultRuntime.definitions.get("PROP").assetFormat, "MT5");

  assert.throws(
    () => new NativeAseqSceneObjectRuntime({
      definitions: {
        BAD1: {
          model: "BAD",
          browserFilename: "BAD.OBJ",
          assetFormat: "OBJ",
        },
      },
    }),
    /asset format is invalid/,
  );
});

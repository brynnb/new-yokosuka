#!/usr/bin/env node
/**
 * Computes exact PvrDecoder RGBA pixel SHA-256 hashes for every Dreamcast PVR
 * whose 8-byte Shenmue texture ID is mapped in public/textures/hd/manifest.json.
 *
 * Adding `pixelHashes` to manifest.json allows PreparedSceneryBundle (both local
 * and published R2 bundles, without changing the scenery bundle schema) to upgrade
 * texture-array layers and single-texture bundle materials to Enhanced HD WebPs
 * with exact orientation parity and instant live Classic <-> Enhanced switching.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PvrDecoder } from "../../src/PvrDecoder.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const MANIFEST_PATH = path.join(REPO_ROOT, "public/textures/hd/manifest.json");
const MODELS_DIR = path.join(REPO_ROOT, "public/models");
const BUNDLES_DIR = path.join(REPO_ROOT, ".disc-work/scenery-bundle");

const NATIVE_PVR_DATA_FORMATS = new Set([0x09, 0x0b, 0x0d]);

function sha256Hex(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function bytesToHex8(bytes, offset) {
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += bytes[offset + i].toString(16).padStart(2, "0");
  }
  return out;
}

function recordPvrMatch(buffer, dataOffset, pvrLen, hdFile, pixelHashes) {
  try {
    const decoder = new PvrDecoder(
      buffer.buffer,
      buffer.byteOffset + dataOffset,
      pvrLen,
    );
    const decoded = decoder.decodePixels();
    if (!decoded?.pixelData) return false;
    const hash = sha256Hex(decoded.pixelData);
    const transpose = !NATIVE_PVR_DATA_FORMATS.has(decoded.dataFormat);
    if (!pixelHashes[hash]) {
      pixelHashes[hash] = transpose ? [hdFile, 1] : [hdFile, 0];
    }
    return true;
  } catch {
    return false;
  }
}

function scanTexturePackBin(buffer, hdMap, pixelHashes) {
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const len = bytes.length;
  let pos = 0;
  let matched = 0;

  while (pos + 20 <= len) {
    const idHex = bytesToHex8(bytes, pos);
    const payloadSize = view.getUint32(pos + 8, true);
    if (payloadSize < 8 || pos + 12 + payloadSize > len) break;

    const hdFile = hdMap[idHex];
    if (hdFile) {
      // Find "PVRT" inside [pos + 12, pos + 12 + payloadSize)
      const entryEnd = pos + 12 + payloadSize;
      for (let j = pos + 12; j <= entryEnd - 12; j++) {
        if (
          bytes[j] === 0x50
          && bytes[j + 1] === 0x56
          && bytes[j + 2] === 0x52
          && bytes[j + 3] === 0x54
        ) {
          const pvrLen = view.getUint32(j + 4, true);
          const dataOffset = j + 8;
          if (pvrLen >= 8 && dataOffset + pvrLen <= entryEnd) {
            if (recordPvrMatch(buffer, dataOffset, pvrLen, hdFile, pixelHashes)) {
              matched += 1;
            }
          }
          break;
        }
      }
    }
    pos += 12 + payloadSize;
  }
  return matched;
}

function scanMt5Texn(buffer, hdMap, pixelHashes) {
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const len = bytes.length;
  let matched = 0;

  for (let pos = 0; pos <= len - 24; pos++) {
    if (
      bytes[pos] !== 0x54
      || bytes[pos + 1] !== 0x45
      || bytes[pos + 2] !== 0x58
      || bytes[pos + 3] !== 0x4e
    ) {
      continue;
    }
    const nodeSize = view.getUint32(pos + 4, true);
    if (nodeSize < 24 || pos + nodeSize > len) continue;

    const idHex = bytesToHex8(bytes, pos + 8);
    const hdFile = hdMap[idHex];
    if (!hdFile) {
      pos += 3;
      continue;
    }

    const nodeEnd = pos + nodeSize;
    for (let j = pos + 16; j <= nodeEnd - 12; j++) {
      if (
        bytes[j] === 0x50
        && bytes[j + 1] === 0x56
        && bytes[j + 2] === 0x52
        && bytes[j + 3] === 0x54
      ) {
        const pvrLen = view.getUint32(j + 4, true);
        const dataOffset = j + 8;
        if (pvrLen >= 8 && dataOffset + pvrLen <= nodeEnd) {
          if (recordPvrMatch(buffer, dataOffset, pvrLen, hdFile, pixelHashes)) {
            matched += 1;
          }
        }
        break;
      }
    }
    pos = nodeEnd - 1;
  }
  return matched;
}

function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const hdMap = manifest.textures || {};
  const pixelHashes = {};

  const binFiles = fs.readdirSync(MODELS_DIR)
    .filter((name) => /_textures(?:_\d+)?\.bin$/i.test(name))
    .sort();
  const mt5Files = fs.readdirSync(MODELS_DIR)
    .filter((name) => /\.mt5$/i.test(name))
    .sort();

  const t0 = Date.now();
  let binHits = 0;
  let mt5Hits = 0;
  for (const name of binFiles) {
    const buf = fs.readFileSync(path.join(MODELS_DIR, name));
    binHits += scanTexturePackBin(buf, hdMap, pixelHashes);
  }
  for (const name of mt5Files) {
    const buf = fs.readFileSync(path.join(MODELS_DIR, name));
    mt5Hits += scanMt5Texn(buf, hdMap, pixelHashes);
  }

  manifest.pixelHashes = pixelHashes;
  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `Indexed ${Object.keys(pixelHashes).length} unique HD pixel hashes (${binHits} bin + ${mt5Hits} mt5 matches across ${binFiles.length} packs + ${mt5Files.length} MT5s) in ${((Date.now() - t0) / 1000).toFixed(2)}s`,
  );

  if (fs.existsSync(BUNDLES_DIR)) {
    for (const key of ["dobuita", "exterior", "sakuragaoka", "yamanose", "mfsy", "interior", "arcade"]) {
      const worldJson = path.join(BUNDLES_DIR, key, "world.json");
      if (!fs.existsSync(worldJson)) continue;
      const bundle = JSON.parse(fs.readFileSync(worldJson, "utf8"));
      const matchedTex = bundle.textures.filter(t => Boolean(pixelHashes[t.hash])).length;
      const arrayGroupsWithHd = bundle.arrays.filter(a => a.textures.some(id => Boolean(pixelHashes[bundle.textures[id].hash]))).length;
      const totalArrayHdLayers = bundle.arrays.reduce((sum, a) => sum + a.textures.filter(id => Boolean(pixelHashes[bundle.textures[id].hash])).length, 0);
      console.log(
        `  bundle[${key.padEnd(11)}]: ${matchedTex}/${bundle.textures.length} textures HD | ${arrayGroupsWithHd}/${bundle.arrays.length} array groups (${totalArrayHdLayers} HD layers)`,
      );
    }
  }
}

main();

import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { isUntexturedMt5 } from "./audit_mt5_model_state.js";
import { parseMt7 } from "../../src/Mt7Parser.js";
import { parseIpacActivityArchive } from "../lib/NativeAseqActivityPack.mjs";

const [source, s2, output, hosted] = process.argv.slice(2);
if (!source || !s2) {
  throw Error("Usage: node tools/assets/audit_viewer_untextured_models.mjs <original-extract-root> <Shenmue-II-library> [output.json] [hosted-MT5-base-url]");
}
const readJson = file => JSON.parse(fs.readFileSync(file));
const mt5Catalog = readJson(new URL("../../public/models.json", import.meta.url))
  .filter(name => /\.mt5$/i.test(name));
const mt7Catalog = readJson(path.join(s2, "viewer-models.json")).models;
const extractionDirectories = ["extracted_files", "extracted_disc2_v2", "extracted_disc3_v2"];
const candidates = new Map();
const wanted = new Set(mt5Catalog);
const unpack = buffer => buffer[0] === 0x1f && buffer[1] === 0x8b ? gunzipSync(buffer) : buffer;
function files(directory) {
  return fs.existsSync(directory) ? fs.readdirSync(directory, { withFileTypes: true }) : [];
}
function addCandidate(name, bytes) {
  if (!wanted.has(name)) return;
  const result = isUntexturedMt5(bytes);
  // A same-named model can differ between discs. Hide it only when every
  // available exact-name source matches, unless the published model is local.
  candidates.set(name, (candidates.get(name) ?? true) && result);
}
for (const extraction of extractionDirectories) {
  const data = path.join(source, extraction, "data");
  for (const [folder, prefix] of [["CHARA", "CHARA"], ["OBJECT", "OBJ"], ["ITEM", "ITEM"]]) {
    const directory = path.join(data, "MODEL", folder);
    for (const entry of files(directory)) {
      const name = `G_${prefix}_${entry.name.toUpperCase()}`;
      if (entry.isFile() && wanted.has(name)) addCandidate(name, unpack(fs.readFileSync(path.join(directory, entry.name))));
    }
  }
  for (const scenario of ["01", "02", "03"]) {
    const directory = path.join(data, "SCENE", scenario);
    const prefix = `S${Number(scenario)}`;
    for (const zone of files(directory).filter(entry => entry.isDirectory())) {
      const zoneDir = path.join(directory, zone.name);
      const nameFor = name => `${prefix}_${zone.name.toUpperCase()}_${name.toUpperCase()}.MT5`;
      for (const entry of files(zoneDir).filter(entry => entry.isFile())) {
        const extension = path.extname(entry.name).toLowerCase();
        const name = nameFor(path.basename(entry.name, path.extname(entry.name)));
        if (wanted.has(name) && /\.(mt5|mapm?|prop|chrm)$/.test(extension)) {
          addCandidate(name, unpack(fs.readFileSync(path.join(zoneDir, entry.name))));
        }
        if (!/\.(pks|pkf|ipac)$/.test(extension)) continue;
        const bytes = fs.readFileSync(path.join(zoneDir, entry.name));
        let archive;
        try { archive = parseIpacActivityArchive(bytes, entry.name); }
        catch { continue; } // Texture-only packs and incomplete archives do not prove an exclusion.
        for (const member of archive.members) {
          if (!/^(mt5|mapm?|prop|chrm)$/i.test(member.extension)) continue;
          const key = nameFor(path.basename(member.name, path.extname(member.name)));
          addCandidate(key, member.bytes);
        }
      }
    }
  }
}
for (const name of mt5Catalog) {
  const file = path.join(source, "public/models", name);
  if (fs.existsSync(file)) candidates.set(name, isUntexturedMt5(fs.readFileSync(file)));
}

if (hosted) {
  // Check the actual public bytes for missing source copies and for every
  // potentially excluded file; archive-name matches alone are not conclusive.
  const pending = mt5Catalog.filter(name => !candidates.has(name) || candidates.get(name));
  let cursor = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (cursor < pending.length) {
      const name = pending[cursor++];
      const response = await fetch(new URL(encodeURIComponent(name), hosted), { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw Error(`${name}: hosted model unavailable (HTTP ${response.status})`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.toString("ascii", 0, 4) !== "HRCM") throw Error(`${name}: hosted response is not MT5 data`);
      candidates.set(name, isUntexturedMt5(bytes));
    }
  }));
}
const shenmue = [...candidates].filter(([, hidden]) => hidden).map(([name]) => name).sort();
const shenmue2 = [];
let uncertainMt7 = 0;
for (const { filename } of mt7Catalog) {
  try {
    const model = parseMt7(fs.readFileSync(path.join(s2, "models", filename)));
    if (model.textureCount || model.embeddedTextures.length || model.warnings.length) continue;
    const groups = model.nodes.flatMap(node => node.mesh?.materialGroups ?? []);
    if (groups.length && groups.every(group => group.textureSource === "none"
        && !(group.polygonControl & 8)
        && group.batches.every(batch => batch.vertices.every(vertex => vertex.uv?.every(value => value === 0))))) {
      shenmue2.push(filename);
    }
  } catch { uncertainMt7++; }
}
shenmue2.sort();
const missingMt5 = mt5Catalog.filter(name => !candidates.has(name));
console.log(`Shenmue: ${candidates.size}/${mt5Catalog.length} checked, ${shenmue.length} excluded; Shenmue II: ${mt7Catalog.length - uncertainMt7}/${mt7Catalog.length} parsed, ${shenmue2.length} excluded.`);
if (missingMt5.length) console.log("Unresolved MT5:", missingMt5.slice(0, 25).join(", "));
if (output) {
  if (missingMt5.length || uncertainMt7) throw Error("Catalog audit incomplete; generated exclusions were not written");
  fs.writeFileSync(output, JSON.stringify({ shenmue, shenmue2 }, null, 2) + "\n");
}

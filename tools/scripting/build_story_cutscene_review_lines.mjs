#!/usr/bin/env node
// Derive standalone review captions and literal presentation references from
// the generated official Yarn imported by the server. No executable commands,
// conditions, choices, or effects are copied to the client. Run after
// build_story_investigation.mjs: NEW_YOKOSUKA_SERVER_DIR=../new-yokosuka-server \
// node tools/scripting/build_story_cutscene_review_lines.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const server = process.env.NEW_YOKOSUKA_SERVER_DIR;
const args = process.argv.slice(2);
if (!server || args.length > 1 || (args.length && args[0] !== "--check")) {
  throw new Error("Usage: NEW_YOKOSUKA_SERVER_DIR=/path/to/server node tools/scripting/build_story_cutscene_review_lines.mjs [--check]");
}

const readJson = file => JSON.parse(readFileSync(file, "utf8"));
const { schema, routes } = readJson(path.join(root, "tools/scripting/story-investigation.json"));
if (schema !== "new-yokosuka-authored-talk-routes-v1") throw new Error(`Unsupported Story route schema ${schema}`);
const official = readJson(path.join(server, "internal/officialscript/early_investigation.generated.json"));
const imports = new Map(official.map(entry => [entry.Slug, entry]));
if (imports.size !== official.length) throw new Error("Duplicate official Story route");

const lines = new Map();
const lineOwners = new Map();
const routePresentations = new Map();
let stagedRouteCount = 0;
for (const route of routes) {
  const entry = imports.get(`story-s1-${route.id}`);
  if (typeof entry?.SourceText !== "string") throw new Error(`Missing generated Yarn for ${route.id}`);
  const sourceLines = entry.SourceText.split(/\r?\n/).map(line => line.trim());

  // Retain lexical order (including separate branches and repeat commands),
  // without attempting to execute or flatten Yarn control flow. The review
  // catalog decides which references are eligible for standalone playback.
  const presentations = [];
  for (const source of sourceLines) {
    const reference = source.match(/^<<(start_activity|play_sequence) "([a-z0-9._-]+)">>$/);
    if (!reference) continue;
    const [, command, id] = reference;
    if (command === "start_activity") presentations.push({ kind: "activity", id });
    else if (id.endsWith(".start")) presentations.push({ kind: "staging", id: id.slice(0, -6) });
  }
  if (presentations.length) routePresentations.set(route.id, presentations);

  if (!route.staging && !route.introductionStaging) continue;
  stagedRouteCount++;

  const seen = new Set();
  for (const source of sourceLines) {
    if (!/\s#voice:/.test(source)) continue;
    // The canonical Yarn emitter appends metadata after the character line.
    // Preserve [br/] and blank subtitles (e.g. exertion sounds) for the
    // existing ScriptEventDialoguePresenter, which renders both formats.
    const line = source.match(/^([^:]+:.*?)\s+#voice:([A-Z0-9]+)\s+#speaker:([A-Z0-9_]{4})(?:\s+#lip:(srf1:[A-Za-z0-9+/=]+))?$/);
    if (!line) throw new Error(`Malformed voiced Yarn line in ${route.id}: ${source}`);
    const [, text, voiceId, speaker, lip] = line;
    const metadata = [`speaker:${speaker}`, `voice:${voiceId}`, ...(lip ? [`lip:${lip}`] : [])];
    const previous = lines.get(voiceId);
    if (previous && (previous.text !== text || previous.metadata.join("\n") !== metadata.join("\n"))) {
      throw new Error(`Conflicting ${voiceId} presentation in ${lineOwners.get(voiceId)} and ${route.id}`);
    }
    lines.set(voiceId, { text, metadata });
    lineOwners.set(voiceId, route.id);
    seen.add(voiceId);
  }

  for (const voiceId of [
    ...route.voiceIds,
    ...(route.leadInVoiceIds || []),
    ...(route.postCombatChallenge?.voiceIds || []),
    ...(route.victoryChoices || []).flatMap(choice => choice.voiceIds),
  ]) {
    if (!seen.has(voiceId)) throw new Error(`Generated Yarn for ${route.id} is missing ${voiceId}; regenerate it first`);
  }
}

function writeReviewMap(filename, entries) {
  const output = path.join(root, "play/cutscenes", filename);
  // Keep one stable row per voice or route while preserving the order of each
  // route's presentation references.
  const records = Array.from(entries.keys()).sort().map(id => `  ${JSON.stringify(id)}: ${JSON.stringify(entries.get(id))}`);
  const contents = `{\n${records.join(",\n")}\n}\n`;
  if (args[0] === "--check") {
    if (readFileSync(output, "utf8") !== contents) throw new Error(`${filename} is stale`);
  } else {
    writeFileSync(output, contents);
  }
}

writeReviewMap("story-cutscene-review-lines.generated.json", lines);
writeReviewMap("story-cutscene-review-routes.generated.json", routePresentations);
console.log(`Story cutscene review: ${lines.size} lines from ${stagedRouteCount} official staging routes, ${routePresentations.size} ordered routes`);

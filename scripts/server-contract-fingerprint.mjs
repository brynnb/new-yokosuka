import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { MULTIPLAYER_PROTOCOL_VERSION } from "../src/multiplayer/MultiplayerClient.js";
import { REQUIRED_WELCOME_CHARACTER_FIELDS } from "../src/multiplayer/ServerContract.js";
import { storyCombatContract } from "../src/StoryCombatContract.js";
import { clientRoot as defaultClientRoot, resolveServerRepo } from "./server-repo.mjs";

function normalizeValue(value, stripSet) {
  if (Array.isArray(value)) {
    return value.map(entry => normalizeValue(entry, stripSet));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (stripSet && stripSet.has(key)) continue;
      out[key] = normalizeValue(value[key], stripSet);
    }
    return out;
  }
  return value;
}

export function canonicalJsonHash(value, stripKeys = []) {
  const stripSet = stripKeys.length > 0 ? new Set(stripKeys) : null;
  const canonical = JSON.stringify(normalizeValue(value, stripSet));
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

function readJson(root, relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

export const SHARED_CONTRACT_SPECS = Object.freeze([
  { name: "vehicle-spawns", clientPath: "src/data/vehicle-spawns.json" },
  {
    name: "shenmue2-exploration-worlds",
    clientPath: "play/data/shenmue2-exploration-worlds.json",
    transform: data => data.worlds.map(world => world.id).sort(),
  },
  { name: "server-command-registry", clientPath: "play/data/server-command-registry.json" },
  { name: "story-time-transitions", clientPath: "play/data/story-time-transitions.json" },
  { name: "story-destinations", clientPath: "play/data/story-destinations.json" },
  { name: "story-regions", clientPath: "play/data/story-regions.json" },
  { name: "story-actor-presence", clientPath: "play/data/story-actor-presence.json" },
  { name: "story-challenges", clientPath: "play/data/story-challenges.json" },
  {
    name: "story-combat",
    clientPath: "play/data/story-combat.json",
    transform: data => storyCombatContract(data),
  },
  { name: "forklift-race-course", clientPath: "src/data/forklift-race-course.json" },
  { name: "story-navigation", clientPath: "play/data/story-navigation.json" },
  { name: "story-driving", clientPath: "play/data/story-driving.json" },
  {
    name: "timed-transition-access",
    clientPath: "play/data/timed-transition-access.json",
    stripKeys: ["generatedFrom"],
  },
  {
    name: "vending-machines",
    clientPath: "play/data/vending-machines.json",
    stripKeys: ["source"],
  },
]);

export function computeClientContract(root = defaultClientRoot) {
  const contractHashes = {};
  for (const spec of SHARED_CONTRACT_SPECS) {
    let data = readJson(root, spec.clientPath);
    if (typeof spec.transform === "function") {
      data = spec.transform(data);
    }
    contractHashes[spec.name] = canonicalJsonHash(data, spec.stripKeys || []);
  }
  return {
    protocolVersion: MULTIPLAYER_PROTOCOL_VERSION,
    requiredCharacterFields: [...REQUIRED_WELCOME_CHARACTER_FIELDS],
    contractHashes,
  };
}

export function readLocalServerRepoState({
  environment = process.env,
  projectRoot = defaultClientRoot,
} = {}) {
  let serverRoot;
  try {
    serverRoot = resolveServerRepo({ environment, projectRoot });
  } catch {
    return null;
  }
  const git = (args) => {
    const res = spawnSync("git", args, { cwd: serverRoot, encoding: "utf8" });
    if (res.status !== 0) return "";
    return (res.stdout || "").trim();
  };
  const headRevision = git(["rev-parse", "HEAD"]);
  if (!headRevision) return null;
  const codeRevision = git(["log", "-1", "--format=%H", "--", "cmd/", "internal/", "go.mod", "go.sum"]) || headRevision;
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  const dirtyStatus = git(["status", "--porcelain", "--", "cmd/", "internal/", "go.mod", "go.sum"]);
  return {
    serverRoot,
    branch,
    headRevision,
    codeRevision,
    hasDirtyGoFiles: dirtyStatus.length > 0,
  };
}

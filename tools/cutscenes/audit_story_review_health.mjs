#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = process.cwd();
const authoredData = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, "play/data/authored-story-scenes.json"), "utf8"),
);
const scheduledMotions = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, "play/data/scheduled-actor-motions.json"), "utf8"),
);
const motionNamesByBank = new Map();
for (const state of scheduledMotions.states || []) {
  const bank = state.bank || state.motionBank;
  const name = state.name || state.motionName;
  if (!bank || !name) continue;
  if (!motionNamesByBank.has(bank)) motionNamesByBank.set(bank, new Set());
  motionNamesByBank.get(bank).add(name);
}

function walkManifests(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkManifests(full, out);
    else if (entry.name === "manifest.json") out.push(full);
  }
  return out;
}

function assetExists(relPath) {
  if (!relPath) return false;
  const cleaned = relPath.replace(/^\/+/, "");
  return fs.existsSync(path.join(REPO_ROOT, cleaned))
    || fs.existsSync(path.join(REPO_ROOT, "public", cleaned));
}

const issues = [];
const manifestFiles = walkManifests(path.join(REPO_ROOT, "play/assets"));
let totalActivities = 0;

for (const manifestFile of manifestFiles) {
  const rel = path.relative(REPO_ROOT, manifestFile);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  } catch (err) {
    issues.push({ id: rel, kind: "manifest", issue: `Invalid JSON: ${err.message}` });
    continue;
  }
  const activities = Array.isArray(manifest.activities) ? manifest.activities : [];
  totalActivities += activities.length;
  for (const act of activities) {
    const dir = path.dirname(manifestFile);
    for (const key of ["aseqFile", "authFile", "motionFile", "audioManifest"]) {
      if (act[key]) {
        const candidate = path.isAbsolute(act[key]) ? act[key] : path.join(dir, act[key]);
        if (!fs.existsSync(candidate) && !assetExists(act[key])) {
          issues.push({ id: `${rel}:${act.activityId || act.id}`, kind: "manifest", issue: `Missing ${key}: ${act[key]}` });
        }
      }
    }
  }
}

for (const scene of authoredData.scenes || []) {
  const seenTags = new Set();
  for (const actor of scene.actors || []) {
    if (!actor.tag) {
      issues.push({ id: scene.id, kind: "authored", issue: "Actor missing tag" });
    } else if (seenTags.has(actor.tag)) {
      issues.push({ id: scene.id, kind: "authored", issue: `Duplicate actor tag ${actor.tag}` });
    } else {
      seenTags.add(actor.tag);
    }
    if (actor.motion?.bank === "mobj") {
      const mobjSet = motionNamesByBank.get("mobj");
      if (mobjSet && !mobjSet.has(actor.motion.name)) {
        issues.push({
          id: scene.id,
          kind: "authored",
          issue: `Unindexed mobj motion ${actor.motion.name} on ${actor.tag}`,
        });
      }
    }
  }
  for (const def of scene.actorDefinitions || []) {
    if (def.assetPath && !assetExists(def.assetPath)) {
      issues.push({ id: scene.id, kind: "authored", issue: `Missing actor model: ${def.assetPath}` });
    }
    if (def.textureAssetPath && !assetExists(def.textureAssetPath)) {
      issues.push({ id: scene.id, kind: "authored", issue: `Missing actor texture: ${def.textureAssetPath}` });
    }
  }
  for (const [objTag, obj] of Object.entries(scene.sceneObjects || {})) {
    if (obj.assetPath && !assetExists(obj.assetPath)) {
      issues.push({ id: scene.id, kind: "authored", issue: `Missing sceneObject ${objTag}: ${obj.assetPath}` });
    }
  }
  for (const cue of scene.soundCues || []) {
    if (cue.asset && !assetExists(cue.asset)) {
      issues.push({ id: scene.id, kind: "authored", issue: `Missing soundCue asset: ${cue.asset}` });
    }
  }
}

console.log(JSON.stringify({
  manifestCount: manifestFiles.length,
  totalActivities,
  authoredSceneCount: (authoredData.scenes || []).length,
  issueCount: issues.length,
  issues: issues.slice(0, 30),
}, null, 2));
if (issues.length > 0) process.exitCode = 1;

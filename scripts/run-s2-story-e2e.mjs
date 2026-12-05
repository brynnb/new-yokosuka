#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { nextAvailablePort } from "./dev-port-selection.mjs";
import { prepareDevYarnCompiler } from "./dev-yarn-compiler.mjs";

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const serverRepoRoot = resolve(
  process.env.NEW_YOKOSUKA_S2_SERVER_REPO || "/home/brynn/Code/new-yokosuka-server-shenmue2",
);
const serverBinary = resolve(
  process.env.NEW_YOKOSUKA_S2_SERVER_BINARY || join(serverRepoRoot, ".build", "new-yokosuka-server"),
);
const scriptImportBinary = resolve(
  process.env.NEW_YOKOSUKA_S2_SCRIPT_IMPORT_BINARY || join(serverRepoRoot, ".build", "script-import"),
);

const SEED_YEN = 22836;
const SEED_HKD_CHECKPOINT = 562; // 600 initial - 38 Come Over Guest House room rent
const SEED_STORY_TIME_MS = Date.UTC(1986, 11, 28, 10, 0, 0);
const SEED_KOWLOON_STORY_TIME_MS = Date.UTC(1987, 1, 24, 10, 0, 0);
const SEED_GUILIN_STORY_TIME_MS = Date.UTC(1987, 1, 25, 10, 0, 0);
const SEED_VOYAGE_POS = [0.7419610619543935, 6.277686675037195, 31.292083740234375];
const SEED_CHARACTER_NAME = "Kenji Sato";

const S1_DEPARTURE_FLAGS = [
  "story.s1.departure.completed",
  "story.s1.chen-introduction-letter.completed",
  "story.s1.nozomi-amulet.completed",
  "notebook.s1.departure",
];

const S2_STAGES_1_TO_19_FLAGS = [
  ...S1_DEPARTURE_FLAGS,
  "story.s1.closing-credits.completed",
  "story.s2.opening.completed",
  "notebook.s2.hong-kong-arrival",
  "story.s2.bag-theft.completed",
  "notebook.s2.bag-theft",
  "story.s2.bag-recovered.completed",
  "notebook.s2.bag-recovered",
  "story.s2.guest-house-night.completed",
  "notebook.s2.guest-house-night",
  "story.s2.yan-tin.completed",
  "notebook.s2.yan-tin",
  "story.s2.man-mo-temple.completed",
  "notebook.s2.man-mo-temple",
  "story.s2.da-yuan.completed",
  "notebook.s2.da-yuan",
  "story.s2.wude-jianmin.completed",
  "notebook.s2.wude-jianmin",
  "story.s2.wude-zhangyu.completed",
  "notebook.s2.wude-zhangyu",
  "story.s2.wude-zhoushan.completed",
  "notebook.s2.wude-zhoushan",
  "story.s2.wude-guixiang.completed",
  "notebook.s2.wude-guixiang",
  "story.s2.man-mo-chores.completed",
  "notebook.s2.man-mo-chores",
  "story.s2.da-yuan-ending.completed",
  "notebook.s2.da-yuan-ending",
  "story.s2.chawan-sign.completed",
  "notebook.s2.chawan-sign",
  "story.s2.airing-books.completed",
  "notebook.s2.airing-books",
  "story.s2.man-mo-bistro.completed",
  "notebook.s2.man-mo-bistro",
  "story.s2.beverly-hills-wharf.completed",
  "notebook.s2.beverly-hills-wharf",
  "story.s2.ren-of-the-heavens.completed",
  "notebook.s2.ren-of-the-heavens",
];

const FALLBACK_S2_STAGES_20_TO_24_FLAGS = [
  "story.s2.kowloon-arrival.completed",
  "notebook.s2.kowloon-arrival",
  "story.s2.rens-hideout.completed",
  "notebook.s2.rens-hideout",
  "story.s2.yuans-room.completed",
  "notebook.s2.yuans-room",
  "story.s2.yuanda-zhu.completed",
  "notebook.s2.yuanda-zhu",
  "story.s2.yellow-head-rooftop.completed",
  "notebook.s2.yellow-head-rooftop",
];

function runSync(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: options.capture ? "pipe" : "inherit",
    cwd: options.cwd,
    env: options.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) {
    const detail = String(result.stderr || result.stdout || "").trim();
    throw new Error(
      `${command} ${args.join(" ")} failed (exit ${result.status})`
      + (detail ? `: ${detail}` : ""),
    );
  }
  return result;
}

function postgresBinDirectory(env) {
  if (env.POSTGRES_BIN) return resolve(env.POSTGRES_BIN);
  const result = runSync("pg_config", ["--bindir"], {
    allowFailure: true,
    capture: true,
  });
  if (result.status === 0 && result.stdout.trim()) {
    return result.stdout.trim();
  }
  throw new Error(
    "PostgreSQL tools (initdb/pg_ctl/psql) were not found. Install PostgreSQL or set POSTGRES_BIN.",
  );
}

function pgExecutable(binDir, name) {
  return join(binDir, process.platform === "win32" ? `${name}.exe` : name);
}

async function waitForHttpOk(url, { timeoutMs = 60_000, label = url, child = null } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    if (child && (child.exitCode !== null || child.signalCode !== null)) {
      throw new Error(`${label} exited prematurely (code=${child.exitCode}, signal=${child.signalCode})`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return response;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error?.message || String(error);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${label} (${lastError || "no response"})`);
}

function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolveStop) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveStop();
    };
    child.once("exit", finish);
    try {
      if (process.platform === "win32") child.kill("SIGTERM");
      else process.kill(-child.pid, "SIGTERM");
    } catch (error) {
      if (error?.code === "ESRCH") {
        finish();
        return;
      }
    }
    const timer = setTimeout(() => {
      try {
        if (process.platform === "win32") child.kill("SIGKILL");
        else process.kill(-child.pid, "SIGKILL");
      } catch {}
      finish();
    }, 3000);
    timer.unref();
  });
}

function extractCookieHeader(response) {
  const raw = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  return raw.map((entry) => entry.split(";")[0]).filter(Boolean).join("; ");
}

function extractSpawnFromEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const candidate = entry.spawn || entry.defaultSpawn || entry.position || entry;
  let x;
  let y;
  let z;
  if (Array.isArray(candidate) && candidate.length >= 3) {
    [x, y, z] = candidate;
  } else if (candidate && typeof candidate === "object") {
    ({ x, y, z } = candidate);
  }
  if (![x, y, z].every((value) => typeof value === "number" && Number.isFinite(value))) {
    return null;
  }
  const rawYaw = entry.yaw ?? entry.spawnYaw ?? candidate?.yaw ?? 0;
  const yaw = typeof rawYaw === "number" && Number.isFinite(rawYaw) ? rawYaw : 0;
  return { pos: [x, y, z], yaw };
}

function resolveWorldSpawn(worldId) {
  const travelPath = join(serverRepoRoot, "internal", "scriptcontent", "story_travel.v1.json");
  if (existsSync(travelPath)) {
    try {
      const parsed = JSON.parse(readFileSync(travelPath, "utf8"));
      const entries = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.destinations)
          ? parsed.destinations
          : Array.isArray(parsed?.items)
            ? parsed.items
            : Object.values(parsed?.destinations || parsed || {});
      for (const entry of entries) {
        const entryWorldId = entry?.worldId || entry?.world_id || entry?.world;
        if (entryWorldId !== worldId) continue;
        const spawn = extractSpawnFromEntry(entry);
        if (spawn) return spawn;
      }
    } catch {}
  }

  const explorationPath = join(projectRoot, "play", "data", "shenmue2-exploration-worlds.json");
  if (existsSync(explorationPath)) {
    try {
      const parsed = JSON.parse(readFileSync(explorationPath, "utf8"));
      const direct = parsed && !Array.isArray(parsed) ? parsed[worldId] : null;
      const directSpawn = extractSpawnFromEntry(direct);
      if (directSpawn) return directSpawn;

      const entries = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.worlds)
          ? parsed.worlds
          : Object.values(parsed?.worlds || parsed || {});
      for (const entry of entries) {
        const entryWorldId = entry?.id || entry?.worldId || entry?.world_id;
        if (entryWorldId !== worldId) continue;
        const spawn = extractSpawnFromEntry(entry);
        if (spawn) return spawn;
      }
    } catch {}
  }

  return { pos: [0, 0, 0], yaw: 0 };
}

function resolveKowloonStageFlags() {
  const storyGoPath = join(serverRepoRoot, "internal", "officialscript", "shenmue2_story.go");
  if (!existsSync(storyGoPath)) {
    return FALLBACK_S2_STAGES_20_TO_24_FLAGS;
  }
  try {
    const source = readFileSync(storyGoPath, "utf8");
    const uniqueMatches = (pattern) => {
      const seen = new Set();
      const ordered = [];
      for (const match of source.matchAll(pattern)) {
        const flag = match[1];
        if (!seen.has(flag)) {
          seen.add(flag);
          ordered.push(flag);
        }
      }
      return ordered;
    };

    const storyFlags = uniqueMatches(/\b(story\.s2\.[a-z0-9-]+\.completed)\b/g);
    const notebookFlags = uniqueMatches(/\b(notebook\.s2\.[a-z0-9-]+)\b/g);
    const stage19StoryIdx = storyFlags.indexOf("story.s2.ren-of-the-heavens.completed");
    if (stage19StoryIdx < 0) {
      return FALLBACK_S2_STAGES_20_TO_24_FLAGS;
    }

    const kowloonStoryFlags = storyFlags.slice(stage19StoryIdx + 1, stage19StoryIdx + 6);
    if (kowloonStoryFlags.length < 5) {
      return FALLBACK_S2_STAGES_20_TO_24_FLAGS;
    }

    const stage19NotebookIdx = notebookFlags.indexOf("notebook.s2.ren-of-the-heavens");
    const kowloonNotebookFlags = stage19NotebookIdx >= 0
      ? notebookFlags.slice(stage19NotebookIdx + 1, stage19NotebookIdx + 6)
      : [];

    return [...kowloonStoryFlags, ...kowloonNotebookFlags];
  } catch {
    return FALLBACK_S2_STAGES_20_TO_24_FLAGS;
  }
}

function resolveCheckpointConfig(rawCheckpoint) {
  const checkpoint = String(rawCheckpoint || "voyage").trim().toLowerCase();
  if (checkpoint === "voyage") {
    return {
      name: "voyage",
      worldId: "s1-voyage",
      pos: SEED_VOYAGE_POS,
      yaw: 0,
      yen: SEED_YEN,
      hkd: 0,
      storyTimeMs: SEED_STORY_TIME_MS,
      flags: S1_DEPARTURE_FLAGS,
      requiredFlag: "story.s1.departure.completed",
    };
  }
  if (checkpoint === "kowloon") {
    const spawn = resolveWorldSpawn("s2d3q100");
    return {
      name: "kowloon",
      worldId: "s2d3q100",
      pos: spawn.pos,
      yaw: spawn.yaw,
      yen: SEED_YEN,
      hkd: SEED_HKD_CHECKPOINT,
      storyTimeMs: SEED_KOWLOON_STORY_TIME_MS,
      flags: S2_STAGES_1_TO_19_FLAGS,
      requiredFlag: "story.s2.ren-of-the-heavens.completed",
    };
  }
  if (checkpoint === "guilin") {
    const spawn = resolveWorldSpawn("s2d4krh1");
    const kowloonFlags = resolveKowloonStageFlags();
    const kowloonStoryFlags = kowloonFlags.filter((flag) => flag.startsWith("story.s2."));
    const flags = Array.from(new Set([...S2_STAGES_1_TO_19_FLAGS, ...kowloonFlags]));
    return {
      name: "guilin",
      worldId: "s2d4krh1",
      pos: spawn.pos,
      yaw: spawn.yaw,
      yen: SEED_YEN,
      hkd: SEED_HKD_CHECKPOINT,
      storyTimeMs: SEED_GUILIN_STORY_TIME_MS,
      flags,
      requiredFlag: kowloonStoryFlags[kowloonStoryFlags.length - 1] || "story.s2.ren-of-the-heavens.completed",
    };
  }
  throw new Error(
    `Unsupported NEW_YOKOSUKA_S2_E2E_CHECKPOINT="${rawCheckpoint}". Expected one of: voyage, kowloon, guilin.`,
  );
}

async function seedCheckpointCharacter({ checkpointConfig, serverBaseUrl, psqlPath, pgPort, dbName }) {
  const guestToken = `s2-story-e2e-${randomUUID()}`;

  const authRes = await fetch(`${serverBaseUrl}/api/auth/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guestToken }),
  });
  if (!authRes.ok) {
    throw new Error(`POST /api/auth/guest failed: ${authRes.status} ${await authRes.text()}`);
  }
  const cookie = extractCookieHeader(authRes);
  if (!cookie) throw new Error("Guest auth did not return a session cookie");

  const createRes = await fetch(`${serverBaseUrl}/api/characters`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ name: SEED_CHARACTER_NAME, avatarId: "ryo" }),
  });
  if (!createRes.ok) {
    throw new Error(`POST /api/characters failed: ${createRes.status} ${await createRes.text()}`);
  }
  const character = await createRes.json();

  const openingRes = await fetch(`${serverBaseUrl}/api/characters/${character.id}/opening-complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ revision: 0 }),
  });
  if (!openingRes.ok) {
    throw new Error(`POST /api/characters/${character.id}/opening-complete failed: ${openingRes.status} ${await openingRes.text()}`);
  }

  const uniqueFlags = Array.from(new Set(checkpointConfig.flags));
  const flagValuesSql = uniqueFlags
    .map((key) => `(${character.id}, '${key.replace(/'/g, "''")}', true)`)
    .join(",\n      ");

  const sql = `
    BEGIN;
    UPDATE characters
       SET play_mode = 'story',
           opening_completed = true,
           world_id = '${checkpointConfig.worldId.replace(/'/g, "''")}',
           x = ${checkpointConfig.pos[0]},
           y = ${checkpointConfig.pos[1]},
           z = ${checkpointConfig.pos[2]},
           yaw = ${checkpointConfig.yaw},
           yen = ${checkpointConfig.yen},
           hkd = ${checkpointConfig.hkd},
           story_time_ms = ${checkpointConfig.storyTimeMs},
           updated_at = now()
     WHERE id = ${character.id};

    INSERT INTO character_story_flags (character_id, key, value)
    VALUES
      ${flagValuesSql}
    ON CONFLICT (character_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

    INSERT INTO character_inventory (character_id, item_key, quantity)
    VALUES
      (${character.id}, 'letter_of_introduction', 1),
      (${character.id}, 'nozomi_amulet', 1)
    ON CONFLICT (character_id, item_key) DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = now();
    COMMIT;
  `;

  runSync(psqlPath, [
    "--host", "127.0.0.1",
    "--port", String(pgPort),
    "--username", "postgres",
    "--dbname", dbName,
    "--set", "ON_ERROR_STOP=1",
    "--command", sql,
  ], { capture: true });

  const stateRes = await fetch(`${serverBaseUrl}/api/characters/${character.id}/state`, {
    headers: { Cookie: cookie },
  });
  if (!stateRes.ok) {
    throw new Error(`GET /api/characters/${character.id}/state failed: ${stateRes.status} ${await stateRes.text()}`);
  }
  const state = await stateRes.json();
  if (
    state.character?.worldId !== checkpointConfig.worldId
    || state.character?.storyFlags?.[checkpointConfig.requiredFlag] !== true
    || state.character?.yen !== checkpointConfig.yen
    || state.character?.hkd !== checkpointConfig.hkd
  ) {
    throw new Error(`Seeded character state verification failed: ${JSON.stringify(state.character)}`);
  }

  return { guestToken, character: state.character };
}

async function main() {
  if (!existsSync(serverBinary)) {
    throw new Error(
      `Missing Shenmue II server binary at ${serverBinary}. Build it first in ${serverRepoRoot}.`,
    );
  }

  const checkpointConfig = resolveCheckpointConfig(process.env.NEW_YOKOSUKA_S2_E2E_CHECKPOINT);
  const rawArgs = process.argv.slice(2);
  let fastForward = /^(1|true|yes)$/i.test(String(process.env.NEW_YOKOSUKA_S2_E2E_FAST_FORWARD || "").trim());
  const extraPlaywrightArgs = [];
  for (const arg of rawArgs) {
    if (arg === "--fast-forward" || arg === "--fast") {
      fastForward = true;
      continue;
    }
    extraPlaywrightArgs.push(arg);
  }
  if (fastForward) {
    console.log("[s2-e2e] Fast-forward enabled: skipping cutscene dwell and screenshots while exercising all 27 stages and interactive gameplay.");
  }
  const pgBinDir = postgresBinDirectory(process.env);
  const initdbPath = pgExecutable(pgBinDir, "initdb");
  const pgCtlPath = pgExecutable(pgBinDir, "pg_ctl");
  const createdbPath = pgExecutable(pgBinDir, "createdb");
  const psqlPath = pgExecutable(pgBinDir, "psql");

  const tempRoot = mkdtempSync(join(tmpdir(), "ny-s2-story-e2e-"));
  const pgDataDir = join(tempRoot, "pgdata");
  const pgSocketDir = join(tempRoot, "pgsocket");
  const pgLogPath = join(tempRoot, "postgres.log");
  const dbName = "new_yokosuka_s2_e2e";
  mkdirSync(pgSocketDir, { recursive: true });

  let pgStarted = false;
  let serverChild = null;
  let viteChild = null;
  let testChild = null;

  const cleanup = async () => {
    await stopChild(testChild);
    await stopChild(viteChild);
    await stopChild(serverChild);
    if (pgStarted) {
      pgStarted = false;
      runSync(pgCtlPath, [
        "--pgdata", pgDataDir,
        "stop",
        "--mode", "fast",
        "--wait",
      ], { allowFailure: true, capture: true });
    }
    try {
      rmSync(tempRoot, { recursive: true, force: true });
    } catch {}
  };

  let interrupted = false;
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, async () => {
      if (interrupted) return;
      interrupted = true;
      console.error(`\n[s2-e2e] Received ${signal}, tearing down isolated environment...`);
      await cleanup();
      process.exit(signal === "SIGINT" ? 130 : 143);
    });
  }

  try {
    const pgPort = await nextAvailablePort(55632);
    const serverPort = await nextAvailablePort(18080);
    const vitePort = await nextAvailablePort(15175);

    console.log(`[s2-e2e] Initializing isolated PostgreSQL on 127.0.0.1:${pgPort}`);
    runSync(initdbPath, [
      "--pgdata", pgDataDir,
      "--username", "postgres",
      "--auth", "trust",
      "--no-locale",
      "--encoding", "UTF8",
    ], { capture: true });

    runSync(pgCtlPath, [
      "--pgdata", pgDataDir,
      "--log", pgLogPath,
      "--options", `-p ${pgPort} -h 127.0.0.1 -k ${pgSocketDir}`,
      "start",
      "--wait",
    ], { capture: true });
    pgStarted = true;

    runSync(createdbPath, [
      "--host", "127.0.0.1",
      "--port", String(pgPort),
      "--username", "postgres",
      dbName,
    ], { capture: true });

    const databaseUrl = `postgresql://postgres@127.0.0.1:${pgPort}/${dbName}?sslmode=disable`;
    const allowedOrigins = [
      `http://127.0.0.1:${vitePort}`,
      `http://localhost:${vitePort}`,
    ].join(",");

    const env = {
      ...process.env,
      DATABASE_URL: databaseUrl,
      HTTP_ADDR: `127.0.0.1:${serverPort}`,
      NEW_YOKOSUKA_DEV_SERVER_PORT: String(serverPort),
      ALLOWED_ORIGINS: allowedOrigins,
      COOKIE_SECURE: "false",
      ACTIVITY_LOG_PATH: join(tempRoot, "activity.jsonl"),
    };

    const yarnCompiler = prepareDevYarnCompiler({
      environment: env,
      projectRoot: serverRepoRoot,
    });
    if (!yarnCompiler.configured) {
      throw new Error("Yarn compiler is required to import official scripts for Shenmue II story E2E.");
    }

    if (existsSync(scriptImportBinary)) {
      console.log(`[s2-e2e] Importing official Yarn scripts into isolated PostgreSQL via ${scriptImportBinary}`);
      runSync(scriptImportBinary, ["-builtin", "all"], {
        cwd: serverRepoRoot,
        env,
      });
    } else {
      console.log("[s2-e2e] Importing official Yarn scripts into isolated PostgreSQL via go run ./cmd/script-import");
      runSync("go", ["run", "./cmd/script-import", "-builtin", "all"], {
        cwd: serverRepoRoot,
        env,
      });
    }

    console.log(`[s2-e2e] Starting Go server (${serverBinary}) on 127.0.0.1:${serverPort}`);
    serverChild = spawn(serverBinary, [], {
      cwd: serverRepoRoot,
      env,
      detached: process.platform !== "win32",
      stdio: "inherit",
    });
    const serverBaseUrl = `http://127.0.0.1:${serverPort}`;
    await waitForHttpOk(`${serverBaseUrl}/healthz`, {
      timeoutMs: 60_000,
      label: "Go server /healthz",
      child: serverChild,
    });

    console.log(
      `[s2-e2e] Seeding test character at checkpoint=${checkpointConfig.name} (world=${checkpointConfig.worldId}, hkd=${checkpointConfig.hkd}, flags=${checkpointConfig.flags.length})`,
    );
    const seeded = await seedCheckpointCharacter({
      checkpointConfig,
      serverBaseUrl,
      psqlPath,
      pgPort,
      dbName,
    });
    console.log(
      `[s2-e2e] Seeded character id=${seeded.character.id} name=${seeded.character.name} checkpoint=${checkpointConfig.name} world=${seeded.character.worldId} yen=${seeded.character.yen} hkd=${seeded.character.hkd}`,
    );

    console.log(`[s2-e2e] Starting Vite dev server on 127.0.0.1:${vitePort} (proxying /api and /ws -> :${serverPort})`);
    viteChild = spawn(
      npmCommand,
      ["run", "dev", "--", "--host", "127.0.0.1", "--port", String(vitePort), "--strictPort"],
      {
        cwd: projectRoot,
        env,
        detached: process.platform !== "win32",
        stdio: "inherit",
      },
    );
    const viteBaseUrl = `http://127.0.0.1:${vitePort}`;
    await waitForHttpOk(`${viteBaseUrl}/play/`, {
      timeoutMs: 90_000,
      label: "Vite /play/",
      child: viteChild,
    });

    const testEnv = {
      ...env,
      E2E_APP_URL: viteBaseUrl,
      PLAYWRIGHT_SKIP_WEB_SERVER: "true",
      NEW_YOKOSUKA_S2_STORY_E2E: "true",
      NEW_YOKOSUKA_S2_E2E_CHECKPOINT: checkpointConfig.name,
      NEW_YOKOSUKA_S2_E2E_FAST_FORWARD: fastForward ? "true" : "false",
      NEW_YOKOSUKA_S2_GUEST_TOKEN: seeded.guestToken,
      NEW_YOKOSUKA_S2_CHARACTER_ID: String(seeded.character.id),
      NEW_YOKOSUKA_S2_CHARACTER_NAME: seeded.character.name,
    };

    const playwrightArgs = [
      "run",
      "test:e2e",
      "--",
      "tests/e2e/story-shenmue2.spec.js",
      ...extraPlaywrightArgs,
    ];
    console.log(`[s2-e2e] Running: ${npmCommand} ${playwrightArgs.join(" ")}`);
    const exitCode = await new Promise((resolveCode, rejectCode) => {
      testChild = spawn(npmCommand, playwrightArgs, {
        cwd: projectRoot,
        env: testEnv,
        detached: process.platform !== "win32",
        stdio: "inherit",
      });
      testChild.once("error", rejectCode);
      testChild.once("exit", (code, signal) => {
        resolveCode(code ?? (signal ? 1 : 0));
      });
    });

    process.exitCode = exitCode;
  } finally {
    await cleanup();
  }
}

main().catch((error) => {
  console.error("[s2-e2e] Fatal error:", error?.stack || error?.message || error);
  process.exitCode = 1;
});

import { runtimeAssetUrl } from "../../src/RuntimeAssets.js";
import { fetchAssetBuffer } from "../../src/AssetCache.js";
import { MotnLoader } from "../../src/MotnLoader.js";
import nativeEventMotionManifest from "../data/events/nativeEventMotions.generated.json" with {
  type: "json",
};

const MOTION_PATH = "/motion/MOTION.BIN";
const FIGHT_MOTION_PATH = "/motion/M_FGT1.BIN";
const CHAI_MOTION_PATH = "/motion/M_FGT4.BIN";
const SUPPLEMENTAL_PATHS = new Map([
  ["M_D000.MOTN", runtimeAssetUrl("play/assets/dobuita/M_D000.MOTN")],
  ["M_JOMO.MOTN", runtimeAssetUrl("play/assets/hazuki/M_JOMO.MOTN")],
  ["M_GACH.MOTN", runtimeAssetUrl("play/assets/dobuita/M_GACH.MOTN")],
  ["M_DJUC.MOTN", runtimeAssetUrl("play/assets/vending/M_DJUC.MOTN")],
  ["M_FREE.BIN", runtimeAssetUrl("play/assets/scheduled-actors/M_FREE.BIN")],
]);

export const PLAYER_COMBAT_CONFIG = Object.freeze({
  stance: "YKI_AKI_KAMAE1_LP",
  guard: "DMY_AKI_AKI_SEKKIN_GU_LP",
  guardBank: "global",
  locomotion: Object.freeze({
    combatAdvance: "YKI_AKI_KAMAE1_WALK_F",
    combatStrafeLeft: "YKI_AKI_KAMAE1_WALK_L",
    combatStrafeRight: "YKI_AKI_KAMAE1_WALK_R",
  }),
  reactions: Object.freeze({
    hit: "AKI_SMALL_DAMAGE_MID",
    hitTop: "AKI_SMALL_DAMAGE_TOP",
    hitHeavy: "YOROKE_MID40",
    hitBack: "AKI_SMALL_DAMAGE_BACK_MID",
    hitLeft: "AKI_SMALL_DAMAGE_SIDE_L_M",
    hitRight: "AKI_SMALL_DAMAGE_SIDE_R_M",
    guard: "AKI_AKI_GUARD_MID",
    guardHeavy: "AKI_AKI_GUARD_TOP",
    guardBreak: "AK_GU_HAZUSHI",
    missedThrow: "PG_NG_MIS_00",
    throwEscape: "AKI_AKI_NGS_HED_1_NK",
    throwEscapeAttacker: "YKI_AKI_NGR_HED_1_NK",
    knockdown: "YKI_AKI_DOWN_SID_L",
    getUp: "R_RISE_R_00",
    defeated: "YKI_AKI_DOWN_SID_L",
    defeatedIdle: "YKI_AKI_DOWN_SID_L_LP",
  }),
  reactionBanks: Object.freeze({
    hit: "global",
    hitTop: "global",
    hitHeavy: "global",
    hitBack: "global",
    hitLeft: "global",
    hitRight: "global",
    guard: "global",
    guardHeavy: "global",
    guardBreak: "global",
    missedThrow: "global",
    throwEscape: "global",
    throwEscapeAttacker: "global",
    knockdown: "global",
    getUp: "global",
    defeated: "global",
    defeatedIdle: "global",
  }),
});

// Playback and native event transactions are synchronous. Retain the compact
// source bytes, expanding only the sequences actually requested by playback.
// Do not parse all 1,500+ MOTION.BIN sequences into long-lived JS curves.
export class PlayerMotionBank {
  constructor(url, {fetchBuffer = fetchAssetBuffer, parse = MotnLoader.parse} = {}) {
    this.url = url;
    this.fetchBuffer = fetchBuffer;
    this.parse = parse;
    this.buffer = null;
    this.sequences = new Map();
    this.missingSequences = new Set();
  }

  async ensureLoaded(signal) {
    signal?.throwIfAborted();
    if (this.buffer) return;
    const buffer = await this.fetchBuffer(this.url, {signal});
    signal?.throwIfAborted();
    this.buffer = buffer;
  }

  hasSequence(name) {
    if (!this.buffer || !name) return false;
    if (this.sequences.has(name)) return true;
    if (this.missingSequences.has(name)) return false;
    const sequence = this.parse(this.buffer, {sequenceNames: [name]}).getSequence(name);
    if (!sequence) {
      this.missingSequences.add(name);
      return false;
    }
    this.sequences.set(name, sequence);
    return true;
  }

  getSequence(name) {
    if (!this.buffer) throw new Error(`Motion bank is not ready: ${this.url}`);
    if (!this.hasSequence(name)) {
      throw new Error(`Motion ${name} is missing from ${this.url}`);
    }
    return this.sequences.get(name);
  }
}

export function playerFeatureMotionPaths(world) {
  const paths = [];
  if (world?.vehicle === "forklift") paths.push(SUPPLEMENTAL_PATHS.get("M_FREE.BIN"));
  // Both free-roam practice and client-simulated Story fights use these streets;
  // motion availability does not activate exploration's local practice mode.
  if (world?.id === "mfbt") paths.push(FIGHT_MOTION_PATH);
  return paths;
}

export async function prefetchPlayerMotionLibrary(world, signal) {
  await Promise.all([
    MOTION_PATH,
    // Small interaction banks remain callable from synchronous native events
    // and network emotes across areas. Defer their decoding/baking, not their
    // availability. Combat and forklift banks have explicit world readiness.
    ...[...SUPPLEMENTAL_PATHS].filter(([name]) => name !== "M_FREE.BIN").map(([, url]) => url),
    ...playerFeatureMotionPaths(world),
  ].map(url => fetchAssetBuffer(url, {signal})));
}

export async function loadPlayerMotionLibrary({
  configureLocomotion,
  presentationMotionDefinitions,
  world = null,
}) {
  const motion = new PlayerMotionBank(MOTION_PATH);
  const fightMotion = new PlayerMotionBank(FIGHT_MOTION_PATH);
  const chaiMotion = new PlayerMotionBank(CHAI_MOTION_PATH);
  const ensureOptionalChaiMotion = async (signal) => {
    try {
      await chaiMotion.ensureLoaded(signal);
      // Reject non-MOTN responses (such as SPA HTML fallbacks returning HTTP 200)
      // so Chai cleanly falls back to M_FGT1.BIN if M_FGT4.BIN is not deployed.
      if (!chaiMotion.buffer || !chaiMotion.getSequence("CHAI_KAMAE_LP")?.valid) {
        chaiMotion.buffer = null;
        chaiMotion.sequences.clear();
      }
    } catch {
      chaiMotion.buffer = null;
      chaiMotion.sequences.clear();
      // M_FGT4.BIN is optional in environments without Disc 2/3 boss banks;
      // Chai gracefully falls back to M_FGT1.BIN sequences.
    }
  };
  const supplementalMotions = new Map([...SUPPLEMENTAL_PATHS].map(
    ([name, url]) => [name, new PlayerMotionBank(url)],
  ));
  const ensureWorld = async (target, signal) => {
    await Promise.all([
      ...(target?.id === "mfbt"
        ? [fightMotion.ensureLoaded(signal), ensureOptionalChaiMotion(signal)]
        : []),
      ...((target?.id === "arcade" || target?.id === "mend")
        ? [ensureOptionalChaiMotion(signal)]
        : []),
      ...(target?.vehicle === "forklift"
        ? [supplementalMotions.get("M_FREE.BIN").ensureLoaded(signal)] : []),
    ]);
  };
  await Promise.all([
    motion.ensureLoaded(),
    ...[...supplementalMotions].filter(([name]) => name !== "M_FREE.BIN")
      .map(([, bank]) => bank.ensureLoaded()),
    ensureWorld(world),
    configureLocomotion(),
  ]);
  const definitions = new Map();
  for (const definition of [...nativeEventMotionManifest.motions, ...presentationMotionDefinitions]) {
    const next = {name: definition.name, motionFile: definition.motionFile || null};
    const existing = definitions.get(definition.request);
    if (existing && (existing.name !== next.name || existing.motionFile !== next.motionFile)) {
      throw new Error(`scripted motion request ${definition.request} has conflicting sources`);
    }
    definitions.set(definition.request, next);
  }
  return {motion, fightMotion, chaiMotion, supplementalMotions,
    scriptedMotions: Object.fromEntries(definitions), ensureWorld};
}

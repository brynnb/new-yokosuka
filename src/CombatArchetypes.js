import {
  actionPhase,
  distanceAndFacing,
  strikeCanConnect,
} from "./MartialArtsCombat.js";

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function archetypeStrike({
  id,
  label,
  category = "hand",
  animation,
  duration,
  bank = "battle",
  fallbackAnimation = null,
  fallbackBank = null,
  startup = Math.max(5, Math.min(14, Math.round(duration * 0.28))),
  active = 3,
  damage = 6,
  guardStabilityDamage = null,
  knockback = null,
  range = category === "leg" ? 1.55 : 1.25,
  arcDegrees = 85,
  cleave = false,
  knockdown = false,
  hitStun = knockdown ? 24 : 13,
  guardStun = knockdown ? 7 : 5,
}) {
  const resolvedGuardDrain = guardStabilityDamage ?? (
    knockdown || damage >= 14 ? 32 : damage >= 9 ? 22 : 14
  );
  const resolvedKnockback = knockback ?? (
    knockdown ? 4.6 : damage >= 14 ? 3.2 : damage >= 9 ? 2.2 : 1.5
  );
  return Object.freeze({
    id,
    label,
    kind: "strike",
    category,
    animation,
    enemyAnimation: animation,
    bank,
    fallbackAnimation,
    fallbackBank,
    duration,
    enemyDuration: duration,
    startup,
    active,
    recovery: Math.max(1, duration - startup - active),
    damage,
    guardDamage: 0,
    guardStabilityDamage: resolvedGuardDrain,
    knockback: resolvedKnockback,
    range,
    arcDegrees,
    cleave,
    height: "mid",
    hitStun,
    guardStun,
    knockdown,
    archetypeMove: true,
  });
}

function archetypeThrow({
  id,
  label,
  animation,
  duration,
  victimAnimation,
  victimDuration,
  bank = "battle",
  fallbackAnimation = null,
  fallbackVictimAnimation = null,
  fallbackBank = null,
  escapeAttackerAnimation = null,
  escapeDefenderAnimation = null,
  escapeBank = bank,
  impactFrame = Math.max(14, Math.min(duration - 4, Math.round(duration * 0.55))),
  damage = 11,
  range = 1.05,
}) {
  return Object.freeze({
    id,
    label,
    kind: "throw",
    category: "throw",
    animation,
    enemyAnimation: animation,
    bank,
    fallbackAnimation,
    fallbackVictimAnimation,
    fallbackBank,
    duration,
    enemyDuration: duration,
    victimAnimation,
    enemyVictimAnimation: victimAnimation,
    victimDuration,
    enemyVictimDuration: victimDuration,
    escapeAttackerAnimation,
    escapeDefenderAnimation,
    escapeBank,
    synchronizedVictim: true,
    startup: impactFrame,
    active: 2,
    recovery: Math.max(1, duration - impactFrame - 2),
    damage,
    guardDamage: 0,
    guardStabilityDamage: 0,
    knockback: 4.5,
    range,
    arcDegrees: 70,
    cleave: false,
    height: "mid",
    hitStun: victimDuration,
    guardStun: 0,
    knockdown: true,
    archetypeMove: true,
  });
}

// Verified complete=true fighting sequences extracted from M_FGT1.BIN,
// MOTION.BIN, and optional M_FGT4.BIN (Chai).
export const COMBAT_ARCHETYPE_MOVES = Object.freeze({
  // K1 Standard Brawler (EN_COMM1 / EN_TIME1 / EN_ZAKO1)
  k1Jab: archetypeStrike({
    id: "k1Jab",
    label: "Brawler Jab",
    animation: "YKI_K1_WOLF_PU_01_01_VF3",
    duration: 27,
    startup: 6,
    active: 3,
    damage: 5,
  }),
  k1Cross: archetypeStrike({
    id: "k1Cross",
    label: "Brawler Cross",
    animation: "YKI_K1_WOLF_PU_03_01_VF3",
    duration: 24,
    startup: 6,
    active: 3,
    damage: 7,
  }),
  k1Hook: archetypeStrike({
    id: "k1Hook",
    label: "Brawler Hook",
    animation: "YKI_K1_WOLF_PU_09_WA",
    duration: 31,
    startup: 8,
    active: 3,
    damage: 9,
    arcDegrees: 130,
    cleave: true,
  }),
  k1Kick: archetypeStrike({
    id: "k1Kick",
    label: "Brawler Kick",
    category: "leg",
    animation: "YKI_K1_KICK_00",
    duration: 33,
    startup: 8,
    active: 3,
    damage: 8,
  }),
  k1YakuzaKick: archetypeStrike({
    id: "k1YakuzaKick",
    label: "Street Kick",
    category: "leg",
    animation: "YKI_AKI_K1_KICK_YAKUZA_MID",
    duration: 38,
    startup: 10,
    active: 4,
    damage: 10,
    arcDegrees: 145,
    cleave: true,
  }),
  k1LowKick: archetypeStrike({
    id: "k1LowKick",
    label: "Low Street Kick",
    category: "leg",
    animation: "YKI_K1_WOLF_TA_KI_LOW_03_01",
    duration: 34,
    startup: 8,
    active: 3,
    damage: 7,
  }),
  enemyRunPunch: archetypeStrike({
    id: "enemyRunPunch",
    label: "Charging Punch",
    animation: "YKI_AKI_RUN_PUNCH",
    bank: "global",
    duration: 35,
    startup: 9,
    active: 4,
    damage: 10,
    range: 1.5,
  }),

  // K2 Kickboxer (EN_TIME2 / EN_ZAKO2)
  k2Jab: archetypeStrike({
    id: "k2Jab",
    label: "Kickboxer Jab",
    animation: "YKI_AKI_K2_PNC_JUB",
    duration: 24,
    startup: 5,
    active: 3,
    damage: 5,
  }),
  k2Hook: archetypeStrike({
    id: "k2Hook",
    label: "Kickboxer Hook",
    animation: "YKI_AKI_K2_PNC_FUK",
    duration: 33,
    startup: 8,
    active: 3,
    damage: 8,
    arcDegrees: 135,
    cleave: true,
  }),
  k2Chop: archetypeStrike({
    id: "k2Chop",
    label: "Spinning Chop",
    animation: "YKI_AKI_K2_CHOP",
    duration: 31,
    startup: 8,
    active: 3,
    damage: 8,
    arcDegrees: 140,
    cleave: true,
  }),
  k2LowKick: archetypeStrike({
    id: "k2LowKick",
    label: "Low Roundhouse",
    category: "leg",
    animation: "YKI_AKI_K2_KICK_LOW",
    duration: 32,
    startup: 8,
    active: 3,
    damage: 8,
    arcDegrees: 135,
    cleave: true,
  }),
  k2SideKick: archetypeStrike({
    id: "k2SideKick",
    label: "Thrust Side Kick",
    category: "leg",
    animation: "YKI_AKI_K2_KICK_SID",
    duration: 32,
    startup: 8,
    active: 4,
    damage: 10,
    knockback: 3.4,
  }),
  k2Sobat: archetypeStrike({
    id: "k2Sobat",
    label: "Spinning Sobat",
    category: "leg",
    animation: "YKI_AKI_K3_SOBAT_MID",
    duration: 31,
    startup: 9,
    active: 4,
    damage: 11,
    arcDegrees: 160,
    cleave: true,
  }),
  k2DragonKick: archetypeStrike({
    id: "k2DragonKick",
    label: "Flying Dragon Kick",
    category: "leg",
    animation: "YKI_AKI_RUN_KICK2_DRAGON",
    duration: 29,
    startup: 9,
    active: 4,
    damage: 13,
    range: 1.7,
    knockdown: true,
  }),

  // K3 Fast Boxer (EN_TIME3 / EN_ZAKO3)
  k3Jab1: archetypeStrike({
    id: "k3Jab1",
    label: "Lead Jab",
    animation: "YKI_AKI_SYADO1_JUB_TOP",
    duration: 23,
    startup: 5,
    active: 3,
    damage: 5,
  }),
  k3Jab2: archetypeStrike({
    id: "k3Jab2",
    label: "Snap Jab",
    animation: "YKI_AKI_SYADO2_JUB2_TOP",
    duration: 15,
    startup: 4,
    active: 2,
    damage: 5,
  }),
  k3Body: archetypeStrike({
    id: "k3Body",
    label: "Body Blow",
    animation: "YKI_AKI_SYADO3_BODY_MID",
    duration: 20,
    startup: 5,
    active: 3,
    damage: 7,
  }),
  k3Upper: archetypeStrike({
    id: "k3Upper",
    label: "Boxer Uppercut",
    animation: "YKI_AKI_SYADO4_UPC_TOP",
    duration: 30,
    startup: 8,
    active: 3,
    damage: 12,
    knockdown: true,
  }),
  k3Combo1: archetypeStrike({
    id: "k3Combo1",
    label: "Rapid Hook",
    animation: "YKI_K3_JAKKY_PU_01_VF3",
    duration: 26,
    startup: 6,
    active: 3,
    damage: 7,
  }),
  k3Combo2: archetypeStrike({
    id: "k3Combo2",
    label: "Straight Finish",
    animation: "YKI_K3_JAKKY_PU_12_VF3",
    duration: 26,
    startup: 6,
    active: 3,
    damage: 9,
  }),

  // K4 Heavy Bruiser / Grappler (EN_COMM4 / EN_TIME4 / EN_ZAKO4)
  k4Jab: archetypeStrike({
    id: "k4Jab",
    label: "Heavy Jab",
    animation: "YKI_AKI_K4_PNC_JUB",
    duration: 20,
    startup: 5,
    active: 3,
    damage: 6,
  }),
  k4Comb1: archetypeStrike({
    id: "k4Comb1",
    label: "Bruiser Haymaker",
    animation: "YKI_AKI_K4_COMB1_FC",
    duration: 30,
    startup: 8,
    active: 4,
    damage: 10,
    arcDegrees: 140,
    cleave: true,
  }),
  k4Comb2: archetypeStrike({
    id: "k4Comb2",
    label: "Crushing Backhand",
    animation: "YKI_AKI_K4_KOMB2_BC",
    duration: 27,
    startup: 8,
    active: 4,
    damage: 12,
    arcDegrees: 150,
    cleave: true,
    knockdown: true,
  }),
  k4Elbow: archetypeStrike({
    id: "k4Elbow",
    label: "Heavy Elbow",
    animation: "YKI_K4_HIJI_NOU",
    duration: 37,
    startup: 10,
    active: 4,
    damage: 12,
    guardStabilityDamage: 36,
  }),
  k4Kick: archetypeStrike({
    id: "k4Kick",
    label: "Power Street Kick",
    category: "leg",
    animation: "YKI_AKI_K4_KICK_KENKA",
    duration: 38,
    startup: 10,
    active: 4,
    damage: 12,
    arcDegrees: 150,
    cleave: true,
  }),
  k4TackleCharge: archetypeThrow({
    id: "k4TackleCharge",
    label: "Charging Tackle",
    animation: "WLF_FB_CHG_ACT",
    duration: 44,
    victimAnimation: "WLF_FB_CHG_YA",
    victimDuration: 52,
    escapeAttackerAnimation: "WLF_FB_CHG_SK_ACT",
    escapeDefenderAnimation: "WLF_FB_CHG_SK_YA",
    impactFrame: 24,
    damage: 12,
  }),
  enemyHeadbutt: archetypeThrow({
    id: "enemyHeadbutt",
    label: "Collar Headbutt",
    animation: "YKI_AKI_NGS_ZUTUKI",
    duration: 66,
    victimAnimation: "AKI_AKI_NGR_ZUTUKI",
    victimDuration: 66,
    impactFrame: 34,
    damage: 11,
  }),

  // K5 Karate / Mad Angels (EN_COMM5 / EN_TIME5 / EN_ZAKO5)
  k5Palm: archetypeStrike({
    id: "k5Palm",
    label: "Karate Palm Thrust",
    animation: "YKI_AKI_K5_PNC_SYOTE",
    duration: 29,
    startup: 7,
    active: 3,
    damage: 8,
  }),
  k5Backfist: archetypeStrike({
    id: "k5Backfist",
    label: "Spinning Backfist",
    animation: "YKI_AKI_K5_PNC_BACK_KNC",
    duration: 30,
    startup: 8,
    active: 3,
    damage: 9,
    arcDegrees: 165,
    cleave: true,
  }),
  k5Renkeri1: archetypeStrike({
    id: "k5Renkeri1",
    label: "Twin Kick I",
    category: "leg",
    animation: "YKI_AKI_K5_RENKERI_1",
    duration: 32,
    startup: 8,
    active: 3,
    damage: 8,
    arcDegrees: 140,
    cleave: true,
  }),
  k5Renkeri2: archetypeStrike({
    id: "k5Renkeri2",
    label: "Twin Kick II",
    category: "leg",
    animation: "YKI_AKI_K5_RENKERI_2",
    duration: 35,
    startup: 9,
    active: 4,
    damage: 12,
    arcDegrees: 170,
    cleave: true,
    knockdown: true,
  }),
  k5StepKick: archetypeStrike({
    id: "k5StepKick",
    label: "Stepping Mid Kick",
    category: "leg",
    animation: "YKI_AKI_K5_KICK_STP_MID",
    duration: 32,
    startup: 8,
    active: 3,
    damage: 9,
  }),
  k5Elbow: archetypeStrike({
    id: "k5Elbow",
    label: "Snap Elbow",
    animation: "YKI_K5_TA_HIJI_PU",
    duration: 22,
    startup: 6,
    active: 3,
    damage: 7,
  }),

  // K8 Delinquent & K9 Enoki (EN_NAGAS / EN_ENOKI)
  k8Punch: archetypeStrike({
    id: "k8Punch",
    label: "Delinquent Swing",
    animation: "YKI_AKI_K8_PNC",
    duration: 30,
    startup: 8,
    active: 3,
    damage: 7,
  }),
  k8Kick: archetypeStrike({
    id: "k8Kick",
    label: "Delinquent Kick",
    category: "leg",
    animation: "YKI_AKI_K8_MKICK",
    duration: 29,
    startup: 7,
    active: 3,
    damage: 8,
  }),
  k8Sweep: archetypeStrike({
    id: "k8Sweep",
    label: "Dirty Sweep",
    category: "leg",
    animation: "YKI_AKI_K8_KETAGURI",
    duration: 31,
    startup: 9,
    active: 4,
    damage: 9,
    arcDegrees: 145,
    cleave: true,
    knockdown: true,
  }),
  k8HeadGrab: archetypeThrow({
    id: "k8HeadGrab",
    label: "Headlock Smash",
    animation: "YKI_AKI_K8_NGS_HEAD",
    duration: 108,
    victimAnimation: "AKI_AKI_K8_NGR_HEAD",
    victimDuration: 82,
    escapeAttackerAnimation: "YKI_AKI_K9_NGS_HEAD_NK",
    escapeDefenderAnimation: "AKI_AKI_K8_NGR_HEAD_NK",
    impactFrame: 46,
    damage: 11,
  }),
  enokiHaymaker: archetypeStrike({
    id: "enokiHaymaker",
    label: "Enoki Wind-Up Haymaker",
    animation: "YKI_K9_PNC_TAMEST",
    duration: 60,
    startup: 16,
    active: 5,
    damage: 16,
    guardStabilityDamage: 48,
    arcDegrees: 150,
    cleave: true,
    knockdown: true,
  }),
  enokiKick: archetypeStrike({
    id: "enokiKick",
    label: "Enoki Heavy Kick",
    category: "leg",
    animation: "YKI_K9_KICK_KENKA",
    duration: 45,
    startup: 11,
    active: 4,
    damage: 13,
    arcDegrees: 150,
    cleave: true,
  }),
  enokiHeadGrab: archetypeThrow({
    id: "enokiHeadGrab",
    label: "Enoki Headbutt",
    animation: "YKI_AKI_K9_NGS_HEAD",
    duration: 102,
    victimAnimation: "AKI_AKI_K8_NGR_HEAD",
    victimDuration: 82,
    escapeAttackerAnimation: "YKI_AKI_K9_NGS_HEAD_NK",
    escapeDefenderAnimation: "AKI_AKI_K8_NGR_HEAD_NK",
    impactFrame: 44,
    damage: 14,
  }),

  // K6 Shingo Murasaki (EN_MURA)
  muraStr: archetypeStrike({
    id: "muraStr",
    label: "Murasaki Straight",
    animation: "AKI_KIS_KONBI_STR",
    bank: "global",
    duration: 32,
    startup: 7,
    active: 3,
    damage: 8,
  }),
  muraFuk: archetypeStrike({
    id: "muraFuk",
    label: "Murasaki Hook",
    animation: "AKI_KIS_KONBI_FUK",
    bank: "global",
    duration: 26,
    startup: 6,
    active: 3,
    damage: 9,
    arcDegrees: 135,
    cleave: true,
  }),
  muraApr: archetypeStrike({
    id: "muraApr",
    label: "Murasaki Uppercut",
    animation: "AKI_KIS_KONBI_APR",
    bank: "global",
    duration: 28,
    startup: 7,
    active: 3,
    damage: 12,
    knockdown: true,
  }),
  muraMaegeri: archetypeStrike({
    id: "muraMaegeri",
    label: "Murasaki Front Kick",
    category: "leg",
    animation: "OTH_NGT_K6_MAEGERI",
    duration: 32,
    startup: 8,
    active: 3,
    damage: 9,
  }),
  muraHighKick: archetypeStrike({
    id: "muraHighKick",
    label: "Murasaki High Kick",
    category: "leg",
    animation: "OTH_NGT_K6_KICK_HIGH",
    duration: 28,
    startup: 8,
    active: 3,
    damage: 11,
    arcDegrees: 145,
    cleave: true,
  }),
  muraLowKick: archetypeStrike({
    id: "muraLowKick",
    label: "Murasaki Low Kick",
    category: "leg",
    animation: "OTH_NGT_K6_KICK_LOW",
    duration: 28,
    startup: 7,
    active: 3,
    damage: 8,
  }),
  muraThrow: archetypeThrow({
    id: "muraThrow",
    label: "Murasaki Neck Throw",
    animation: "YKI_TER_NGS_PDNK",
    duration: 55,
    victimAnimation: "AKI_AKI_NGR_PDNK",
    victimDuration: 55,
    escapeAttackerAnimation: "YKI_TER_NGS_PDNK_NK",
    escapeDefenderAnimation: "AKI_AKI_NGR_PDNK_NK",
    impactFrame: 30,
    damage: 13,
  }),

  // K7 Pedro Warren (EN_PEDRO)
  pedroChopRoll: archetypeStrike({
    id: "pedroChopRoll",
    label: "Pedro Spinning Chop",
    animation: "GEN_PED_CHP_ROLL",
    duration: 31,
    startup: 8,
    active: 4,
    damage: 11,
    arcDegrees: 170,
    cleave: true,
  }),
  pedroTackleStrike: archetypeStrike({
    id: "pedroTackleStrike",
    label: "Pedro Lariat Tackle",
    animation: "GEN_PED_TAC",
    duration: 40,
    startup: 10,
    active: 5,
    damage: 14,
    guardStabilityDamage: 42,
    range: 1.55,
    knockdown: true,
  }),
  pedroThrust: archetypeStrike({
    id: "pedroThrust",
    label: "Pedro Heavy Thrust",
    animation: "GEN_PED_TUKI",
    duration: 40,
    startup: 10,
    active: 4,
    damage: 12,
  }),
  pedroHeel: archetypeStrike({
    id: "pedroHeel",
    label: "Pedro Axe Kick",
    category: "leg",
    animation: "GEN_PED_KKT",
    duration: 36,
    startup: 10,
    active: 4,
    damage: 13,
    guardStabilityDamage: 40,
  }),
  pedroDropkick: archetypeStrike({
    id: "pedroDropkick",
    label: "Pedro Dropkick",
    category: "leg",
    animation: "GEN_PED_DROP_SEIKOU",
    duration: 36,
    startup: 10,
    active: 5,
    damage: 15,
    range: 1.75,
    knockdown: true,
  }),
  pedroFullNelson: archetypeThrow({
    id: "pedroFullNelson",
    label: "Pedro Full Nelson",
    animation: "GEN_PED_NGS_FN2",
    duration: 68,
    victimAnimation: "AKI_AKI_NGR_FN2",
    victimDuration: 68,
    escapeAttackerAnimation: "GEN_PED_NGS_FN2_NK",
    escapeDefenderAnimation: "AKI_AKI_NGR_FN2_NK",
    impactFrame: 38,
    damage: 14,
  }),
  pedroBackflipThrow: archetypeThrow({
    id: "pedroBackflipThrow",
    label: "Pedro Suplex",
    animation: "GEN_PED_NGS_BKFRIP",
    duration: 88,
    victimAnimation: "AKI_AKI_NGR_BKFRIP",
    victimDuration: 88,
    escapeAttackerAnimation: "GEN_PED_NGS_BKFRIP_NK",
    escapeDefenderAnimation: "AKI_AKI_NGR_BKFRIP_NK",
    impactFrame: 50,
    damage: 16,
  }),

  // Satoshi Nagata (EN_SATOS — Bo/Weapon style)
  satoshiThrust: archetypeStrike({
    id: "satoshiThrust",
    label: "Staff Thrust",
    animation: "YKI_JIM_BO_TUKI",
    duration: 29,
    startup: 7,
    active: 4,
    damage: 11,
    range: 1.65,
  }),
  satoshiOverhead: archetypeStrike({
    id: "satoshiOverhead",
    label: "Overhead Smash",
    animation: "YKI_JIM_BO_AT1_TOP",
    duration: 35,
    startup: 10,
    active: 4,
    damage: 14,
    guardStabilityDamage: 42,
    range: 1.7,
    arcDegrees: 140,
    cleave: true,
  }),
  satoshiSweep: archetypeStrike({
    id: "satoshiSweep",
    label: "Wide Sweeping Strike",
    animation: "YKI_JIM_BO_AT2_MID",
    duration: 48,
    startup: 12,
    active: 5,
    damage: 15,
    range: 1.8,
    arcDegrees: 210,
    cleave: true,
    knockdown: true,
  }),
  satoshiSpin: archetypeStrike({
    id: "satoshiSpin",
    label: "Backroll Strike",
    animation: "YKI_JIM_BO_BACKROLL",
    duration: 30,
    startup: 8,
    active: 4,
    damage: 12,
    range: 1.65,
    arcDegrees: 190,
    cleave: true,
  }),

  // K10 Charlie Grant (EN_CHARY)
  charlieKnee: archetypeStrike({
    id: "charlieKnee",
    label: "Charlie Knee Strike",
    category: "leg",
    animation: "AKI_AKI_HIZA",
    bank: "global",
    duration: 35,
    startup: 8,
    active: 4,
    damage: 11,
  }),
  charlieKneeThrow: archetypeThrow({
    id: "charlieKneeThrow",
    label: "Clinch Knee Smash",
    animation: "OTH_KIS_K3_NGS_HIZAGERI",
    duration: 64,
    victimAnimation: "AKI_AKI_K3_NGR_HIZAGERI",
    victimDuration: 60,
    escapeAttackerAnimation: "OTH_KIS_K3_NGS_HIZAGERI_NK",
    escapeDefenderAnimation: "AKI_AKI_K3_NGR_HIZAGERI_NK",
    impactFrame: 32,
    damage: 14,
  }),

  // Chai (M_FGT4.BIN with M_FGT1.BIN fallback)
  chaiJab: archetypeStrike({
    id: "chaiJab",
    label: "Chai Claw Jab",
    animation: "CHA_CHA_PNC_JUB_TOP",
    bank: "chai",
    fallbackAnimation: "YKI_AKI_K2_PNC_JUB",
    fallbackBank: "battle",
    duration: 18,
    startup: 4,
    active: 3,
    damage: 6,
  }),
  chaiHook: archetypeStrike({
    id: "chaiHook",
    label: "Chai Slash Hook",
    animation: "CHA_CHA_PNC_FUK_MID",
    bank: "chai",
    fallbackAnimation: "YKI_AKI_K2_PNC_FUK",
    fallbackBank: "battle",
    duration: 24,
    startup: 6,
    active: 3,
    damage: 8,
    arcDegrees: 135,
    cleave: true,
  }),
  chaiDoublePunch1: archetypeStrike({
    id: "chaiDoublePunch1",
    label: "Chai Frenzy I",
    animation: "CHA_CHA_NIDAN_PNC_1",
    bank: "chai",
    fallbackAnimation: "YKI_AKI_K5_PNC_SYOTE",
    fallbackBank: "battle",
    duration: 32,
    startup: 7,
    active: 3,
    damage: 8,
  }),
  chaiDoublePunch2: archetypeStrike({
    id: "chaiDoublePunch2",
    label: "Chai Frenzy II",
    animation: "CHA_CHA_NIDAN_PNC_2",
    bank: "chai",
    fallbackAnimation: "YKI_AKI_K5_PNC_BACK_KNC",
    fallbackBank: "battle",
    duration: 23,
    startup: 6,
    active: 3,
    damage: 10,
    arcDegrees: 150,
    cleave: true,
  }),
  chaiKangarooKick: archetypeStrike({
    id: "chaiKangarooKick",
    label: "Chai Leaping Kick",
    category: "leg",
    animation: "CHA_CHA_KICK_KANGAL",
    bank: "chai",
    fallbackAnimation: "YKI_AKI_RUN_KICK2_DRAGON",
    fallbackBank: "battle",
    duration: 46,
    startup: 12,
    active: 5,
    damage: 14,
    range: 1.8,
    knockdown: true,
  }),
  chaiSomersault: archetypeStrike({
    id: "chaiSomersault",
    label: "Chai Somersault Kick",
    category: "leg",
    animation: "CHA_CHA_SAMASOL",
    bank: "chai",
    fallbackAnimation: "YKI_AKI_K5_RENKERI_2",
    fallbackBank: "battle",
    duration: 42,
    startup: 10,
    active: 5,
    damage: 14,
    range: 1.7,
    arcDegrees: 200,
    cleave: true,
    knockdown: true,
  }),
  chaiDropkick: archetypeStrike({
    id: "chaiDropkick",
    label: "Chai Dropkick",
    category: "leg",
    animation: "CHA_CHA_DROP1",
    bank: "chai",
    fallbackAnimation: "YKI_AKI_K2_KICK_SID",
    fallbackBank: "battle",
    duration: 36,
    startup: 10,
    active: 4,
    damage: 13,
    range: 1.75,
    knockdown: true,
  }),
  chaiThrow: archetypeThrow({
    id: "chaiThrow",
    label: "Chai Ambush Throw",
    animation: "CHA_CHA_NGS_YOROKE",
    bank: "chai",
    fallbackAnimation: "YKI_AKI_NGS_TAKKULE",
    fallbackVictimAnimation: "AKI_AKI_NGR_TAKKULE",
    fallbackBank: "battle",
    duration: 26,
    victimAnimation: "AKI_AKI_NGR_YOROKE",
    victimDuration: 55,
    escapeAttackerAnimation: "CHA_CHA_NGS_YOROKE_NK",
    escapeDefenderAnimation: "AKI_AKI_NGR_YOROKE_NK",
    impactFrame: 16,
    damage: 13,
  }),

  // Gui Zhang (KISY — EN_KISYO, Ally & Sparring Rival)
  gzPunch1: archetypeStrike({
    id: "gzPunch1",
    label: "Gui Zhang Palm I",
    animation: "OTH_KIS_PU_01",
    duration: 18,
    startup: 4,
    active: 3,
    damage: 6,
  }),
  gzPunch2: archetypeStrike({
    id: "gzPunch2",
    label: "Gui Zhang Palm II",
    animation: "OTH_KIS_PU_02",
    duration: 26,
    startup: 6,
    active: 3,
    damage: 8,
  }),
  gzPunch3: archetypeStrike({
    id: "gzPunch3",
    label: "Gui Zhang Palm Finish",
    animation: "OTH_KIS_PU_03",
    duration: 30,
    startup: 8,
    active: 4,
    damage: 12,
    knockdown: true,
  }),
  gzBackfist: archetypeStrike({
    id: "gzBackfist",
    label: "Gui Zhang Spinning Backfist",
    animation: "OTH_KIS_URAKEN_TOP",
    duration: 38,
    startup: 9,
    active: 4,
    damage: 10,
    arcDegrees: 170,
    cleave: true,
  }),
  gzRoundhouse: archetypeStrike({
    id: "gzRoundhouse",
    label: "Gui Zhang Roundhouse",
    category: "leg",
    animation: "OTH_KIS_MAWASIGERI",
    duration: 34,
    startup: 8,
    active: 4,
    damage: 11,
    arcDegrees: 165,
    cleave: true,
  }),
  gzSpinKick: archetypeStrike({
    id: "gzSpinKick",
    label: "Gui Zhang High Spin Kick",
    category: "leg",
    animation: "OTH_KIS_KI_SPIN_HI",
    duration: 40,
    startup: 10,
    active: 4,
    damage: 13,
    arcDegrees: 210,
    cleave: true,
  }),
  gzWhirlwindKick: archetypeStrike({
    id: "gzWhirlwindKick",
    label: "Gui Zhang Whirlwind Kick",
    category: "leg",
    animation: "OTH_KIS_KICK_SENPUU_TOP",
    duration: 48,
    startup: 12,
    active: 5,
    damage: 15,
    range: 1.75,
    arcDegrees: 260,
    cleave: true,
    knockdown: true,
  }),
  gzJumpBackspin: archetypeStrike({
    id: "gzJumpBackspin",
    label: "Gui Zhang Jumping Backspin",
    category: "leg",
    animation: "OTH_KIS_JUMP_KI_BACKSPIN",
    duration: 40,
    startup: 10,
    active: 5,
    damage: 14,
    range: 1.7,
    arcDegrees: 220,
    cleave: true,
    knockdown: true,
  }),
  gzDragonKick: archetypeStrike({
    id: "gzDragonKick",
    label: "Gui Zhang Dragon Kick",
    category: "leg",
    animation: "OTH_KIS_RUN_KICK_DRAGON",
    duration: 30,
    startup: 8,
    active: 4,
    damage: 13,
    range: 1.7,
    knockdown: true,
  }),
  gzThrowKick: archetypeThrow({
    id: "gzThrowKick",
    label: "Gui Zhang Swallow Kick Throw",
    animation: "OTH_KIS_NGS_F_KICK",
    duration: 60,
    victimAnimation: "YKI_AKI_NGR_F_KICK",
    victimDuration: 62,
    escapeAttackerAnimation: "OTH_KIS_NGS_F_KICK_NK",
    escapeDefenderAnimation: "YKI_AKI_NGR_F_KICK_NK",
    impactFrame: 32,
    damage: 14,
  }),

  // Fuku-san (EN_FUKU)
  fukuFakePunch: archetypeStrike({
    id: "fukuFakePunch",
    label: "Feint Punch",
    animation: "YKI_FUK_FAKE_PNC",
    bank: "global",
    duration: 28,
    startup: 7,
    active: 3,
    damage: 6,
  }),
  fukuFakeKick: archetypeStrike({
    id: "fukuFakeKick",
    label: "Feint Kick",
    category: "leg",
    animation: "YKI_FKU_FAKE_KICK",
    bank: "global",
    duration: 28,
    startup: 7,
    active: 3,
    damage: 8,
  }),
});

export const COMBAT_ARCHETYPES = Object.freeze({
  brawler: Object.freeze({
    id: "brawler",
    label: "Street Brawler (K1)",
    stance: "YKI_AKI_KAMAE1_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE1_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE1_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE1_WALK_R",
    }),
    preferredRange: 1.15,
    aggression: 0.68,
    defenseSkill: 0.22,
    evadeSkill: 0.08,
    flankTendency: 0.55,
    comboChance: 0.42,
    grabChance: 0.14,
    openers: Object.freeze(["k1Jab", "k1Kick", "k1LowKick", "k1YakuzaKick", "enemyRunPunch"]),
    combos: Object.freeze({
      k1Jab: ["k1Cross", "k1Hook"],
      k1Cross: ["k1Kick"],
      k1LowKick: ["k1Hook"],
    }),
    grabs: Object.freeze(["shoulderBuster"]),
    evades: Object.freeze(["evadeBack"]),
  }),

  kickboxer: Object.freeze({
    id: "kickboxer",
    label: "Kickboxer (K2)",
    stance: "YKI_AKI_KAMAE2_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE2_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE2_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE2_WALK_R",
    }),
    preferredRange: 1.32,
    aggression: 0.74,
    defenseSkill: 0.34,
    evadeSkill: 0.18,
    flankTendency: 0.68,
    comboChance: 0.52,
    grabChance: 0.08,
    openers: Object.freeze(["k2Jab", "k2LowKick", "k2SideKick", "k2Sobat", "k2Chop", "k2DragonKick"]),
    combos: Object.freeze({
      k2Jab: ["k2Hook", "k2SideKick"],
      k2LowKick: ["k2Sobat", "k2Hook"],
      k2Hook: ["k2DragonKick"],
    }),
    grabs: Object.freeze(["shoulderBuster"]),
    evades: Object.freeze(["evadeLeft", "evadeRight", "evadeBack"]),
  }),

  boxer: Object.freeze({
    id: "boxer",
    label: "Fast Boxer (K3)",
    stance: "YKI_AKI_KAMAE3_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE3_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE3_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE3_WALK_R",
    }),
    preferredRange: 1.08,
    aggression: 0.78,
    defenseSkill: 0.42,
    evadeSkill: 0.24,
    flankTendency: 0.6,
    comboChance: 0.66,
    grabChance: 0.06,
    openers: Object.freeze(["k3Jab1", "k3Combo1", "k3Body"]),
    combos: Object.freeze({
      k3Jab1: ["k3Jab2", "k3Body"],
      k3Jab2: ["k3Body", "k3Upper"],
      k3Body: ["k3Upper"],
      k3Combo1: ["k3Combo2"],
    }),
    grabs: Object.freeze(["shoulderBuster"]),
    evades: Object.freeze(["evadeLeft", "evadeRight", "evadeDuck"]),
  }),

  bruiser: Object.freeze({
    id: "bruiser",
    label: "Heavy Bruiser (K4)",
    stance: "YKI_AKI_KAMAE4_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE4_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE4_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE4_WALK_R",
    }),
    preferredRange: 1.12,
    aggression: 0.72,
    defenseSkill: 0.3,
    evadeSkill: 0.05,
    flankTendency: 0.42,
    comboChance: 0.48,
    grabChance: 0.26,
    openers: Object.freeze(["k4Jab", "k4Comb1", "k4Elbow", "k4Kick"]),
    combos: Object.freeze({
      k4Jab: ["k4Comb1"],
      k4Comb1: ["k4Comb2"],
    }),
    grabs: Object.freeze(["k4TackleCharge", "enemyHeadbutt", "shoulderBuster"]),
    evades: Object.freeze(["evadeBack"]),
  }),

  karate: Object.freeze({
    id: "karate",
    label: "Mad Angels Karate (K5)",
    stance: "YKI_AKI_KAMAE5_TERY_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE5_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE5_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE5_WALK_R",
    }),
    preferredRange: 1.24,
    aggression: 0.76,
    defenseSkill: 0.44,
    evadeSkill: 0.2,
    flankTendency: 0.65,
    comboChance: 0.58,
    grabChance: 0.1,
    openers: Object.freeze(["k5Palm", "k5Renkeri1", "k5StepKick", "k5Elbow", "k5Backfist"]),
    combos: Object.freeze({
      k5Palm: ["k5Backfist", "k5StepKick"],
      k5Renkeri1: ["k5Renkeri2"],
      k5Elbow: ["k5Backfist"],
    }),
    grabs: Object.freeze(["shoulderBuster"]),
    evades: Object.freeze(["evadeLeft", "evadeRight", "evadeBack"]),
  }),

  delinquent: Object.freeze({
    id: "delinquent",
    label: "Delinquent (K8)",
    stance: "YKI_AKI_KAMAE8_WARU_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_WARU_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE1_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE1_WALK_R",
    }),
    preferredRange: 1.15,
    aggression: 0.7,
    defenseSkill: 0.2,
    evadeSkill: 0.08,
    flankTendency: 0.58,
    comboChance: 0.4,
    grabChance: 0.18,
    openers: Object.freeze(["k8Punch", "k8Kick", "k8Sweep"]),
    combos: Object.freeze({
      k8Punch: ["k8Kick", "k8Sweep"],
      k8Kick: ["k8Sweep"],
    }),
    grabs: Object.freeze(["k8HeadGrab"]),
    evades: Object.freeze(["evadeBack"]),
  }),

  enoki: Object.freeze({
    id: "enoki",
    label: "Akio Enoki (K9 Boss)",
    stance: "YKI_AKI_KAMAE9_WARU_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_WARU_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE4_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE4_WALK_R",
    }),
    preferredRange: 1.2,
    aggression: 0.8,
    defenseSkill: 0.36,
    evadeSkill: 0.12,
    flankTendency: 0.45,
    comboChance: 0.5,
    grabChance: 0.24,
    openers: Object.freeze(["enokiHaymaker", "enokiKick", "k5Palm", "k4Comb1"]),
    combos: Object.freeze({
      k5Palm: ["enokiKick", "enokiHaymaker"],
      k4Comb1: ["enokiHaymaker"],
    }),
    grabs: Object.freeze(["enokiHeadGrab"]),
    evades: Object.freeze(["evadeBack"]),
  }),

  murasaki: Object.freeze({
    id: "murasaki",
    label: "Shingo Murasaki (K6 Boss)",
    stance: "OTH_NGT_KAMAE6_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE5_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE5_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE5_WALK_R",
    }),
    preferredRange: 1.22,
    aggression: 0.82,
    defenseSkill: 0.48,
    evadeSkill: 0.22,
    flankTendency: 0.55,
    comboChance: 0.65,
    grabChance: 0.2,
    openers: Object.freeze(["muraStr", "muraMaegeri", "muraLowKick", "muraHighKick"]),
    combos: Object.freeze({
      muraStr: ["muraFuk"],
      muraFuk: ["muraApr", "muraHighKick"],
      muraLowKick: ["muraHighKick"],
    }),
    grabs: Object.freeze(["muraThrow"]),
    evades: Object.freeze(["evadeLeft", "evadeRight", "evadeBack"]),
  }),

  pedro: Object.freeze({
    id: "pedro",
    label: "Pedro Warren (K7 Boss)",
    stance: "GEN_PED_KAMAE7_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE4_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE4_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE4_WALK_R",
    }),
    preferredRange: 1.26,
    aggression: 0.82,
    defenseSkill: 0.4,
    evadeSkill: 0.1,
    flankTendency: 0.35,
    comboChance: 0.5,
    grabChance: 0.32,
    openers: Object.freeze(["pedroChopRoll", "pedroThrust", "pedroHeel", "pedroTackleStrike", "pedroDropkick"]),
    combos: Object.freeze({
      pedroThrust: ["pedroChopRoll", "pedroHeel"],
      pedroChopRoll: ["pedroTackleStrike"],
    }),
    grabs: Object.freeze(["pedroFullNelson", "pedroBackflipThrow"]),
    evades: Object.freeze(["evadeBack"]),
  }),

  satoshi: Object.freeze({
    id: "satoshi",
    label: "Satoshi Nagata (Weapon Boss)",
    stance: "YKI_AKI_KAMAE5_TERY_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE5_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE5_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE5_WALK_R",
    }),
    preferredRange: 1.48,
    aggression: 0.84,
    defenseSkill: 0.5,
    evadeSkill: 0.2,
    flankTendency: 0.5,
    comboChance: 0.6,
    grabChance: 0.08,
    openers: Object.freeze(["satoshiThrust", "satoshiOverhead", "satoshiSweep", "satoshiSpin", "k5StepKick"]),
    combos: Object.freeze({
      satoshiThrust: ["satoshiOverhead", "satoshiSpin"],
      satoshiSpin: ["satoshiSweep"],
    }),
    grabs: Object.freeze(["muraThrow"]),
    evades: Object.freeze(["evadeBack", "evadeLeft", "evadeRight"]),
  }),

  charlie: Object.freeze({
    id: "charlie",
    label: "Charlie Grant (K10 Boss)",
    stance: "YKI_AKI_KAMAE10_CHARY_LP",
    stanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE5_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE5_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE5_WALK_R",
    }),
    preferredRange: 1.2,
    aggression: 0.84,
    defenseSkill: 0.48,
    evadeSkill: 0.22,
    flankTendency: 0.52,
    comboChance: 0.62,
    grabChance: 0.24,
    openers: Object.freeze(["k5Renkeri1", "k5Backfist", "k5StepKick", "charlieKnee"]),
    combos: Object.freeze({
      k5Renkeri1: ["k5Renkeri2"],
      charlieKnee: ["k5Backfist"],
      k5StepKick: ["charlieKnee"],
    }),
    grabs: Object.freeze(["charlieKneeThrow"]),
    evades: Object.freeze(["evadeLeft", "evadeRight", "evadeBack"]),
  }),

  chai: Object.freeze({
    id: "chai",
    label: "Chai (Acrobatic Boss)",
    stance: "CHA_CHA_KAMAE_LP",
    stanceBank: "chai",
    fallbackStance: "YKI_AKI_KAMAE2_LP",
    fallbackStanceBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "CHA_CHA_WALK_F",
      combatStrafeLeft: "CHA_CHA_WALK_L",
      combatStrafeRight: "CHA_CHA_WALK_R",
    }),
    locomotionBank: "chai",
    fallbackLocomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE2_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE2_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE2_WALK_R",
    }),
    preferredRange: 1.26,
    aggression: 0.84,
    defenseSkill: 0.42,
    evadeSkill: 0.36,
    flankTendency: 0.78,
    comboChance: 0.62,
    grabChance: 0.18,
    openers: Object.freeze(["chaiJab", "chaiDoublePunch1", "chaiKangarooKick", "chaiSomersault", "chaiDropkick"]),
    combos: Object.freeze({
      chaiJab: ["chaiHook", "chaiSomersault"],
      chaiDoublePunch1: ["chaiDoublePunch2"],
      chaiHook: ["chaiKangarooKick"],
    }),
    grabs: Object.freeze(["chaiThrow"]),
    evades: Object.freeze(["chaiBackflip", "chaiCartwheelLeft", "chaiCartwheelRight"]),
  }),

  guizhang: Object.freeze({
    id: "guizhang",
    label: "Chen Gui Zhang (Kung Fu Master)",
    stance: "OTH_KIS_KAMAE_LP",
    stanceBank: "battle",
    guard: "DMY_OTH_KIS_GU_LP",
    guardBank: "battle",
    locomotion: Object.freeze({
      combatAdvance: "OTH_KIS_WALK_F",
      combatStrafeLeft: "OTH_KIS_WALK_L",
      combatStrafeRight: "OTH_KIS_WALK_R",
    }),
    preferredRange: 1.28,
    aggression: 0.82,
    defenseSkill: 0.56,
    evadeSkill: 0.38,
    flankTendency: 0.65,
    comboChance: 0.72,
    grabChance: 0.18,
    openers: Object.freeze(["gzPunch1", "gzRoundhouse", "gzBackfist", "gzSpinKick", "gzWhirlwindKick", "gzJumpBackspin", "gzDragonKick"]),
    combos: Object.freeze({
      gzPunch1: ["gzPunch2"],
      gzPunch2: ["gzPunch3", "gzRoundhouse"],
      gzBackfist: ["gzSpinKick"],
      gzRoundhouse: ["gzWhirlwindKick"],
    }),
    grabs: Object.freeze(["gzThrowKick"]),
    evades: Object.freeze(["guiZhangBackflip", "guiZhangEscapeLeft", "guiZhangEscapeRight"]),
  }),

  fuku: Object.freeze({
    id: "fuku",
    label: "Hazuki Style Sparring",
    stance: "AKI_AKI_BATTLE_KAMAE_LP",
    stanceBank: "global",
    locomotion: Object.freeze({
      combatAdvance: "YKI_AKI_KAMAE1_WALK_F",
      combatStrafeLeft: "YKI_AKI_KAMAE1_WALK_L",
      combatStrafeRight: "YKI_AKI_KAMAE1_WALK_R",
    }),
    preferredRange: 1.18,
    aggression: 0.66,
    defenseSkill: 0.45,
    evadeSkill: 0.2,
    flankTendency: 0.45,
    comboChance: 0.45,
    grabChance: 0.1,
    openers: Object.freeze(["tigerKnuckle", "elbowSlam", "crescentKick", "trampleKick", "fukuFakePunch", "fukuFakeKick"]),
    combos: Object.freeze({
      fukuFakePunch: ["elbowSlam", "crescentKick"],
      fukuFakeKick: ["tigerKnuckle", "trampleKick"],
      tigerKnuckle: ["crescentKick"],
    }),
    grabs: Object.freeze(["overthrow"]),
    evades: Object.freeze(["evadeLeft", "evadeRight", "evadeBack"]),
  }),
});

const TAG_TO_ARCHETYPE = Object.freeze({
  CHAI: "chai",
  KISY: "guizhang",
  ENKI: "enoki",
  MRSK: "murasaki",
  PEDR: "pedro",
  STSI: "satoshi",
  CHRL: "charlie",
  FUKU: "fuku",
  JIAN: "fuku",
  YAMA: "fuku",
  SYZU: "fuku",
  TOM_: "kickboxer",
  NGSM: "delinquent",
  TMNY: "delinquent",
  MYTY: "delinquent",
  WHF1: "delinquent",
  WHF2: "kickboxer",
  YHD1: "bruiser",
  YHD2: "karate",
  OKYS: "bruiser",
  HARY: "bruiser",
  SERA: "boxer",
  TDSI: "boxer",
  HTNK: "kickboxer",
  SMTH: "brawler",
  TONY: "kickboxer",
  JONZ: "brawler",
  HRSK: "fuku",
});

const CROWD_ROTATION = Object.freeze([
  "brawler",
  "kickboxer",
  "boxer",
  "bruiser",
  "karate",
]);

export function resolveCombatArchetype({
  id = "",
  tag = "",
  index = 0,
} = {}) {
  const key = String(tag || id).toUpperCase();
  if (TAG_TO_ARCHETYPE[key]) {
    return COMBAT_ARCHETYPES[TAG_TO_ARCHETYPE[key]];
  }
  if (key === "ENEMY") return COMBAT_ARCHETYPES.chai;
  if (key.startsWith("PARTNER-")) {
    const slot = key.includes("LEFT") ? 0 : key.includes("CENTER") ? 4 : 3;
    return COMBAT_ARCHETYPES[CROWD_ROTATION[slot % CROWD_ROTATION.length]];
  }
  const suffixMatch = /(\d+)$/.exec(key);
  const slotIndex = suffixMatch ? Number(suffixMatch[1]) - 1 : index;
  const archetypeId = CROWD_ROTATION[
    ((slotIndex % CROWD_ROTATION.length) + CROWD_ROTATION.length) % CROWD_ROTATION.length
  ];
  return COMBAT_ARCHETYPES[archetypeId];
}

export function archetypePrebakeMoveIds(archetype) {
  if (!archetype) return [];
  const ids = new Set();
  for (const id of archetype.openers || []) ids.add(id);
  for (const followups of Object.values(archetype.combos || {})) {
    for (const id of followups) ids.add(id);
  }
  for (const id of archetype.grabs || []) ids.add(id);
  for (const id of archetype.evades || []) ids.add(id);
  return [...ids];
}

/**
 * Tactical fighting AI backed by an extracted disc archetype profile.
 * Supports multi-hit combos, crowd flanking/circling, reactive guarding,
 * acrobatic/sidestep evades, fair telegraphed grabs, and ally coordination.
 */
export class TacticalCombatAI {
  constructor({
    archetype = COMBAT_ARCHETYPES.brawler,
    random = Math.random,
    flankSign = null,
  } = {}) {
    this.archetype = typeof archetype === "string"
      ? (COMBAT_ARCHETYPES[archetype] || COMBAT_ARCHETYPES.brawler)
      : (archetype || COMBAT_ARCHETYPES.brawler);
    this.random = random;
    this.cooldown = 0;
    this.flankSign = flankSign === -1 || flankSign === 1
      ? flankSign
      : (random() < 0.5 ? -1 : 1);
    this.flankSwitchTicks = 0;
    this.pendingComboMoveId = null;
    this.lastMoveId = null;
    this.evadeCooldown = 0;
  }

  #pick(list) {
    if (!list || list.length === 0) return null;
    const index = Math.min(list.length - 1, Math.floor(this.random() * list.length));
    return list[index];
  }

  decide(enemy, target, context = {}) {
    if (!enemy || !target || enemy.defeated || target.defeated) {
      this.pendingComboMoveId = null;
      return { kind: "idle" };
    }
    const relation = distanceAndFacing(enemy, target);
    this.evadeCooldown = Math.max(0, this.evadeCooldown - 1);
    this.flankSwitchTicks += 1;
    if (this.flankSwitchTicks >= 24) {
      this.flankSwitchTicks = 0;
      if (this.random() < 0.4) this.flankSign = -this.flankSign;
    }

    if (enemy.hitStun > 0 || enemy.knockdown > 0) {
      this.pendingComboMoveId = null;
      return { kind: "stunned" };
    }
    if (enemy.action) {
      this.lastMoveId = enemy.action.moveId;
      return { kind: "action" };
    }
    if (enemy.guardStun > 0) {
      return { kind: "guard", turnYaw: relation.targetYaw };
    }

    // Reactive defense when the target is actively swinging within strike range.
    const incomingMove = context.targetActiveMove || null;
    if (
      target.action
      && incomingMove?.kind === "strike"
      && relation.distance <= (incomingMove.range || 1.55) + enemy.radius + target.radius + 0.25
    ) {
      const phase = actionPhase(target.action, incomingMove);
      if (phase === "startup" || phase === "active") {
        if (
          this.evadeCooldown <= 0
          && (enemy.evadeCooldownTicks || 0) <= 0
          && this.archetype.evades?.length
          && this.random() < this.archetype.evadeSkill
        ) {
          const evadeId = this.#pick(this.archetype.evades);
          this.evadeCooldown = 14;
          this.pendingComboMoveId = null;
          return { kind: "evade", evadeId, turnYaw: relation.targetYaw };
        }
        if ((enemy.guardBreakCooldown || 0) <= 0 && this.random() < this.archetype.defenseSkill) {
          this.pendingComboMoveId = null;
          return { kind: "guard", turnYaw: relation.targetYaw };
        }
      }
    }

    // If holding outside the active-attacker slot in a crowd, flank/circle
    // around the opponent instead of standing idle in a pile.
    if (context.waitingTurn) {
      const flankRange = this.archetype.preferredRange + 0.85;
      if (relation.distance > flankRange + 0.4) {
        return {
          kind: "approach",
          turnYaw: relation.targetYaw,
          distance: Math.min(0.08, relation.distance - flankRange),
        };
      }
      if (relation.distance < this.archetype.preferredRange + 0.1) {
        return {
          kind: "retreat",
          turnYaw: relation.targetYaw,
          distance: 0.06,
        };
      }
      if (this.random() < this.archetype.flankTendency) {
        return {
          kind: this.flankSign > 0 ? "strafeRight" : "strafeLeft",
          turnYaw: relation.targetYaw,
          distance: 0.085,
        };
      }
      return { kind: "guard", turnYaw: relation.targetYaw };
    }

    // Chain combo follow-up if one was queued after the previous strike.
    if (
      this.pendingComboMoveId
      && relation.distance <= this.archetype.preferredRange + 0.55
      && target.knockdown <= 0
    ) {
      const moveId = this.pendingComboMoveId;
      this.pendingComboMoveId = null;
      const nextFollowups = this.archetype.combos?.[moveId];
      if (nextFollowups?.length && this.random() < this.archetype.comboChance * 0.7) {
        this.pendingComboMoveId = this.#pick(nextFollowups);
      }
      this.cooldown = this.pendingComboMoveId ? 1 : 6;
      return { kind: "move", moveId, turnYaw: relation.targetYaw };
    }
    this.pendingComboMoveId = null;

    if (this.cooldown > 0) {
      this.cooldown -= 1;
      if (relation.distance > this.archetype.preferredRange + 0.5) {
        return {
          kind: "approach",
          turnYaw: relation.targetYaw,
          distance: Math.min(0.09, relation.distance - this.archetype.preferredRange),
        };
      }
      if (this.random() < this.archetype.flankTendency * 0.45) {
        return {
          kind: this.flankSign > 0 ? "strafeRight" : "strafeLeft",
          turnYaw: relation.targetYaw,
          distance: 0.075,
        };
      }
      return {
        kind: (enemy.guardBreakCooldown || 0) <= 0 ? "guard" : "idle",
        turnYaw: relation.targetYaw,
      };
    }

    // Respect knocked-down / waking-up targets: circle & wait instead of whiffing into the floor.
    if (target.knockdown > 0) {
      return {
        kind: this.flankSign > 0 ? "strafeRight" : "strafeLeft",
        turnYaw: relation.targetYaw,
        distance: 0.07,
      };
    }

    if (relation.distance > this.archetype.preferredRange + 0.45) {
      return {
        kind: "approach",
        turnYaw: relation.targetYaw,
        distance: Math.min(0.11, relation.distance - this.archetype.preferredRange),
      };
    }
    if (relation.distance < 0.62) {
      return {
        kind: "retreat",
        turnYaw: relation.targetYaw,
        distance: 0.06,
      };
    }

    if (this.random() > this.archetype.aggression) {
      this.cooldown = 6;
      if (this.random() < this.archetype.flankTendency) {
        return {
          kind: this.flankSign > 0 ? "strafeRight" : "strafeLeft",
          turnYaw: relation.targetYaw,
          distance: 0.08,
        };
      }
      return { kind: "guard", turnYaw: relation.targetYaw };
    }

    // Fair telegraphed grab attempt against standing, non-invulnerable target in close range.
    const canAttemptGrab = (
      relation.distance < 1.02
      && target.invulnerability <= 0
      && target.knockdown <= 0
      && this.archetype.grabs?.length > 0
      && this.random() < this.archetype.grabChance
    );
    if (canAttemptGrab) {
      const grabId = this.#pick(this.archetype.grabs);
      if (grabId && (!context.resolveMove || strikeCanConnect(enemy, target, context.resolveMove(grabId)))) {
        this.cooldown = 8;
        return { kind: "grab", moveId: grabId, turnYaw: relation.targetYaw };
      }
    }

    const moveId = this.#pick(this.archetype.openers) || "tigerKnuckle";
    const followups = this.archetype.combos?.[moveId];
    if (followups?.length && this.random() < this.archetype.comboChance) {
      this.pendingComboMoveId = this.#pick(followups);
      this.cooldown = 1;
    } else {
      this.cooldown = 5;
    }
    return { kind: "move", moveId, turnYaw: relation.targetYaw };
  }
}

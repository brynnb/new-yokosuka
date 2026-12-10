import { nativeFloat32FromWord } from "../events/NativeEventNumericRuntime.js";

export const NATIVE_EFPT_FPS = 30;
export const NATIVE_EFPT_MAX_CAPACITY = 128;
export const NATIVE_EFPT_DEFAULT_CAPACITY = 24;

/**
 * Native Shenmue Dreamcast particle effect presets grounded in 1ST_READ.BIN
 * EFPT/nlParticle parameters (operations 0x0047 & 0x0100) and FIXC weather
 * splash components across Shenmue 1 areas (YD01, D000, MA00, JOMO, MFSY,
 * MKYU, MFBT, FBGG, YDB1, MEND).
 */
export const NATIVE_PARTICLE_EFFECT_PRESETS = Object.freeze({
  dust: Object.freeze({
    textureKind: "soft",
    capacity: 32,
    emitRate: 45,
    emitDurationSeconds: 0.22,
    minLifeTime: 0.35,
    maxLifeTime: 0.75,
    minSize: 0.08,
    maxSize: 0.28,
    minEmitPower: 0.25,
    maxEmitPower: 0.85,
    spread: 0.22,
    gravity: Object.freeze({ x: 0, y: 0.18, z: 0 }),
    direction1: Object.freeze({ x: -0.45, y: 0.25, z: -0.45 }),
    direction2: Object.freeze({ x: 0.45, y: 0.75, z: 0.45 }),
    color1: Object.freeze({ r: 142 / 255, g: 125 / 255, b: 110 / 255, a: 0.55 }),
    color2: Object.freeze({ r: 91 / 255, g: 72 / 255, b: 25 / 255, a: 0.35 }),
    colorDead: Object.freeze({ r: 120 / 255, g: 105 / 255, b: 85 / 255, a: 0 }),
    additive: false,
  }),
  "knockdown-dust": Object.freeze({
    textureKind: "soft",
    capacity: 44,
    burstCount: 20,
    emitRate: 90,
    emitDurationSeconds: 0.18,
    minLifeTime: 0.4,
    maxLifeTime: 0.9,
    minSize: 0.14,
    maxSize: 0.42,
    minEmitPower: 0.5,
    maxEmitPower: 1.4,
    spread: 0.38,
    gravity: Object.freeze({ x: 0, y: 0.12, z: 0 }),
    direction1: Object.freeze({ x: -0.85, y: 0.2, z: -0.85 }),
    direction2: Object.freeze({ x: 0.85, y: 0.65, z: 0.85 }),
    color1: Object.freeze({ r: 142 / 255, g: 125 / 255, b: 110 / 255, a: 0.62 }),
    color2: Object.freeze({ r: 75 / 255, g: 72 / 255, b: 58 / 255, a: 0.38 }),
    colorDead: Object.freeze({ r: 110 / 255, g: 98 / 255, b: 82 / 255, a: 0 }),
    additive: false,
  }),
  splash: Object.freeze({
    textureKind: "soft",
    capacity: 36,
    emitRate: 80,
    emitDurationSeconds: 0.16,
    minLifeTime: 0.22,
    maxLifeTime: 0.5,
    minSize: 0.04,
    maxSize: 0.13,
    minEmitPower: 0.8,
    maxEmitPower: 1.9,
    spread: 0.14,
    gravity: Object.freeze({ x: 0, y: -4.8, z: 0 }),
    direction1: Object.freeze({ x: -0.65, y: 0.85, z: -0.65 }),
    direction2: Object.freeze({ x: 0.65, y: 1.65, z: 0.65 }),
    color1: Object.freeze({ r: 215 / 255, g: 230 / 255, b: 245 / 255, a: 0.72 }),
    color2: Object.freeze({ r: 193 / 255, g: 193 / 255, b: 191 / 255, a: 0.45 }),
    colorDead: Object.freeze({ r: 185 / 255, g: 205 / 255, b: 225 / 255, a: 0 }),
    additive: false,
  }),
  "rain-splash": Object.freeze({
    textureKind: "soft",
    capacity: 12,
    emitRate: 60,
    emitDurationSeconds: 0.08,
    minLifeTime: 0.14,
    maxLifeTime: 0.28,
    minSize: 0.02,
    maxSize: 0.065,
    minEmitPower: 0.35,
    maxEmitPower: 0.85,
    spread: 0.05,
    gravity: Object.freeze({ x: 0, y: -3.6, z: 0 }),
    direction1: Object.freeze({ x: -0.45, y: 0.65, z: -0.45 }),
    direction2: Object.freeze({ x: 0.45, y: 1.15, z: 0.45 }),
    color1: Object.freeze({ r: 205 / 255, g: 222 / 255, b: 242 / 255, a: 0.58 }),
    color2: Object.freeze({ r: 185 / 255, g: 205 / 255, b: 228 / 255, a: 0.35 }),
    colorDead: Object.freeze({ r: 180 / 255, g: 200 / 255, b: 225 / 255, a: 0 }),
    additive: false,
  }),
  "impact-spark": Object.freeze({
    textureKind: "spark",
    capacity: 40,
    burstCount: 24,
    emitRate: 180,
    emitDurationSeconds: 0.1,
    minLifeTime: 0.14,
    maxLifeTime: 0.32,
    minSize: 0.06,
    maxSize: 0.22,
    minEmitPower: 1.6,
    maxEmitPower: 3.4,
    spread: 0.09,
    gravity: Object.freeze({ x: 0, y: -2.2, z: 0 }),
    direction1: Object.freeze({ x: -0.95, y: -0.25, z: -0.95 }),
    direction2: Object.freeze({ x: 0.95, y: 0.9, z: 0.95 }),
    color1: Object.freeze({ r: 1, g: 0.96, b: 0.78, a: 1 }),
    color2: Object.freeze({ r: 1, g: 0.62, b: 0.18, a: 0.92 }),
    colorDead: Object.freeze({ r: 0.95, g: 0.3, b: 0.05, a: 0 }),
    additive: true,
  }),
  "guard-spark": Object.freeze({
    textureKind: "spark",
    capacity: 32,
    burstCount: 18,
    emitRate: 140,
    emitDurationSeconds: 0.09,
    minLifeTime: 0.12,
    maxLifeTime: 0.28,
    minSize: 0.055,
    maxSize: 0.18,
    minEmitPower: 1.2,
    maxEmitPower: 2.5,
    spread: 0.08,
    gravity: Object.freeze({ x: 0, y: -1.4, z: 0 }),
    direction1: Object.freeze({ x: -0.8, y: -0.2, z: -0.8 }),
    direction2: Object.freeze({ x: 0.8, y: 0.7, z: 0.8 }),
    color1: Object.freeze({ r: 0.88, g: 0.96, b: 1, a: 0.96 }),
    color2: Object.freeze({ r: 0.5, g: 0.78, b: 1, a: 0.82 }),
    colorDead: Object.freeze({ r: 0.35, g: 0.55, b: 0.9, a: 0 }),
    additive: true,
  }),
  steam: Object.freeze({
    textureKind: "soft",
    capacity: 24,
    emitRate: 18,
    emitDurationSeconds: 0.6,
    minLifeTime: 0.6,
    maxLifeTime: 1.35,
    minSize: 0.08,
    maxSize: 0.26,
    minEmitPower: 0.18,
    maxEmitPower: 0.45,
    spread: 0.12,
    gravity: Object.freeze({ x: 0, y: 0.28, z: 0 }),
    direction1: Object.freeze({ x: -0.15, y: 0.35, z: -0.15 }),
    direction2: Object.freeze({ x: 0.15, y: 0.75, z: 0.15 }),
    color1: Object.freeze({ r: 255 / 255, g: 253 / 255, b: 250 / 255, a: 0.45 }),
    color2: Object.freeze({ r: 230 / 255, g: 232 / 255, b: 235 / 255, a: 0.28 }),
    colorDead: Object.freeze({ r: 220 / 255, g: 225 / 255, b: 230 / 255, a: 0 }),
    additive: false,
  }),
  smoke: Object.freeze({
    textureKind: "soft",
    capacity: 28,
    emitRate: 24,
    emitDurationSeconds: 0.55,
    minLifeTime: 0.65,
    maxLifeTime: 1.4,
    minSize: 0.12,
    maxSize: 0.38,
    minEmitPower: 0.2,
    maxEmitPower: 0.55,
    spread: 0.18,
    gravity: Object.freeze({ x: 0, y: 0.22, z: 0 }),
    direction1: Object.freeze({ x: -0.22, y: 0.3, z: -0.22 }),
    direction2: Object.freeze({ x: 0.22, y: 0.7, z: 0.22 }),
    color1: Object.freeze({ r: 64 / 255, g: 62 / 255, b: 60 / 255, a: 0.52 }),
    color2: Object.freeze({ r: 46 / 255, g: 49 / 255, b: 46 / 255, a: 0.32 }),
    colorDead: Object.freeze({ r: 40 / 255, g: 42 / 255, b: 44 / 255, a: 0 }),
    additive: false,
  }),
  debris: Object.freeze({
    textureKind: "soft",
    capacity: 36,
    emitRate: 70,
    emitDurationSeconds: 0.25,
    minLifeTime: 0.3,
    maxLifeTime: 0.65,
    minSize: 0.05,
    maxSize: 0.16,
    minEmitPower: 0.7,
    maxEmitPower: 1.8,
    spread: 0.25,
    gravity: Object.freeze({ x: 0, y: -4.2, z: 0 }),
    direction1: Object.freeze({ x: -0.75, y: 0.55, z: -0.75 }),
    direction2: Object.freeze({ x: 0.75, y: 1.4, z: 0.75 }),
    color1: Object.freeze({ r: 138 / 255, g: 128 / 255, b: 113 / 255, a: 0.75 }),
    color2: Object.freeze({ r: 64 / 255, g: 62 / 255, b: 60 / 255, a: 0.5 }),
    colorDead: Object.freeze({ r: 60 / 255, g: 58 / 255, b: 56 / 255, a: 0 }),
    additive: false,
  }),
});

export function nativeVector3FromWords(words) {
  if (!Array.isArray(words) || words.length < 3) {
    return { x: 0, y: 0, z: 0 };
  }
  const x = nativeFloat32FromWord(words[0]);
  const y = nativeFloat32FromWord(words[1]);
  const z = nativeFloat32FromWord(words[2]);
  if (![x, y, z].every(Number.isFinite)) {
    return { x: 0, y: 0, z: 0 };
  }
  // Dreamcast native X is negated in Babylon's left-handed coordinate frame.
  return { x: -x, y, z };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function safeFloatWord(word, fallback = 0) {
  if (!Number.isInteger(word)) return fallback;
  const value = nativeFloat32FromWord(word >>> 0);
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Classify a Dreamcast EFPT particle slot into a semantic effect family using
 * the reverse-engineered RGB color, variantWord, and motion characteristics.
 */
export function classifyNativeEfptEffect({
  color,
  variant = 0,
  velocity = { x: 0, y: 0, z: 0 },
} = {}) {
  if (variant === 3) return "debris";
  const r = color?.r ?? 0.9;
  const g = color?.g ?? 0.9;
  const b = color?.b ?? 0.92;
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const warmth = r - b;
  const coolness = b - r;

  if (coolness > 0.08 && luma > 0.5) return "splash";
  if (warmth > 0.06 && luma >= 0.2 && luma <= 0.72) return "dust";
  if (luma < 0.34) return "smoke";
  if (luma >= 0.88 && Math.abs(warmth) < 0.08) return "steam";
  if (Math.hypot(velocity.x, velocity.y, velocity.z) > 2.0) return "splash";
  return "dust";
}

/**
 * Decode a NativeEfptControllerState (0x0047) or NativeEfptPrimaryControllerState
 * (0x0100) slot record into normalized Babylon-ready particle parameters.
 */
export function decodeNativeEfptRecord(
  record,
  { bank = "primary", handle = record?.handle ?? 0 } = {},
) {
  if (!record || typeof record !== "object") return null;

  let firstVectorWords = record.firstVectorWords;
  let secondVectorWords = record.secondVectorWords;
  let active = typeof record.active === "boolean"
    ? record.active
    : bank === "secondary";
  let field64Word = record.field64Word;
  let field68Word = record.field68Word;
  let field72Word = record.field72Word;
  let packedFieldWords = record.packedFieldWords;
  let mode10Word = record.mode10Word;
  let mode11Word = record.mode11Word;
  let mode12Word = record.mode12Word;

  for (const command of record.commands || []) {
    const args = command?.arguments || [];
    if (command.mode === 1) active = true;
    else if (command.mode === 2) active = false;
    else if (command.mode === 6 && args.length >= 6) {
      firstVectorWords = args.slice(0, 3);
      secondVectorWords = args.slice(3, 6);
    } else if (command.mode === 7 && args.length >= 1) {
      field72Word = args[0];
    } else if ((command.mode === 8 || command.mode === 13) && args.length >= 2) {
      field64Word = args[0];
      field68Word = args[1];
    } else if (command.mode === 9 && args.length >= 3) {
      packedFieldWords = args.slice(0, 3);
    } else if (command.mode === 10 && args.length >= 1) {
      mode10Word = args[0];
    } else if (command.mode === 11 && args.length >= 1) {
      mode11Word = args[0];
    } else if (command.mode === 12 && args.length >= 1) {
      mode12Word = args[0];
    }
  }

  const position = nativeVector3FromWords(firstVectorWords);
  const velocity = nativeVector3FromWords(secondVectorWords);
  const rawCount = Number.isInteger(record.countWord) ? record.countWord : 0;
  const capacity = clamp(
    rawCount > 0 ? Math.min(rawCount, NATIVE_EFPT_MAX_CAPACITY) : NATIVE_EFPT_DEFAULT_CAPACITY,
    8,
    NATIVE_EFPT_MAX_CAPACITY,
  );
  const scalar = Math.abs(safeFloatWord(record.scalarWord, 0.08));
  const field72 = Math.abs(safeFloatWord(field72Word, 0));
  const spread = clamp(scalar > 0 ? scalar * 4 : 0.25, 0.05, 2.5);

  // 1ST_READ.BIN 0x0c1c9c30 divides mode 8/13 float pair by 2.0 for half-size.
  const rawSizeA = Math.abs(safeFloatWord(field64Word, 0));
  const rawSizeB = Math.abs(safeFloatWord(field68Word, 0));
  const hasExplicitSize = rawSizeA > 0 || rawSizeB > 0;
  const baseMinSize = hasExplicitSize
    ? clamp(Math.min(rawSizeA || rawSizeB, rawSizeB || rawSizeA) * 0.12, 0.03, 0.55)
    : clamp(0.04 + scalar * 0.5, 0.04, 0.25);
  const baseMaxSize = hasExplicitSize
    ? clamp(Math.max(rawSizeA, rawSizeB) * 0.18, baseMinSize, 0.75)
    : clamp(0.08 + spread * 0.1, baseMinSize, 0.35);

  const alphaByte = Number.isInteger(mode11Word) ? clamp(mode11Word & 0xff, 16, 255) : 140;
  const alpha = alphaByte / 255;
  const color = Array.isArray(packedFieldWords) && packedFieldWords.length >= 3
    ? {
        r: clamp((packedFieldWords[0] & 0xff) / 255, 0, 1),
        g: clamp((packedFieldWords[1] & 0xff) / 255, 0, 1),
        b: clamp((packedFieldWords[2] & 0xff) / 255, 0, 1),
        a: alpha,
      }
    : { r: 0.92, g: 0.92, b: 0.95, a: clamp(alpha, 0.25, 0.65) };

  // Mode 12 sets duration in native 30fps frames (e.g. 8..38 frames).
  const lifetimeFrames = Number.isInteger(mode12Word) && mode12Word > 0
    ? clamp(mode12Word, 4, 180)
    : null;
  const lifetimeSeconds = lifetimeFrames !== null
    ? clamp(lifetimeFrames / NATIVE_EFPT_FPS, 0.15, 4.0)
    : 0.9;

  const variant = Number.isInteger(record.variantWord) ? record.variantWord : 0;
  const effectType = classifyNativeEfptEffect({ color, variant, velocity });
  const preset = NATIVE_PARTICLE_EFFECT_PRESETS[effectType] || NATIVE_PARTICLE_EFFECT_PRESETS.dust;
  const mode10Float = safeFloatWord(mode10Word, NaN);
  const gravity = Number.isFinite(mode10Float) && Math.abs(mode10Float) <= 20
    ? { x: 0, y: mode10Float, z: 0 }
    : { ...preset.gravity };

  return {
    bank,
    handle,
    active,
    effectType,
    variant,
    position,
    velocity,
    capacity,
    spread,
    speedFactor: field72,
    minSize: baseMinSize,
    maxSize: baseMaxSize,
    color,
    alpha,
    lifetimeFrames,
    lifetimeSeconds,
    gravity,
    emitRate: clamp(Math.round(capacity / Math.max(0.25, lifetimeSeconds)), 8, 96),
  };
}

function readOpArgValue(argument) {
  if (Number.isInteger(argument)) return argument >>> 0;
  if (argument && typeof argument === "object" && Number.isInteger(argument.value)) {
    return argument.value >>> 0;
  }
  return null;
}

function readOpVectorWords(argument) {
  if (Array.isArray(argument) && argument.length >= 3) {
    return argument.slice(0, 3).map(value => (Number.isInteger(value) ? value >>> 0 : 0));
  }
  if (Array.isArray(argument?.staticWords) && argument.staticWords.length >= 3) {
    return argument.staticWords.slice(0, 3).map(value => value >>> 0);
  }
  return null;
}

/**
 * Extract structured native particle cue records from a list of compiled native
 * event/cutscene operations (operations 0x0047 and 0x0100).
 */
export function extractNativeParticleCuesFromOperations(operations = []) {
  if (!Array.isArray(operations)) return [];
  const cues = [];
  for (let index = 0; index < operations.length; index += 1) {
    const operation = operations[index];
    if (!operation || typeof operation !== "object") continue;
    const id = operation.semanticId || operation.operationHex || operation.operationId;
    const isPrimary = id === "native-efpt-primary-controller" || id === "0x0100" || id === 0x0100;
    const isSecondary = id === "native-efpt-controller" || id === "0x0047" || id === 0x0047;
    if (!isPrimary && !isSecondary) continue;

    const args = Array.isArray(operation.arguments) ? operation.arguments : [];
    const mode = readOpArgValue(args[0]);
    if (mode === null) continue;

    const bank = isPrimary ? "primary" : "secondary";
    const base = {
      index,
      bank,
      operationHex: isPrimary ? "0x0100" : "0x0047",
      mode,
      frame: Number.isFinite(operation.frame) ? operation.frame : null,
      callFileOffset: operation.callFileOffset ?? null,
    };

    if (mode === 0) {
      const firstVectorWords = readOpVectorWords(args[1]);
      const secondVectorWords = readOpVectorWords(args[2]);
      const countWord = readOpArgValue(args[3]) ?? NATIVE_EFPT_DEFAULT_CAPACITY;
      const scalarWord = readOpArgValue(args[4]) ?? 0;
      const controlWord = readOpArgValue(args[5]) ?? 0;
      const variantWord = isPrimary ? (readOpArgValue(args[6]) ?? 0) : 0;
      const decoded = decodeNativeEfptRecord(
        {
          handle: 0,
          firstVectorWords: firstVectorWords || [0, 0, 0],
          secondVectorWords: secondVectorWords || [0, 0, 0],
          countWord,
          scalarWord,
          controlWord,
          variantWord,
          active: false,
          commands: [],
        },
        { bank, handle: 0 },
      );
      cues.push({
        ...base,
        kind: "create",
        position: decoded.position,
        velocity: decoded.velocity,
        capacity: decoded.capacity,
        spread: decoded.spread,
        variant: decoded.variant,
        effectType: decoded.effectType,
      });
    } else if (mode === 1) {
      cues.push({ ...base, kind: "start", handle: readOpArgValue(args[1]) });
    } else if (mode === 2) {
      cues.push({ ...base, kind: "stop", handle: readOpArgValue(args[1]) });
    } else if (mode === 3) {
      cues.push({ ...base, kind: "release", handle: readOpArgValue(args[1]) });
    } else if (mode === 6) {
      cues.push({
        ...base,
        kind: "transform",
        handle: readOpArgValue(args[1]),
        position: nativeVector3FromWords(readOpVectorWords(args[2])),
        velocity: nativeVector3FromWords(readOpVectorWords(args[3])),
      });
    } else if (mode === 8 || mode === 13) {
      const w0 = readOpArgValue(args[2]) ?? 0;
      const w1 = readOpArgValue(args[3]) ?? 0;
      cues.push({
        ...base,
        kind: "size",
        handle: readOpArgValue(args[1]),
        sizeA: safeFloatWord(w0, 0),
        sizeB: safeFloatWord(w1, 0),
      });
    } else if (mode === 9) {
      const r = (readOpArgValue(args[2]) ?? 255) & 0xff;
      const g = (readOpArgValue(args[3]) ?? 255) & 0xff;
      const b = (readOpArgValue(args[4]) ?? 255) & 0xff;
      cues.push({
        ...base,
        kind: "color",
        handle: readOpArgValue(args[1]),
        color: { r: r / 255, g: g / 255, b: b / 255 },
        rgbBytes: [r, g, b],
        effectType: classifyNativeEfptEffect({
          color: { r: r / 255, g: g / 255, b: b / 255 },
        }),
      });
    } else if (mode === 11) {
      const alphaByte = (readOpArgValue(args[2]) ?? 255) & 0xff;
      cues.push({
        ...base,
        kind: "alpha",
        handle: readOpArgValue(args[1]),
        alphaByte,
        alpha: alphaByte / 255,
      });
    } else if (mode === 12) {
      const frames = readOpArgValue(args[2]) ?? 0;
      cues.push({
        ...base,
        kind: "lifetime",
        handle: readOpArgValue(args[1]),
        lifetimeFrames: frames,
        lifetimeSeconds: frames > 0 ? frames / NATIVE_EFPT_FPS : 0,
      });
    } else if (mode === 15) {
      cues.push({ ...base, kind: "reset" });
    } else {
      cues.push({ ...base, kind: `mode-${mode}`, handle: readOpArgValue(args[1]) });
    }
  }
  return cues;
}

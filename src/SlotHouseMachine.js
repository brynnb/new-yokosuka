export const SLOT_SYMBOLS = Object.freeze([
  Object.freeze({ id: 0, key: "blank", name: "Blank" }),
  Object.freeze({ id: 1, key: "cherry", name: "Cherry" }),
  Object.freeze({ id: 2, key: "bar", name: "BAR" }),
  Object.freeze({ id: 3, key: "super_bar", name: "SUPER BAR" }),
  Object.freeze({ id: 4, key: "green_7", name: "Green 7" }),
  Object.freeze({ id: 5, key: "red_7", name: "Red 7" }),
]);

export const SLOT_STAKES = Object.freeze([1, 5, 10, 20]);
export const SLOT_MAX_LINES = 5;
export const SLOT_TOKEN_EXCHANGE = Object.freeze({
  yenPerUnit: 100,
  tokensPerUnit: 20,
  maxUnitsPerPurchase: 10,
});

export const SLOT_PAYLINES = Object.freeze([
  Object.freeze({ line: 1, name: "Center", rows: Object.freeze([1, 1, 1]) }),
  Object.freeze({ line: 2, name: "Bottom", rows: Object.freeze([2, 2, 2]) }),
  Object.freeze({ line: 3, name: "Top", rows: Object.freeze([0, 0, 0]) }),
  Object.freeze({ line: 4, name: "Diagonal Up", rows: Object.freeze([2, 1, 0]) }),
  Object.freeze({ line: 5, name: "Diagonal Down", rows: Object.freeze([0, 1, 2]) }),
]);

// Exact 28-byte physical reel strips from DSLT/MAPINFO.BIN 0x3858c, 0x385a8, 0x385c4.
export const SLOT_REEL_STRIPS = Object.freeze([
  Object.freeze([0, 5, 0, 2, 0, 4, 0, 3, 0, 1, 0, 2, 0, 5, 0, 3, 0, 4, 0, 1, 0, 2, 0, 5, 0, 2, 0, 0]),
  Object.freeze([0, 5, 0, 1, 0, 3, 0, 4, 0, 2, 0, 3, 0, 5, 0, 1, 0, 4, 0, 2, 0, 3, 0, 5, 0, 1, 0, 0]),
  Object.freeze([0, 5, 0, 3, 0, 2, 0, 5, 0, 1, 0, 4, 0, 2, 0, 5, 0, 3, 0, 4, 0, 1, 0, 5, 0, 3, 0, 0]),
]);

export const SLOT_COMBO_TABLE = Object.freeze([
  0, 111, 222, 223, 232, 233, 322, 323, 332, 333, 444, 445, 454, 455, 544, 545, 554, 0,
]);

export const SLOT_PAYOUT_TABLE = Object.freeze([
  0, 10, 50, 20, 20, 20, 20, 20, 20, 100, 200, 50, 50, 50, 50, 50, 50, 0, 2, 5, 300, 500, 1000, 1500, 3000,
]);

export const SLOT_CERTIFICATE_MILESTONES = Object.freeze([
  Object.freeze({ tokens: 10000, key: "slot_certificate_10000", name: "10,000 Token Certificate" }),
  Object.freeze({ tokens: 50000, key: "slot_certificate_50000", name: "50,000 Token Certificate" }),
]);

const COMBO_INDEX = new Map();
for (let i = 1; i <= 16; i += 1) {
  COMBO_INDEX.set(SLOT_COMBO_TABLE[i], i);
}

export function evaluateSlotLine(s0, s1, s2, lineNum) {
  const code = s0 * 100 + s1 * 10 + s2;
  let idx = COMBO_INDEX.get(code) || 0;
  let isJackpot = false;
  if (code >= 100 && code <= 199) idx = 18;
  if (code >= 110 && code <= 119) idx = 19;
  if (code === 111) idx = 1;
  if (code === 555 && lineNum >= 1 && lineNum <= SLOT_MAX_LINES) {
    idx = 19 + lineNum;
    isJackpot = true;
  }
  return {
    comboCode: code,
    multiplier: SLOT_PAYOUT_TABLE[idx] || 0,
    isJackpot,
  };
}

export function windowFromStops(stopIndices) {
  if (!Array.isArray(stopIndices) || stopIndices.length !== 3) {
    throw new Error("Expected 3 reel stop indices");
  }
  return stopIndices.map((stop, reel) => {
    const strip = SLOT_REEL_STRIPS[reel];
    if (!Number.isInteger(stop) || stop < 0 || stop + 2 >= strip.length) {
      throw new Error(`Invalid stop index ${stop} on reel ${reel}`);
    }
    return [strip[stop], strip[stop + 1], strip[stop + 2]];
  });
}

export function evaluateSlotWindow(stopIndices, linesPlayed = 1, stakePerLine = 1) {
  if (!Number.isInteger(linesPlayed) || linesPlayed < 1 || linesPlayed > SLOT_MAX_LINES) {
    throw new Error(`Invalid linesPlayed: ${linesPlayed}`);
  }
  if (!SLOT_STAKES.includes(stakePerLine)) {
    throw new Error(`Invalid stakePerLine: ${stakePerLine}`);
  }
  const window = windowFromStops(stopIndices);
  const lineWins = [];
  let totalMultiplier = 0;
  let totalPayout = 0;
  let jackpot = false;
  for (let i = 0; i < linesPlayed; i += 1) {
    const payline = SLOT_PAYLINES[i];
    const [r0, r1, r2] = payline.rows;
    const s0 = window[0][r0];
    const s1 = window[1][r1];
    const s2 = window[2][r2];
    const { comboCode, multiplier, isJackpot } = evaluateSlotLine(s0, s1, s2, payline.line);
    if (multiplier > 0) {
      const payout = multiplier * stakePerLine;
      lineWins.push({
        line: payline.line,
        name: payline.name,
        symbols: [s0, s1, s2],
        comboCode,
        multiplier,
        payout,
        isJackpot,
      });
      totalMultiplier += multiplier;
      totalPayout += payout;
      if (isJackpot) jackpot = true;
    }
  }
  return {
    linesPlayed,
    stakePerLine,
    totalBet: linesPlayed * stakePerLine,
    stopIndices: [...stopIndices],
    window,
    lineWins,
    totalMultiplier,
    totalPayout,
    jackpot,
  };
}

export function buildSlotSpinRequest({
  requestId,
  machineId = "dslt-slot-0",
  level = 2,
  linesPlayed = 5,
  stakePerLine = 1,
}) {
  return {
    type: "slot_spin",
    requestId,
    machineId,
    level,
    linesPlayed,
    stakePerLine,
  };
}

export function formatSlotOutcome(result) {
  if (!result || typeof result !== "object") {
    return { headline: "Slot House", detail: "Unavailable", won: false, jackpot: false };
  }
  const totalPayout = Number(result.totalPayout || 0);
  const jackpot = Boolean(result.jackpot);
  if (jackpot) {
    const bonus = result.jackpotPrize?.name ? ` + ${result.jackpotPrize.name}` : "";
    return {
      headline: "JACKPOT!",
      detail: `+${totalPayout} tokens${bonus}`,
      won: true,
      jackpot: true,
    };
  }
  if (totalPayout > 0) {
    return {
      headline: `WIN +${totalPayout} TOKENS`,
      detail: `${(result.lineWins || []).length} winning line(s)`,
      won: true,
      jackpot: false,
    };
  }
  return {
    headline: "NO WIN",
    detail: "Try again",
    won: false,
    jackpot: false,
  };
}

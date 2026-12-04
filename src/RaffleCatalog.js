export const RAFFLE_ROLL_BOUND = 1000;

export const RAFFLE_STORES = Object.freeze([
  Object.freeze({
    id: "tomato_dobuita",
    worldId: "dcbn",
    name: "Tomato Convenience Store (Dobuita)",
    acceptsWinningCan: true,
    hasHolidayOdds: true,
    sourceOffset: "DCBN/MAPINFO.BIN 0x1f728..0x1f9f8",
    tiers: Object.freeze([
      Object.freeze({
        rank: 1,
        label: "1st Prize",
        maxRoll: 9,
        holidayMaxRoll: 19,
        category: "cassette_player",
        playerChoice: true,
        prizes: Object.freeze([
          Object.freeze({ key: "cassette_player_black", name: "Cassette Player (Black)" }),
          Object.freeze({ key: "cassette_player_red", name: "Cassette Player (Red)" }),
          Object.freeze({ key: "cassette_player_silver", name: "Cassette Player (Silver)" }),
        ]),
      }),
      Object.freeze({
        rank: 2,
        label: "2nd Prize",
        maxRoll: 28,
        holidayMaxRoll: 58,
        category: "saturn_game",
        playerChoice: true,
        prizes: Object.freeze([
          Object.freeze({ key: "saturn_hang_on", name: "Hang-On (Sega Saturn)" }),
          Object.freeze({ key: "saturn_space_harrier", name: "Space Harrier (Sega Saturn)" }),
        ]),
      }),
      Object.freeze({
        rank: 3,
        label: "3rd Prize",
        maxRoll: 60,
        holidayMaxRoll: 123,
        category: "cassette_tape",
        playerChoice: true,
        prizes: Object.freeze([
          Object.freeze({ key: "tape_final_take_off", name: "Final Take Off" }),
          Object.freeze({ key: "tape_hang_on", name: "Hang On" }),
          Object.freeze({ key: "tape_magical_sound_shower", name: "Magical Sound Shower" }),
          Object.freeze({ key: "tape_space_harrier", name: "Space Harrier" }),
        ]),
      }),
      Object.freeze({
        rank: 4,
        label: "4th Prize",
        maxRoll: 121,
        holidayMaxRoll: 246,
        category: "rare_capsule",
        playerChoice: true,
        prizes: Object.freeze([
          Object.freeze({ key: "capsule_gacrssc", name: "Super Sonic", model: "G_ITEM_GACRSSCG.MT5" }),
          Object.freeze({ key: "capsule_gacrmet", name: "Metal Sonic", model: "G_ITEM_GACRMETG.MT5" }),
          Object.freeze({ key: "capsule_gach5tr", name: "Hot Dog Truck", model: "G_ITEM_GACH5TRG.MT5" }),
          Object.freeze({ key: "capsule_gacrgbi", name: "B.B. Ultra", model: "G_ITEM_GACRGBIG.MT5" }),
        ]),
      }),
      Object.freeze({
        rank: 5,
        label: "5th Prize",
        maxRoll: 245,
        holidayMaxRoll: 495,
        category: "common_capsule",
        playerChoice: false,
        prizes: Object.freeze([]),
      }),
      Object.freeze({
        rank: 6,
        label: "No Prize",
        maxRoll: 999,
        holidayMaxRoll: 999,
        category: "none",
        playerChoice: false,
        prizes: Object.freeze([]),
      }),
    ]),
  }),
  Object.freeze({
    id: "abe_store",
    worldId: "jabe",
    name: "Abe Store (Sakuragaoka)",
    acceptsWinningCan: true,
    hasHolidayOdds: false,
    sourceOffset: "JABE/MAPINFO.BIN 0x2661e..0x267d0",
    tiers: Object.freeze([
      Object.freeze({
        rank: 0,
        label: "Grand Prize",
        maxRoll: 0,
        holidayMaxRoll: 0,
        category: "rare_capsule",
        playerChoice: false,
        prizes: Object.freeze([
          Object.freeze({ key: "capsule_gacidug", name: "Dural Gold", model: "G_ITEM_GACIDUGG.MT5" }),
        ]),
      }),
      Object.freeze({
        rank: 1,
        label: "1st Prize",
        maxRoll: 9,
        holidayMaxRoll: 9,
        category: "rare_capsule",
        playerChoice: false,
        prizes: Object.freeze([
          Object.freeze({ key: "capsule_gacidus", name: "Dural Silver", model: "G_ITEM_GACIDUSG.MT5" }),
        ]),
      }),
      Object.freeze({
        rank: 2,
        label: "2nd Prize",
        maxRoll: 28,
        holidayMaxRoll: 28,
        category: "rare_capsule",
        playerChoice: false,
        prizes: Object.freeze([
          Object.freeze({ key: "capsule_ykw0201", name: "Mr. Yukawa (Happi)", model: "G_ITEM_YKW0201G.MT5" }),
        ]),
      }),
      Object.freeze({
        rank: 3,
        label: "3rd Prize",
        maxRoll: 60,
        holidayMaxRoll: 60,
        category: "rare_capsule",
        playerChoice: false,
        prizes: Object.freeze([
          Object.freeze({ key: "capsule_ywt0201", name: "Mr. Yukawa (Suit)", model: "G_ITEM_YWT0201G.MT5" }),
        ]),
      }),
      Object.freeze({
        rank: 4,
        label: "4th Prize",
        maxRoll: 121,
        holidayMaxRoll: 121,
        category: "rare_capsule",
        playerChoice: true,
        prizes: Object.freeze([
          Object.freeze({ key: "capsule_gacg360", name: "R-360", model: "G_ITEM_GACG360G.MT5" }),
          Object.freeze({ key: "capsule_gacgsph", name: "Space Harrier", model: "G_ITEM_GACGSPHG.MT5" }),
          Object.freeze({ key: "capsule_gacrren", name: "Rent-A-Hero", model: "G_ITEM_GACRRENG.MT5" }),
          Object.freeze({ key: "capsule_gacrbon", name: "Bonanza Brothers", model: "G_ITEM_GACRBONG.MT5" }),
        ]),
      }),
      Object.freeze({
        rank: 5,
        label: "5th Prize",
        maxRoll: 245,
        holidayMaxRoll: 245,
        category: "common_capsule",
        playerChoice: false,
        prizes: Object.freeze([]),
      }),
      Object.freeze({
        rank: 6,
        label: "No Prize",
        maxRoll: 999,
        holidayMaxRoll: 999,
        category: "none",
        playerChoice: false,
        prizes: Object.freeze([]),
      }),
    ]),
  }),
  Object.freeze({
    id: "harbor_lounge",
    worldId: "mkyu",
    name: "Tomato Convenience Store (Harbor Lounge)",
    acceptsWinningCan: true,
    hasHolidayOdds: false,
    sourceOffset: "MKYU/MAPINFO.BIN 0x390a2..0x39230",
    tiers: Object.freeze([
      Object.freeze({
        rank: 1,
        label: "1st Prize",
        maxRoll: 9,
        holidayMaxRoll: 9,
        category: "cassette_player",
        playerChoice: true,
        prizes: Object.freeze([
          Object.freeze({ key: "cassette_player_black", name: "Cassette Player (Black)" }),
          Object.freeze({ key: "cassette_player_red", name: "Cassette Player (Red)" }),
          Object.freeze({ key: "cassette_player_silver", name: "Cassette Player (Silver)" }),
        ]),
      }),
      Object.freeze({
        rank: 2,
        label: "2nd Prize",
        maxRoll: 28,
        holidayMaxRoll: 28,
        category: "saturn_game",
        playerChoice: true,
        prizes: Object.freeze([
          Object.freeze({ key: "saturn_hang_on", name: "Hang-On (Sega Saturn)" }),
          Object.freeze({ key: "saturn_space_harrier", name: "Space Harrier (Sega Saturn)" }),
        ]),
      }),
      Object.freeze({
        rank: 3,
        label: "3rd Prize",
        maxRoll: 60,
        holidayMaxRoll: 60,
        category: "cassette_tape",
        playerChoice: true,
        prizes: Object.freeze([
          Object.freeze({ key: "tape_final_take_off", name: "Final Take Off" }),
          Object.freeze({ key: "tape_hang_on", name: "Hang On" }),
          Object.freeze({ key: "tape_magical_sound_shower", name: "Magical Sound Shower" }),
          Object.freeze({ key: "tape_space_harrier", name: "Space Harrier" }),
        ]),
      }),
      Object.freeze({
        rank: 4,
        label: "4th Prize",
        maxRoll: 121,
        holidayMaxRoll: 121,
        category: "rare_capsule",
        playerChoice: true,
        prizes: Object.freeze([
          Object.freeze({ key: "capsule_gacs5fr", name: "Forklift Red", model: "G_ITEM_GACS5FRG.MT5" }),
          Object.freeze({ key: "capsule_gacs5fb", name: "Forklift Blue", model: "G_ITEM_GACS5FBG.MT5" }),
          Object.freeze({ key: "capsule_gaco1ku", name: "Crane", model: "G_ITEM_GACO1KUG.MT5" }),
          Object.freeze({ key: "capsule_gaco1fe", name: "Ferry", model: "G_ITEM_GACO1FEG.MT5" }),
        ]),
      }),
      Object.freeze({
        rank: 5,
        label: "5th Prize",
        maxRoll: 245,
        holidayMaxRoll: 245,
        category: "common_capsule",
        playerChoice: false,
        prizes: Object.freeze([]),
      }),
      Object.freeze({
        rank: 6,
        label: "No Prize",
        maxRoll: 999,
        holidayMaxRoll: 999,
        category: "none",
        playerChoice: false,
        prizes: Object.freeze([]),
      }),
    ]),
  }),
]);

export function getRaffleStore(idOrWorld) {
  const key = String(idOrWorld || "").trim().toLowerCase();
  return RAFFLE_STORES.find(
    (store) => store.id === key || store.worldId === key,
  ) || null;
}

export function getRaffleTierOdds(idOrWorld, { holiday = false } = {}) {
  const store = getRaffleStore(idOrWorld);
  if (!store) return [];
  const useHoliday = Boolean(holiday && store.hasHolidayOdds);
  let prev = -1;
  return store.tiers.map((tier) => {
    const limit = useHoliday ? tier.holidayMaxRoll : tier.maxRoll;
    const weight = limit - prev;
    prev = limit;
    return Object.freeze({
      rank: tier.rank,
      label: tier.label,
      category: tier.category,
      weight,
      denominator: RAFFLE_ROLL_BOUND,
      probability: weight / RAFFLE_ROLL_BOUND,
    });
  });
}

export function buildRaffleDrawRequest({
  requestId,
  storeId,
  holiday = false,
  preferredKey = "",
  useWinningCan = false,
}) {
  return {
    type: "raffle_draw",
    requestId,
    storeId,
    holiday: Boolean(holiday),
    ...(preferredKey ? { preferredKey } : {}),
    ...(useWinningCan ? { useWinningCan: true } : {}),
  };
}

export function formatRaffleOutcome(result) {
  if (!result || typeof result !== "object") {
    return { title: "Raffle", subtitle: "Unavailable", won: false };
  }
  if (result.won && result.prize) {
    return {
      title: result.label || "Winner!",
      subtitle: result.prize.name,
      won: true,
      rank: result.rank,
      prize: result.prize,
      choices: Array.isArray(result.choices) ? result.choices : [],
    };
  }
  return {
    title: result.label || "No Prize",
    subtitle: result.message || "Too bad! Better luck next time.",
    won: false,
    rank: result.rank ?? 6,
    prize: null,
    choices: [],
  };
}

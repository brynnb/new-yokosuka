/**
 * Shenmue (Dreamcast) Cassette Player & Collectible Cassette Tape Catalog.
 *
 * Reverse-engineered directly from `1ST_READ.BIN` (item table 0x261470..0x262880
 * and shop/raffle string table 0x26a52c..0x26ab50) and `DCBN/MAPINFO.BIN`.
 * All 28 sound banks map 1:1 to rendered `.ogg` tracks under `/music/`.
 */

export const CASSETTE_SOURCES = Object.freeze({
  TOMATO_STORE: "tomato_convenience_store",
  RAFFLE_3RD_PRIZE: "raffle_3rd_prize",
  HARBOR_LOUNGE: "harbor_lounge",
  HAZUKI_RESIDENCE: "hazuki_residence",
});

export const CASSETTE_SOURCE_LABELS = Object.freeze({
  [CASSETTE_SOURCES.TOMATO_STORE]: "Tomato Convenience Store",
  [CASSETTE_SOURCES.RAFFLE_3RD_PRIZE]: "Tomato / Harbor Raffle (3rd Prize)",
  [CASSETTE_SOURCES.HARBOR_LOUNGE]: "Harbor Lounge",
  [CASSETTE_SOURCES.HAZUKI_RESIDENCE]: "Hazuki Residence",
});

export const CASSETTE_PLAYERS = Object.freeze([
  Object.freeze({
    key: "cassette_player",
    modelId: "PTBS501",
    name: "Cassette Player",
    color: "default",
    source: CASSETTE_SOURCES.HAZUKI_RESIDENCE,
    sourceLabel: "Hazuki Residence (Ryo's Desk Drawer)",
  }),
  Object.freeze({
    key: "cassette_player_black",
    modelId: "PTBS501",
    name: "Cassette Player (Black)",
    color: "black",
    source: CASSETTE_SOURCES.RAFFLE_3RD_PRIZE,
    sourceLabel: "Tomato / Harbor Raffle (1st Prize)",
  }),
  Object.freeze({
    key: "cassette_player_red",
    modelId: "PTBS501",
    name: "Cassette Player (Red)",
    color: "red",
    source: CASSETTE_SOURCES.RAFFLE_3RD_PRIZE,
    sourceLabel: "Tomato / Harbor Raffle (1st Prize)",
  }),
  Object.freeze({
    key: "cassette_player_silver",
    modelId: "PTBS501",
    name: "Cassette Player (Silver)",
    color: "silver",
    source: CASSETTE_SOURCES.RAFFLE_3RD_PRIZE,
    sourceLabel: "Tomato / Harbor Raffle (1st Prize)",
  }),
]);

function tapeEntry({
  index,
  key,
  modelId,
  walkmanLabel,
  name,
  soundBank,
  source,
  priceYen = null,
  defaultOwned = false,
}) {
  return Object.freeze({
    index,
    hexId: `0x${index.toString(16).toUpperCase().padStart(2, "0")}`,
    key,
    modelId,
    walkmanLabel,
    name,
    soundBank,
    audioUrl: `/music/${soundBank}.ogg`,
    source,
    sourceLabel: CASSETTE_SOURCE_LABELS[source] ?? source,
    priceYen,
    defaultOwned,
  });
}

/**
 * Complete 28-tape Shenmue I Dreamcast cassette catalog in native `1ST_READ.BIN`
 * order (`0x00` through `0x1B`).
 */
export const CASSETTE_TAPES = Object.freeze([
  tapeEntry({ index: 0x00, key: "tape_gogo", modelId: "MT2K6GO", walkmanLabel: "GOGO", name: "GoGo", soundBank: "bgm045", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x01, key: "tape_feel_tired_song", modelId: "MT2K6FE", walkmanLabel: "F.T.SONG", name: "Feel Tired Song", soundBank: "bgm021", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x02, key: "tape_hip_de_hop", modelId: "MT2K6HI", walkmanLabel: "HIP.DE.HOP", name: "Hip De Hop", soundBank: "ykm002", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x03, key: "tape_like_a_feeling", modelId: "MT2K6LI", walkmanLabel: "L.FEELING", name: "Like a Feeling", soundBank: "tsm002", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x04, key: "tape_heart_beats", modelId: "MT2K6HA", walkmanLabel: "HEART.B", name: "Heart Beats", soundBank: "ykm003", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x05, key: "tape_flower_girl", modelId: "MT2K6FL", walkmanLabel: "FLOWERGIRL", name: "Flower Girl", soundBank: "bgm016", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x06, key: "tape_antiquity_tree", modelId: "MT2K6AN", walkmanLabel: "A.TREE", name: "Antiquity Tree", soundBank: "bgm015", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x07, key: "tape_dandy_old_man", modelId: "MT2K6DA", walkmanLabel: "D.OLD.MAN", name: "Dandy Old Man", soundBank: "bgm014", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x08, key: "tape_liquor", modelId: "MT2K6JA", walkmanLabel: "LIQUOR", name: "Liquor", soundBank: "bgm047", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x09, key: "tape_linda", modelId: "MT2K6LN", walkmanLabel: "LINDA", name: "Linda", soundBank: "bgm048", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x0a, key: "tape_magical_sound_shower", modelId: "MT20GOR", walkmanLabel: "M.S.SHOWER", name: "Magical Sound Shower", soundBank: "bgm061", source: CASSETTE_SOURCES.RAFFLE_3RD_PRIZE }),
  tapeEntry({ index: 0x0b, key: "tape_hang_on", modelId: "MT20GHO", walkmanLabel: "HANG ON", name: "Hang On", soundBank: "bgm058", source: CASSETTE_SOURCES.RAFFLE_3RD_PRIZE }),
  tapeEntry({ index: 0x0c, key: "tape_space_harrier", modelId: "MT20GSH", walkmanLabel: "S.HARRIER", name: "Space Harrier", soundBank: "bgm057", source: CASSETTE_SOURCES.RAFFLE_3RD_PRIZE }),
  tapeEntry({ index: 0x0d, key: "tape_final_take_off", modelId: "MT20GAB", walkmanLabel: "F.T.OFF", name: "Final Take Off", soundBank: "bgm056", source: CASSETTE_SOURCES.RAFFLE_3RD_PRIZE }),
  tapeEntry({ index: 0x0e, key: "tape_destiny", modelId: "MT20GDY", walkmanLabel: "DESTINY", name: "Destiny", soundBank: "bgm074", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x0f, key: "tape_boz_nov", modelId: "MT20GBZ", walkmanLabel: "BOZ NOV", name: "Boz Nov", soundBank: "bgm075", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x10, key: "tape_be_witch", modelId: "MT20GBW", walkmanLabel: "BE-WITCH", name: "Be-Witch", soundBank: "bgm072", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x11, key: "tape_mjq", modelId: "MT2K6MJ", walkmanLabel: "MJQ", name: "MJQ", soundBank: "bgm010", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x12, key: "tape_harbor_bar", modelId: "MT2K6HL", walkmanLabel: "HARBOR BAR", name: "Harbor Bar", soundBank: "bgm053", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x13, key: "tape_nana", modelId: "MT2K6NA", walkmanLabel: "NANA", name: "NaNa", soundBank: "bgm054", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x14, key: "tape_spider", modelId: "MT2K6SP", walkmanLabel: "SPIDER", name: "Spider", soundBank: "bgm060", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x15, key: "tape_glyfada", modelId: "MT2K6GY", walkmanLabel: "GLYFADA", name: "GLYFADA", soundBank: "bgm092", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x16, key: "tape_yada", modelId: "MT2K6YA", walkmanLabel: "Y.A.D.A", name: "Y.A.D.A.", soundBank: "bgm089", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x17, key: "tape_yokosuka_blues", modelId: "MT2K6YB", walkmanLabel: "Y.BLUES", name: "Yokosuka Blues", soundBank: "bgm090", source: CASSETTE_SOURCES.TOMATO_STORE, priceYen: 300 }),
  tapeEntry({ index: 0x18, key: "tape_strong", modelId: "MT2K6ST", walkmanLabel: "STRONG", name: "Strong", soundBank: "bgm125", source: CASSETTE_SOURCES.HARBOR_LOUNGE, priceYen: 300 }),
  tapeEntry({ index: 0x19, key: "tape_harbor_beats", modelId: "MT2K6HB", walkmanLabel: "HARBOR BTS", name: "Harbor Beats", soundBank: "bgm124", source: CASSETTE_SOURCES.HARBOR_LOUNGE, priceYen: 300 }),
  tapeEntry({ index: 0x1a, key: "tape_shenmue", modelId: "MT2K6MT", walkmanLabel: "SHENMUE", name: "Shenmue", soundBank: "tsm004", source: CASSETTE_SOURCES.HAZUKI_RESIDENCE, defaultOwned: true }),
  tapeEntry({ index: 0x1b, key: "tape_sha_hua", modelId: "MT2K6SM", walkmanLabel: "SHA HUA", name: "Sha Hua", soundBank: "bgm136", source: CASSETTE_SOURCES.HAZUKI_RESIDENCE, defaultOwned: true }),
]);

const TAPE_BY_KEY = new Map(CASSETTE_TAPES.map((tape) => [tape.key, tape]));
const TAPE_BY_BANK = new Map(CASSETTE_TAPES.map((tape) => [tape.soundBank, tape]));
const TAPE_BY_MODEL = new Map(CASSETTE_TAPES.map((tape) => [tape.modelId, tape]));
const PLAYER_BY_KEY = new Map(CASSETTE_PLAYERS.map((player) => [player.key, player]));

export function getCassetteTape(identifier) {
  if (identifier === null || identifier === undefined) return null;
  if (typeof identifier === "number" && Number.isInteger(identifier)) {
    return CASSETTE_TAPES[identifier] ?? null;
  }
  const normalized = String(identifier).trim();
  if (!normalized) return null;
  return (
    TAPE_BY_KEY.get(normalized)
    ?? TAPE_BY_BANK.get(normalized.toLowerCase())
    ?? TAPE_BY_MODEL.get(normalized.toUpperCase())
    ?? null
  );
}

export function getCassettePlayer(key) {
  return PLAYER_BY_KEY.get(String(key ?? "").trim()) ?? null;
}

export function isCassetteTapeKey(key) {
  return TAPE_BY_KEY.has(String(key ?? "").trim());
}

export function isCassettePlayerKey(key) {
  return PLAYER_BY_KEY.has(String(key ?? "").trim());
}

export function getCassetteTapesBySource(source) {
  return CASSETTE_TAPES.filter((tape) => tape.source === source);
}

export function getOwnedCassetteTapes(inventoryItems = [], { includeAll = false } = {}) {
  if (includeAll) return [...CASSETTE_TAPES];
  const ownedKeys = new Set();
  for (const item of inventoryItems ?? []) {
    if (!item) continue;
    const key = typeof item === "string" ? item : item.key;
    const quantity = typeof item === "string" ? 1 : (item.quantity ?? 1);
    if (quantity > 0 && TAPE_BY_KEY.has(key)) ownedKeys.add(key);
  }
  return CASSETTE_TAPES.filter((tape) => tape.defaultOwned || ownedKeys.has(tape.key));
}

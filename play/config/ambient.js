const MUSIC_BASE =
  "https://pub-c3aa1dfd53424ee9af1b87ad19954589.r2.dev/shenmue/music";

function ambientTrack(bank, label) {
  const id = bank.toLowerCase();
  return Object.freeze({
    url: `${MUSIC_BASE}/${id}.ogg`,
    label: `${label} (${bank})`,
    loop: true,
  });
}

function ambientAssignment(track, gain = 1) {
  return Object.freeze({ track, gain });
}

const S2_PROFILES = Object.freeze({
  waterfront: ambientAssignment("amb013", 0.95),
  warehouse: ambientAssignment("amb015", 0.75),
  industrial: ambientAssignment("amb015", 0.85),
  urban: ambientAssignment("amb022", 0.9),
  urbanRooftop: ambientAssignment("amb022", 0.75),
  tranquilHill: ambientAssignment("amb018", 0.85),
  tranquilNature: ambientAssignment("amb018", 0.9),
  tranquilGarden: ambientAssignment("amb019", 0.8),
  templeOrShop: ambientAssignment("amb023", 0.75),
  store: ambientAssignment("amb028", 0.85),
  eatery: ambientAssignment("amb032", 0.85),
  arcade: ambientAssignment("amb042", 0.85),
  bar: ambientAssignment("amb043", 0.85),
  quietInterior: ambientAssignment("amb037", 0.75),
});

export const SHENMUE2_AREA_AMBIENT = Object.freeze({
  // Aberdeen waterfronts & piers
  AB00: S2_PROFILES.waterfront,
  AK00: S2_PROFILES.waterfront,
  AK09: S2_PROFILES.waterfront,
  AR01: S2_PROFILES.waterfront,
  AR02: S2_PROFILES.waterfront,

  // Aberdeen warehouses & interiors
  AKA3: S2_PROFILES.quietInterior,
  AKS0: S2_PROFILES.eatery,
  AKS1: S2_PROFILES.eatery,
  AKT0: S2_PROFILES.warehouse,
  AKT1: S2_PROFILES.warehouse,
  AKT2: S2_PROFILES.warehouse,
  AKT3: S2_PROFILES.warehouse,
  AKY0: S2_PROFILES.warehouse,
  AR03: S2_PROFILES.urban,
  AR09: S2_PROFILES.urban,
  ARA0: S2_PROFILES.bar,
  ARC0: S2_PROFILES.eatery,
  ARM0: S2_PROFILES.templeOrShop,
  ARSF: S2_PROFILES.urbanRooftop,
  ARZ0: S2_PROFILES.store,

  // Wan Chai bustling quarters, Scarlet Hills, Man Mo Temple & interiors
  WB00: S2_PROFILES.tranquilHill,
  WB01: S2_PROFILES.templeOrShop,
  WBBK: S2_PROFILES.tranquilHill,
  WE00: S2_PROFILES.urban,
  WECF: S2_PROFILES.eatery,
  WEG0: S2_PROFILES.arcade,
  WEM1: S2_PROFILES.bar,
  WES1: S2_PROFILES.arcade,
  WESM: S2_PROFILES.templeOrShop,
  WET0: S2_PROFILES.store,
  WK00: S2_PROFILES.urban,
  WK09: S2_PROFILES.urban,
  WKA0: S2_PROFILES.quietInterior,
  WN00: S2_PROFILES.urban,
  WR00: S2_PROFILES.urban,
  WRS2: S2_PROFILES.bar,
  WS00: S2_PROFILES.urban,
  WS09: S2_PROFILES.urban,
  WSG1: S2_PROFILES.quietInterior,
  WSY0: S2_PROFILES.quietInterior,
  WT00: S2_PROFILES.urban,
  WTA0: S2_PROFILES.quietInterior,

  // Kowloon urban districts, gardens, industrial sites & building interiors
  Q100: S2_PROFILES.urban,
  Q109: S2_PROFILES.urban,
  Q200: S2_PROFILES.urban,
  Q300: S2_PROFILES.urban,
  QA22: S2_PROFILES.arcade,
  QB00: S2_PROFILES.quietInterior,
  QBAA: S2_PROFILES.templeOrShop,
  QC00: S2_PROFILES.quietInterior,
  QCAE: S2_PROFILES.warehouse,
  QD00: S2_PROFILES.quietInterior,
  QDKJ: S2_PROFILES.quietInterior,
  QE00: S2_PROFILES.quietInterior,
  QE09: S2_PROFILES.quietInterior,
  QEDJ: S2_PROFILES.quietInterior,
  QEEC: S2_PROFILES.quietInterior,
  QEHI: S2_PROFILES.quietInterior,
  QF39: S2_PROFILES.quietInterior,
  QF40: S2_PROFILES.quietInterior,
  QFHG: S2_PROFILES.quietInterior,
  QFRR: S2_PROFILES.industrial,
  QGBT: S2_PROFILES.tranquilGarden,
  QLBT: S2_PROFILES.urban,
  QR00: S2_PROFILES.urban,
  QR09: S2_PROFILES.urban,
  QRC0: S2_PROFILES.quietInterior,
  QRR0: S2_PROFILES.quietInterior,
  QSFA: S2_PROFILES.industrial,
  QSFB: S2_PROFILES.tranquilGarden,
  QSFC: S2_PROFILES.tranquilHill,
  QSFD: S2_PROFILES.industrial,
  QT09: S2_PROFILES.urban,
  QTB1: S2_PROFILES.industrial,
  QTB2: S2_PROFILES.industrial,
  QTB3: S2_PROFILES.urban,
  QTB4: S2_PROFILES.urban,

  // Guilin tranquil outdoor landscapes & Shenhua's House
  KRH1: S2_PROFILES.tranquilNature,
  KSH1: S2_PROFILES.quietInterior,
  KWM1: S2_PROFILES.tranquilNature,
  KWW1: S2_PROFILES.tranquilNature,
  KRC1: S2_PROFILES.tranquilHill,
  KRM3: S2_PROFILES.tranquilHill,

  // Additional Hong Kong exploration scenes
  TOFB: S2_PROFILES.urban,
  YMQB: S2_PROFILES.urban,
  YTQB: S2_PROFILES.urban,
});

const SHENMUE2_WORLD_AREAS = Object.freeze([
  ["s2", [
    "AK00", "AR02", "AR03", "WB00", "WE00", "WK00", "WN00", "WR00", "WS00", "WT00",
    "AKA3", "AKS0", "AKS1", "AKT0", "AKT1", "AKT2", "AKT3", "AKY0", "AR01", "ARA0",
    "ARC0", "ARM0", "ARSF", "ARZ0", "WB01", "WECF", "WEG0", "WEM1", "WES1", "WESM",
    "WET0", "WKA0", "WRS2", "WSG1", "WSY0", "WTA0",
  ]],
  ["s2d2", [
    "AB00", "AK00", "AR03", "AR02", "ARA0", "AKS1", "AKS0", "AK09", "AKT0", "AKT1",
    "AKT2", "AKT3", "ARZ0", "ARM0", "ARC0", "AR09", "ARSF", "AKA3", "AKY0", "WE00",
    "WS00", "WN00", "WB00", "WK00", "WR00", "WT00", "WRS2", "WSY0", "WTA0", "WS09",
    "WSG1", "WB01", "WECF", "WEG0", "WEM1", "WBBK", "WK09", "WET0", "WES1", "WESM",
    "TOFB", "YMQB", "YTQB",
  ]],
  ["s2d3", [
    "Q300", "QR00", "Q200", "Q100", "QE09", "QGBT", "QSFD", "QTB4", "QDKJ", "QSFA",
    "QTB1", "QD00", "QB00", "QBAA", "QRC0", "QE00", "QTB2", "QRR0", "QA22", "QSFB",
    "QSFC", "QC00", "QCAE", "QTB3", "QF39", "QFRR", "QEDJ", "Q109", "QEEC", "QEHI",
    "QF40", "QFHG", "QLBT", "QR09", "QT09",
  ]],
  ["s2d4", [
    "AB00", "AKS0", "WRS2", "WEG0", "WEM1", "Q300", "Q100", "QGBT", "QSFD", "QSFA",
    "QTB1", "QSFB", "QSFC", "KRH1", "KSH1", "KWM1", "KWW1", "KRC1", "KRM3", "QLBT",
  ]],
]);

export function shenmue2AmbientForWorld(worldId) {
  const normalized = String(worldId || "").trim().toLowerCase();
  const match = normalized.match(/^s2(?:d\d)?([a-z0-9]{4})$/);
  if (!match) return null;
  const area = match[1].toUpperCase();
  if (SHENMUE2_AREA_AMBIENT[area]) return SHENMUE2_AREA_AMBIENT[area];
  if (area.startsWith("K")) return S2_PROFILES.tranquilNature;
  if (area.startsWith("WB")) return S2_PROFILES.tranquilHill;
  if (area.startsWith("AK") || area.startsWith("AB")) return S2_PROFILES.waterfront;
  return S2_PROFILES.urban;
}

const SHENMUE2_WORLD_AMBIENT = Object.freeze(Object.fromEntries(
  SHENMUE2_WORLD_AREAS.flatMap(([prefix, areas]) => (
    areas.map((area) => [`${prefix}${area.toLowerCase()}`, SHENMUE2_AREA_AMBIENT[area]])
  )),
));

export const AMBIENT_MANIFEST = Object.freeze({
  tracks: Object.freeze({
    amb013: ambientTrack("AMB013", "New Yokosuka Harbor"),
    amb015: ambientTrack("AMB015", "Old Warehouse District"),
    amb018: ambientTrack("AMB018", "Yamanose"),
    amb019: ambientTrack("AMB019", "Sakuragaoka"),
    amb022: ambientTrack("AMB022", "Dobuita"),
    amb023: ambientTrack("AMB023", "Antique Shop"),
    amb028: ambientTrack("AMB028", "Tomato Convenience Store"),
    amb032: ambientTrack("AMB032", "Ajiichi Chinese Restaurant"),
    amb037: ambientTrack("AMB037", "Hazuki Residence Interior"),
    amb042: ambientTrack("AMB042", "Slot House"),
    amb043: ambientTrack("AMB043", "MJQ Jazz Bar and Dobuita Bars"),
  }),
  worlds: Object.freeze({
    exterior: ambientAssignment("amb037", 1),
    interior: ambientAssignment("amb037", 1),
    yamanose: ambientAssignment("amb018", 1),
    sakuragaoka: ambientAssignment("amb019", 1),
    dobuita: ambientAssignment("amb022", 1),
    dkty: ambientAssignment("amb023", 1),
    dcbn: ambientAssignment("amb028", 1),
    dcha: ambientAssignment("amb032", 1),
    dslt: ambientAssignment("amb042", 1),
    djaz: ambientAssignment("amb043", 1),
    dbhb: ambientAssignment("amb043", 1),
    dhqb: ambientAssignment("amb043", 1),
    mfsy: ambientAssignment("amb013", 1),
    ma00: ambientAssignment("amb013", 1),
    ma00race: ambientAssignment("amb013", 1),
    mksg: ambientAssignment("amb015", 1),
    ...SHENMUE2_WORLD_AMBIENT,
  }),
});

export const GAME_TICKS_PER_SECOND = 30;

export const EMOTES = Object.freeze([
  {
    id: "scratchHead",
    label: "Scratch Head",
    entry: "AKI_AKI_PORI_ST",
    loop: "AKI_AKI_PORI_LP",
    exit: "AKI_AKI_PORI_EN",
  },
  {
    id: "petCat",
    label: "Pet Cat",
    entry: "AKI_AKI_SAGASU_KAGI_ST",
    loop: "AKI_AKI_SAGASU_KAGI_LP",
    exit: "AKI_AKI_SAGASU_KAGI_EN",
  },
  {
    id: "bow",
    label: "Bow",
    entry: "AKI_AKI_OJIGI_ST",
    loop: "AKI_AKI_OJIGI_LP",
    exit: "AKI_AKI_OJIGI_EN",
  },
  {
    id: "lookUp",
    label: "Look Up",
    entry: "AKI_AKI_LOOKUP_UP",
    loop: "AKI_AKI_LOOKUP_LP",
    exit: "AKI_AKI_LOOKUP_DOWN",
  },
  {
    id: "thinking",
    label: "Thinking",
    entry: "AKI_AKI_THINK_ST",
    loop: "AKI_AKI_THINK_LP",
    exit: "AKI_AKI_THINK_EN",
  },
  {
    id: "crossArms",
    label: "Cross Arms",
    entry: "AKI_AKI_UDEKUMI_ST",
    loop: "AKI_AKI_UDEKUMI_LP",
    exit: "AKI_AKI_UDEKUMI_EN",
  },
  {
    id: "touchForehead",
    label: "Touch Forehead",
    entry: "AKI_AKI_DENWA_TORU",
    loop: "AKI_AKI_DENWA_LP",
    exit: "AKI_AKI_DENWA_OKU",
  },
  {
    id: "cough",
    label: "Cough",
    loop: "AKI_AKI_KAMAE_TUKARE2_LP",
  },
  {
    id: "lyingDown",
    label: "Lying Down",
    loop: "AKI_AKI_SLEEP_BED_LP",
    holdLoopUntilMovement: true,
  },
]);

export const PICKER_EMOTE_IDS = new Set(EMOTES.map((emote) => emote.id));
export const INTERACTION_EMOTES = Object.freeze([
  {
    id: "dobuitaPhoneBook",
    label: "Use telephone book",
    motionFile: "M_D000.MOTN",
    entry: "AKI_TORU_TELBOOK_90_F",
    loop: "AKI_LOOK_TELBOOK_LP_F",
    exit: "AKI_OKU_TELBOOK_90_F",
  },
  {
    id: "dobuitaNoMoney",
    label: "Check pockets",
    motionFile: "M_D000.MOTN",
    loop: "AKI_NAI_OKANE_B_POCKET_F",
  },
  {
    id: "dobuitaGacha",
    label: "Use capsule toy machine",
    motionFile: "M_GACH.MOTN",
    loop: "AKI_ASOBU_GATYA",
    audioCues: {
      loop: [
        {
          frame: 360,
          commandHex: "a9040200",
          bank: "e1gachap",
          evidence: "tools/evidence/d000-gacha-audio.json",
        },
      ],
    },
  },
  {
    id: "vendingDrink",
    preserveEndPosition: true,
    label: "Drink from vending machine",
    motionFile: "M_DJUC.MOTN",
    entry: "AKI_IRERU_COIN",
    loop: "AKI_TORU_JUICE",
    exit: "AKI_NOMU_JUICE",
  },
  {
    id: "vendingCoffee",
    preserveEndPosition: true,
    label: "Drink coffee from vending machine",
    motionFile: "M_DJUC.MOTN",
    entry: "AKI_IRERU_COIN",
    loop: "AKI_TORU_JUICE",
    exit: "AKI_NOMU_JUICE_250",
  },
  {
    id: "cinemaSit",
    label: "Sit in cinema chair",
    loop: "AKI_AKI_SIT_CHAIR_DOWN_LP",
    holdLoopUntilMovement: true,
  },
  // Genkan & Dojo footwear-swap vignettes (MOTION.BIN 0x0536/0x0537/0x04fd/0x04bf, M_JOMO 0x2042).
  // The 225D clips author a +/-0.225 m vertical step matching the JOMO genkan riser.
  {
    id: "genkanPutOnShoes",
    label: "Put on shoes",
    preserveEndPosition: true,
    preserveEndY: true,
    loop: "AKI_HAKU_KUTU_225D_F",
  },
  {
    id: "genkanPutOnShoesAllowance",
    label: "Take allowance and put on shoes",
    motionFile: "M_JOMO.MOTN",
    preserveEndPosition: true,
    preserveEndY: true,
    loop: "AKI_HAKU_L_HUUTOU_ETC_OKODUKAI_F",
  },
  {
    id: "genkanTakeOffShoes",
    label: "Take off shoes",
    preserveEndPosition: true,
    preserveEndY: true,
    loop: "AKI_NUGU_KUTU_225D_F",
  },
  {
    id: "dojoPutOnShoes",
    label: "Put on shoes",
    preserveEndPosition: true,
    loop: "AKI_HAKU_KUTU_F",
  },
  {
    id: "dojoTakeOffShoes",
    label: "Take off shoes",
    loop: "AKI_AKI_NUGU_KUTU",
  },
  // Hazuki Residence everyday world-action vignettes (M_JOMO.MOTN).
  {
    id: "jomoLightCord",
    label: "Pull light cord",
    motionFile: "M_JOMO.MOTN",
    loop: "AKI_HIKU_HIMO_DENTOU",
  },
  {
    id: "jomoWallSwitch",
    label: "Toggle light switch",
    motionFile: "M_JOMO.MOTN",
    loop: "AKI_OSU_SWITCH_KABE",
  },
  {
    id: "jomoDeskLamp",
    label: "Toggle desk lamp",
    motionFile: "M_JOMO.MOTN",
    loop: "AKI_OSU_SWITCH_STAND_45",
  },
  {
    id: "jomoAltarPray",
    label: "Pray at family altar",
    motionFile: "M_JOMO.MOTN",
    entry: "AKI_AKI_SEIZA",
    loop: "AKI_AKI_OGAMU",
    exit: "AKI_AKI_TATU",
  },
  {
    id: "jomoDojoBow",
    label: "Bow at dojo",
    motionFile: "M_JOMO.MOTN",
    loop: "AKI_HAZUKIRYU_REI_SYOUMEN",
  },
  {
    id: "jomoBedSleep",
    label: "Rest on bed",
    motionFile: "M_JOMO.MOTN",
    entry: "AKI_AKI_SLEEP_BED30",
    loop: "AKI_AKI_SLEEP_BED30_LP",
    exit: "AKI_AKI_WAKE_BED30",
    holdLoopUntilMovement: true,
  },
  {
    id: "jomoChairSit",
    label: "Sit on chair",
    motionFile: "M_JOMO.MOTN",
    entry: "AKI_SUWARU_ISU_F",
    loop: "AKI_SUWARU_ISU_LP_F",
    exit: "AKI_TATU_ISU_F",
    holdLoopUntilMovement: true,
  },
  {
    id: "jomoPhoneBook",
    label: "Check telephone book",
    motionFile: "M_JOMO.MOTN",
    entry: "AKI_OPEN_TELBOOK_F",
    loop: "AKI_MEKURU_TELBOOK_LP_F",
    exit: "AKI_OPEN_TELBOOK_LP_F",
  },
  {
    id: "jomoLookDougi",
    label: "Examine training gi",
    motionFile: "M_JOMO.MOTN",
    loop: "AKI_AKI_LOOK_DOUGI",
  },
  {
    id: "jomoPickupLow",
    label: "Inspect item",
    motionFile: "M_JOMO.MOTN",
    loop: "AKI_AKI_TORU_15_F",
  },
  // Dobuita & shop everyday world-action vignettes (M_D000.MOTN / M_FREE.BIN).
  {
    id: "dobuitaDoorKnock",
    label: "Knock on door",
    motionFile: "M_D000.MOTN",
    entry: "AKI_AKI_KNOCK_DOOR_ST_F",
    loop: "AKI_AKI_KNOCK_DOOR_LP_F",
    exit: "AKI_AKI_KNOCK_DOOR_EN_F",
  },
  {
    id: "checkWatch",
    label: "Check wristwatch",
    loop: "AKI_AKI_MIRU_TOKEI",
  },
  {
    id: "jukeboxUse",
    label: "Use jukebox",
    motionFile: "M_FREE.BIN",
    entry: "AKI_IRERU_COIN_JUKE",
    loop: "AKI_OSU_BOTAN_JUKE",
  },
  {
    id: "bunkadoGong",
    label: "Strike gong",
    motionFile: "M_FREE.BIN",
    loop: "AKI_TATAKU_DORA",
  },
  {
    id: "shopRaffleDraw",
    label: "Draw raffle ticket",
    motionFile: "M_FREE.BIN",
    entry: "AKI_HIKU_KUJI_ST_F",
    loop: "AKI_HIKU_KUJI_LP_F",
    exit: "AKI_HIKU_KUJI_EN_F",
  },
  {
    id: "streetPhoneBooth",
    label: "Use telephone booth",
    motionFile: "M_FREE.BIN",
    entry: "AKI_HAIRU_TELBOX_F",
    loop: "AKI_KAIWA_LP_DENWABOX",
    exit: "AKI_DERU_TELBOX_F",
  },
  {
    id: "phoneHazuki",
    label: "Use Hazuki telephone",
    motionFile: "M_FREE.BIN",
    entry: "AKI_TORU_DENWA_HADUKIKE",
    loop: "AKI_KAIWA_LP_DENWA_HADUKIKE",
    exit: "AKI_OKU_DENWA_HADUKIKE",
  },
  {
    id: "phoneCounter",
    label: "Use counter payphone",
    motionFile: "M_FREE.BIN",
    entry: "AKI_TORU_TEL_90_F",
    loop: "AKI_SPEAK_TEL_LP_F",
    exit: "AKI_OKU_TEL_90_F",
  },
  {
    id: "phoneBooth",
    label: "Use booth payphone",
    motionFile: "M_FREE.BIN",
    entry: "AKI_TORU_DENWA_DENWABOX",
    loop: "AKI_KAIWA_LP_DENWABOX",
    exit: "AKI_OKU_DENWA_DENWABOX",
  },
]);
export const RUNTIME_EMOTES = Object.freeze([
  ...EMOTES,
  ...INTERACTION_EMOTES,
]);
export const NETWORK_EMOTE_IDS = new Set([
  ...PICKER_EMOTE_IDS,
  "vendingDrink",
  "vendingCoffee",
  "cinemaSit",
]);
export const EMOTE_BLEND_TICKS = 6;
export const LOCOMOTION_BLEND_SECONDS = 6 / GAME_TICKS_PER_SECOND;
export const LOCOMOTION_STATES = new Set([
  "idle",
  "walk",
  "backpedal",
  "turnLeft",
  "turnRight",
  "run",
  "combatAdvance",
  "combatRetreat",
  "combatStrafeLeft",
  "combatStrafeRight",
]);
export const SEQUENCES = Object.freeze({
  idle: "AKI_AKI_STAND_DOWN_LP",
  walk: "A_WALK_L_02",
  turnLeft: "AKI_AKI_TURN090_L",
  turnRight: "AKI_AKI_TURN090_R",
  run: "AKI_AKI_RUN_MID_LP",
  forkliftSit: "AKI_RIDE_FORKLIFT_LP_F",
  ...Object.fromEntries(RUNTIME_EMOTES.flatMap((emote) => (
    ["entry", "loop", "exit"]
      .filter((phase) => emote[phase])
      .map((phase) => [
        `${emote.id}:${phase}`,
        emote[phase],
      ])
  ))),
});
export const LOCOMOTION_MOTION_FILES = Object.freeze({
  forkliftSit: "M_FREE.BIN",
});

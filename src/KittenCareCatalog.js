export const KITTEN_PROTOCOL_VERSION = 8;
export const MILLIS_PER_GAME_DAY = 86_400_000;

export const KITTEN_NAME_CHOICES = Object.freeze([
  Object.freeze({
    key: "mimi",
    label: "Mimi",
    accepted: true,
    reaction: "Mimi! Because her ears are so cute.",
  }),
  Object.freeze({
    key: "chibi",
    label: "Chibi",
    accepted: true,
    reaction: "Chibi! It suits such a little kitten.",
  }),
  Object.freeze({
    key: "tama",
    label: "Tama",
    accepted: true,
    reaction: "Tama! My sister used to have a cat named Tama here too.",
  }),
  Object.freeze({
    key: "sasuke",
    label: "Sasuke",
    accepted: false,
    reaction: "No way, that's a boy's name! The kitty's a girl.",
  }),
]);

export const KITTEN_FOOD_ITEMS = Object.freeze([
  Object.freeze({ key: "kitten_sliced_fish", name: "Sliced Fish", carePoints: 120, priceYen: 500, source: "Tomato Convenience Store" }),
  Object.freeze({ key: "kitten_canned_tuna", name: "Canned Tuna", carePoints: 45, priceYen: 180, source: "Tomato Convenience Store" }),
  Object.freeze({ key: "kitten_squid_legs", name: "Squid Legs", carePoints: 35, priceYen: 150, source: "Abe Store" }),
  Object.freeze({ key: "kitten_salami", name: "Salami", carePoints: 30, priceYen: 200, source: "Abe Store" }),
  Object.freeze({ key: "kitten_milk", name: "Milk", carePoints: 25, priceYen: 100, source: "Tomato Convenience Store / Hazuki Kitchen" }),
  Object.freeze({ key: "kitten_dried_fish", name: "Dried Fish", carePoints: 15, priceYen: 300, source: "Tomato Convenience Store / Hazuki Kitchen" }),
]);

const AFFECTION_LABELS = Object.freeze({
  shy: "Shy",
  warming_up: "Warming Up",
  friendly: "Friendly",
  devoted: "Devoted",
});

export function lookupKittenNameChoice(raw) {
  let normalized = String(raw || "").trim().toLowerCase();
  if (normalized === "mimiko") normalized = "mimi";
  return KITTEN_NAME_CHOICES.find((choice) => choice.key === normalized) || null;
}

export function lookupKittenFood(key) {
  const normalized = String(key || "").trim().toLowerCase();
  return KITTEN_FOOD_ITEMS.find((item) => item.key === normalized) || null;
}

export function listOwnedKittenFoods(inventory = []) {
  if (!Array.isArray(inventory) || inventory.length === 0) return [];
  const qtyByKey = new Map();
  for (const entry of inventory) {
    const key = String(entry?.key || "").trim().toLowerCase();
    const qty = Number(entry?.quantity || 0);
    if (key && qty > 0) qtyByKey.set(key, qty);
  }
  return KITTEN_FOOD_ITEMS
    .filter((item) => qtyByKey.has(item.key))
    .map((item) => ({ ...item, quantity: qtyByKey.get(item.key) }));
}

export function selectBestOwnedKittenFood(inventory = []) {
  const owned = listOwnedKittenFoods(inventory);
  return owned.length > 0 ? owned[0] : null;
}

export function gameDayFromStoryTimeMs(storyTimeMs) {
  const ms = Number(storyTimeMs);
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.floor(ms / MILLIS_PER_GAME_DAY);
}

export function computeKittenHungerState(kittenState, storyTimeMs = null) {
  const state = kittenState && typeof kittenState === "object" ? kittenState : {};
  const adopted = Boolean(state.adopted);
  const lastFedDay = Number(state.lastFedDay || 0);
  const currentDay = storyTimeMs != null
    ? gameDayFromStoryTimeMs(storyTimeMs)
    : Number(state.currentDay || 0);
  const fedToday = lastFedDay > 0 && currentDay > 0 && lastFedDay >= currentDay;
  const hungry = !adopted && !fedToday;
  return {
    ...state,
    currentDay,
    lastFedDay,
    fedToday,
    hungry,
    adopted,
  };
}

export function buildKittenCareRequest({
  requestId,
  action,
  nameChoice = "",
  foodKey = "",
} = {}) {
  const payload = {
    v: KITTEN_PROTOCOL_VERSION,
    type: "kitten_care",
    requestId: String(requestId || ""),
    action: String(action || "").trim().toLowerCase(),
  };
  if (nameChoice) payload.nameChoice = String(nameChoice);
  if (foodKey) payload.foodKey = String(foodKey);
  return payload;
}

export function formatKittenCareOutcome(result) {
  const state = result?.kitten || null;
  const name = state?.name || "Shrine Kitten";
  const affectionLabel = AFFECTION_LABELS[state?.affectionTier] || "Shy";
  const careCount = Number(state?.careCount || 0);
  const hungry = state ? Boolean(state.hungry) : false;
  const fedToday = state ? Boolean(state.fedToday) : false;
  const statusTag = state?.adopted
    ? "Adopted"
    : fedToday
      ? "Fed today"
      : "Hungry";
  const detail = state
    ? `${name} · ${statusTag} · ${careCount} feeding${careCount === 1 ? "" : "s"} (${affectionLabel})`
    : name;
  const headline = result?.message || detail;
  const bannerText = result?.message && state
    ? `${result.message} [${detail}]`
    : headline;
  return {
    name,
    statusTag,
    affectionLabel,
    careCount,
    hungry,
    fedToday,
    headline,
    detail,
    bannerText,
  };
}

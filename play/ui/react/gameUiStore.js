import { create } from "zustand";

export function isShenmue2World(worldId) {
  return typeof worldId === "string" && worldId.startsWith("s2");
}

export function formatPlayerMoney(value, currency = "yen") {
  const numeric = typeof value === "number"
    ? value
    : Number(String(value ?? "").replace(/HK\$|[$¥,\s]/g, ""));
  if (!Number.isFinite(numeric)) return String(value ?? "—");
  const prefix = currency === "hkd" ? "HK$" : "$";
  return `${prefix}${numeric.toLocaleString("en-US")}`;
}

export function selectHudMoney({ worldId, yen, hkd }) {
  return isShenmue2World(worldId)
    ? formatPlayerMoney(hkd, "hkd")
    : formatPlayerMoney(yen, "yen");
}

export const useGameUiStore = create(() => ({
  playerName: "Player",
  level: 1,
  location: "Hazuki Residence Grounds",
  worldId: null,
  gameTime: "8:30 am · Jun. 9",
  hp: "HP 100 / 100",
  yen: "$0",
  hkd: "HK$0",
}));

export function updateGameUi(values) {
  useGameUiStore.setState(values);
}

import { create } from "zustand";
import { hasPendingModeResume } from "../PlayModeSession.js";
import {
  getEntryTheme,
  setEntryTheme as persistEntryTheme,
} from "../AccountMenuPresentation.js";

export const useAccountStore = create(() => ({
  controller: null,
  screen: hasPendingModeResume() ? "closed" : "entry",
  entryTheme: getEntryTheme(),
  connectionStatus: {
    state: "checking",
    text: "Checking Server...",
  },
  error: "",
  cutsceneOptions: null,
  cutsceneQuery: "",
  selectedCutsceneId: null,
  characters: [],
  selectedCharacter: null,
  justCreatedCharacterId: null,
  characterScreenTransition: null,
  creatorStep: "mode",
  creatorPlayMode: "free_roam",
  deleteTarget: null,
  credentialMode: "login",
}));

export function setAccountEntryTheme(theme) {
  const next = persistEntryTheme(theme);
  useAccountStore.setState({ entryTheme: next });
  return next;
}

export function resetAccountStore() {
  useAccountStore.setState({
    screen: "entry",
    error: "",
    cutsceneOptions: null,
    cutsceneQuery: "",
    selectedCutsceneId: null,
    characters: [],
    selectedCharacter: null,
    justCreatedCharacterId: null,
    characterScreenTransition: null,
    creatorStep: "mode",
    creatorPlayMode: "free_roam",
    deleteTarget: null,
    credentialMode: "login",
  });
}

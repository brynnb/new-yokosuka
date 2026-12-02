import { create } from "zustand";
import { hasPendingModeResume } from "../PlayModeSession.js";

export const useAccountStore = create(() => ({
  controller: null,
  screen: hasPendingModeResume() ? "closed" : "entry",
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
  deleteTarget: null,
  credentialMode: "login",
}));

export function resetAccountStore() {
  useAccountStore.setState({
    screen: "entry",
    error: "",
    cutsceneOptions: null,
    cutsceneQuery: "",
    selectedCutsceneId: null,
    characters: [],
    selectedCharacter: null,
    deleteTarget: null,
    credentialMode: "login",
  });
}

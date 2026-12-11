import {
  MAX_CHARACTER_SLOTS,
  normalizeCharacterNameCapitalization,
  quickPlayConfirmationCount,
  recordQuickPlayConfirmation,
} from "./AccountRules.js";
import {
  resetAccountStore,
  useAccountStore,
} from "./react/accountStore.js";
import { availableCutscene } from "../config/cutscenes.js";
import { graphicsPreferences } from "../../src/rendering/GraphicsPreferences.js";

export function mostRecentlyPlayedCharacter(characters = []) {
  const playedAt = (character) => {
    const parsed = character?.lastLoginAt
      ? Date.parse(character.lastLoginAt)
      : Number.NaN;
    return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
  };
  let selected = characters[0] || null;
  let selectedTime = playedAt(selected);
  for (const character of characters.slice(1)) {
    const candidateTime = playedAt(character);
    if (candidateTime > selectedTime) {
      selected = character;
      selectedTime = candidateTime;
    }
  }
  return selected;
}

export class ReactAccountFlow {
  constructor({
    request,
    register,
    useGuest,
    logout,
    openSettings = () => {},
    playableCharacters,
    sounds = null,
    storage = globalThis.localStorage,
  }) {
    this.request = request;
    this.register = register;
    this.useGuest = useGuest;
    this.logout = logout;
    this.openSettings = openSettings;
    this.playableCharacters = playableCharacters;
    this.sounds = sounds;
    this.storage = storage;
    this.authenticationResolve = null;
    this.characterResolve = null;
    useAccountStore.setState({ controller: this });
  }

  setConnectionStatus(status) {
    useAccountStore.setState({ connectionStatus: status });
  }

  authenticate({ screen = "entry" } = {}) {
    useAccountStore.setState({
      screen,
      error: "",
    });
    return new Promise((resolve) => {
      this.authenticationResolve = resolve;
    });
  }

  showConnecting(copy = "Retrieving your characters from the server.") {
    useAccountStore.setState({ screen: "connecting", connectingCopy: copy });
  }

  chooseCharacter(session) {
    const characters = [...(session.characters || [])];
    useAccountStore.setState({
      screen: "characterSelect",
      characters,
      selectedCharacter: mostRecentlyPlayedCharacter(characters),
      error: "",
    });
    return new Promise((resolve) => {
      this.characterResolve = resolve;
    });
  }

  showSessionEnded(message) {
    useAccountStore.setState({
      screen: "sessionEnded",
      sessionEndedMessage: message
        || "This character was opened in another browser or tab. Only one connection can control a character at a time.",
    });
  }

  #runExitTransition(durationMs, finish) {
    const state = useAccountStore.getState();
    const reducedMotion = globalThis.window?.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    )?.matches;
    if (reducedMotion) {
      finish();
      return;
    }
    if (state.characterScreenTransition === "leaving") return;
    useAccountStore.setState({ characterScreenTransition: "leaving" });
    setTimeout(finish, durationMs);
  }

  showEntry() {
    const screen = useAccountStore.getState().screen;
    const finish = () => {
      useAccountStore.setState({
        screen: "entry",
        characterScreenTransition: null,
        error: "",
      });
    };
    if (screen === "credentials" || screen === "guestWarning" || screen === "cutscenes") {
      this.#runExitTransition(180, finish);
      return;
    }
    finish();
  }

  returnToMainMenu() {
    this.#runExitTransition(180, () => {
      useAccountStore.setState({ characterScreenTransition: null });
      this.logout();
    });
  }

  showCutscenes() {
    useAccountStore.setState({ screen: "cutscenes", error: "" });
  }

  setCutsceneOptions(cutsceneOptions) {
    useAccountStore.setState({ cutsceneOptions, cutsceneQuery: "", selectedCutsceneId: null });
  }

  playCutscene(cutsceneId) {
    const options = useAccountStore.getState().cutsceneOptions;
    const cutscene = options ? options.find(({ id }) => id === cutsceneId) : availableCutscene(cutsceneId);
    if (!cutscene || !this.authenticationResolve) {
      useAccountStore.setState({
        screen: "cutscenes",
        error: cutscene
          ? "The cutscene preview is not ready."
          : "That cutscene is not available.",
      });
      return false;
    }
    const resolve = this.authenticationResolve;
    this.authenticationResolve = null;
    useAccountStore.setState({ selectedCutsceneId: cutscene.id });
    this.showClosed();
    resolve({ kind: "cutscene-preview", cutsceneId: cutscene.id });
    return true;
  }

  showCutsceneError(message) {
    useAccountStore.setState({
      screen: "cutscenes",
      error: message || "The cutscene could not be played.",
    });
  }

  showClosed() {
    useAccountStore.setState({ screen: "closed", error: "" });
  }

  restartAfterLogout() {
    const resolve = this.characterResolve;
    this.characterResolve = null;
    resetAccountStore();
    if (!resolve) return false;
    resolve(null);
    return true;
  }

  showCredentials(mode) {
    useAccountStore.setState({
      screen: "credentials",
      credentialMode: mode,
      error: "",
    });
  }

  async submitCredentials(email, password) {
    const mode = useAccountStore.getState().credentialMode;
    this.showConnecting(
      mode === "login"
        ? "Signing in to your account."
        : "Creating your account.",
    );
    try {
      const session = mode === "login"
        ? await this.request("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        })
        : await this.register(email, password);
      this.#finishAuthentication(session);
    } catch (error) {
      useAccountStore.setState({
        screen: "credentials",
        error: error.message,
      });
    }
  }

  async quickPlay({ confirmed = false } = {}) {
    if (!confirmed && quickPlayConfirmationCount(this.storage) < 3) {
      useAccountStore.setState({ screen: "guestWarning", error: "" });
      return;
    }
    if (confirmed) recordQuickPlayConfirmation(this.storage);
    this.showConnecting("Opening your guest account.");
    try {
      this.#finishAuthentication(await this.useGuest(null));
    } catch (error) {
      useAccountStore.setState({ screen: "entry", error: error.message });
    }
  }

  selectCharacter(character) {
    useAccountStore.setState({
      selectedCharacter: character,
      selectedDestinationWorldId: null,
    });
    this.sounds?.changeCharacter();
  }

  selectDestinationWorld(worldId) {
    const state = useAccountStore.getState();
    const next = state.selectedCharacter?.playMode === "story"
      ? null
      : (worldId || null);
    if (state.selectedDestinationWorldId === next) return;
    useAccountStore.setState({
      selectedDestinationWorldId: next,
    });
    this.sounds?.select?.();
  }

  enterWorldAt(worldId) {
    const selected = useAccountStore.getState().selectedCharacter;
    const next = selected?.playMode === "story"
      ? null
      : (typeof worldId === "string" && worldId.trim() ? worldId.trim() : null);
    useAccountStore.setState({
      selectedDestinationWorldId: next,
    });
    this.sounds?.confirm?.();
    this.enterWorld();
  }

  enterWorld({ skipGraphicsPrompt = false } = {}) {
    const state = useAccountStore.getState();
    const selected = state.selectedCharacter;
    if (!selected || !this.characterResolve) return;
    if (
      !skipGraphicsPrompt
      && !graphicsPreferences.getState().rememberGraphicsMode
    ) {
      const openGraphics = () => {
        useAccountStore.setState({
          screen: "graphicsMode",
          characterScreenTransition: null,
          error: "",
        });
      };
      if (state.screen === "characterSelect") {
        this.#runExitTransition(180, openGraphics);
        return;
      }
      openGraphics();
      return;
    }
    const destinationWorldId = selected.playMode === "story"
      ? null
      : state.selectedDestinationWorldId;
    const launchCharacter = destinationWorldId
      ? {
        ...selected,
        worldId: destinationWorldId,
        selectedDestinationWorldId: destinationWorldId,
        savedWorldId: selected.worldId,
      }
      : selected;
    const resolve = this.characterResolve;
    this.characterResolve = null;
    useAccountStore.setState({
      screen: "closed",
      selectedDestinationWorldId: null,
    });
    resolve(launchCharacter);
  }

  confirmGraphicsMode(mode, { remember = false } = {}) {
    graphicsPreferences.chooseGraphicsMode(mode, { remember });
    this.enterWorld({ skipGraphicsPrompt: true });
  }

  #ryoAvatarIndex() {
    const idx = this.playableCharacters.findIndex(({ id }) => id === "ryo");
    return idx >= 0 ? idx : 0;
  }

  showCharacterCreator() {
    const finish = () => {
      useAccountStore.setState({
        screen: "characterCreate",
        creatorStep: "mode",
        creatorPlayMode: "free_roam",
        creatorAvatarIndex: 0,
        creatorName: "",
        justCreatedCharacterId: null,
        characterScreenTransition: null,
        error: "",
      });
    };
    if (useAccountStore.getState().screen === "characterSelect") {
      this.#runExitTransition(180, finish);
      return;
    }
    finish();
  }

  selectCreatorPlayMode(mode) {
    const playMode = mode === "story" ? "story" : "free_roam";
    const avatarIndex = playMode === "story" ? this.#ryoAvatarIndex() : 0;
    this.#runExitTransition(160, () => {
      useAccountStore.setState({
        creatorPlayMode: playMode,
        creatorStep: "customize",
        creatorAvatarIndex: avatarIndex,
        characterScreenTransition: null,
        error: "",
      });
    });
  }

  backToCreatorMode() {
    this.#runExitTransition(160, () => {
      useAccountStore.setState({
        creatorStep: "mode",
        characterScreenTransition: null,
        error: "",
      });
    });
  }

  setCreatorAvatarIndex(index) {
    if (useAccountStore.getState().creatorPlayMode === "story") return;
    const count = this.playableCharacters.length;
    useAccountStore.setState({
      creatorAvatarIndex: (index + count) % count,
    });
    this.sounds?.changeCharacter();
  }

  setCreatorName(value) {
    useAccountStore.setState({
      creatorName: normalizeCharacterNameCapitalization(value),
    });
  }

  async createCharacter() {
    const state = useAccountStore.getState();
    if (state.characterScreenTransition === "leaving-create") return;
    const playMode = state.creatorPlayMode === "story" ? "story" : "free_roam";
    const avatarIndex = playMode === "story"
      ? this.#ryoAvatarIndex()
      : (state.creatorAvatarIndex || 0);
    const avatar = this.playableCharacters[avatarIndex] || this.playableCharacters[0];
    try {
      let character = await this.request("/api/characters", {
        method: "POST",
        body: JSON.stringify({
          name: state.creatorName,
          avatarId: playMode === "story" ? "ryo" : avatar.id,
        }),
      });
      if (character?.id && character.playMode !== playMode) {
        try {
          const updated = await this.request(`/api/characters/${character.id}/play-mode`, {
            method: "POST",
            body: JSON.stringify({
              mode: playMode,
              revision: character.modeRevision ?? 0,
            }),
          });
          if (updated?.character) character = updated.character;
          else character = { ...character, playMode };
        } catch {
          character = { ...character, playMode };
        }
      }
      const characters = [...state.characters, character];
      this.sounds?.success();
      const reducedMotion = globalThis.window?.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      )?.matches;
      const finish = () => {
        useAccountStore.setState({
          screen: "characterSelect",
          characters,
          selectedCharacter: character,
          justCreatedCharacterId: character.id,
          selectedDestinationWorldId: null,
          characterScreenTransition: null,
          error: "",
        });
      };
      if (reducedMotion) {
        finish();
      } else {
        useAccountStore.setState({
          characterScreenTransition: "leaving-create",
          error: "",
        });
        setTimeout(finish, 210);
      }
    } catch (error) {
      useAccountStore.setState({
        characterScreenTransition: null,
        error: error.validationErrors?.length
          ? error.validationErrors
          : [error.message],
      });
    }
  }

  confirmDelete(character) {
    useAccountStore.setState({
      screen: "deleteCharacter",
      deleteTarget: character,
      error: "",
    });
  }

  async deleteCharacter() {
    const state = useAccountStore.getState();
    const character = state.deleteTarget;
    if (!character) return;
    try {
      await this.request(`/api/characters/${character.id}`, {
        method: "DELETE",
      });
      const characters = state.characters.filter(
        ({ id }) => id !== character.id,
      );
      useAccountStore.setState({
        screen: "characterSelect",
        characters,
        selectedCharacter: characters[0] || null,
        deleteTarget: null,
      });
    } catch (error) {
      useAccountStore.setState({ error: error.message });
    }
  }

  backToCharacterSelect() {
    const state = useAccountStore.getState();
    const reducedMotion = globalThis.window?.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    )?.matches;
    const finish = () => {
      useAccountStore.setState({
        screen: "characterSelect",
        deleteTarget: null,
        justCreatedCharacterId: null,
        characterScreenTransition: null,
        error: "",
      });
    };
    if (
      (state.screen === "characterCreate" || state.screen === "graphicsMode")
      && !reducedMotion
    ) {
      if (state.characterScreenTransition === "leaving-create") return;
      useAccountStore.setState({ characterScreenTransition: "leaving-create" });
      setTimeout(finish, 180);
      return;
    }
    finish();
  }

  canCreateCharacter() {
    return useAccountStore.getState().characters.length
      < MAX_CHARACTER_SLOTS;
  }

  #finishAuthentication(session) {
    const resolve = this.authenticationResolve;
    this.authenticationResolve = null;
    resolve?.(session);
  }
}

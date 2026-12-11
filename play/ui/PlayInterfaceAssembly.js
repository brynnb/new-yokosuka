import { GamepadInput } from "../input/GamepadInput.js";
import { BabylonInputDevice } from "../input/BabylonInputDevice.js";
import { PlayInputRuntime } from "../input/PlayInputRuntime.js";
import { audioPreferences } from "../audio/AudioPreferences.js";
import { gamepadPreferences } from "../input/GamepadPreferences.js";
import { generalPreferences } from "../settings/GeneralPreferences.js";
import { graphicsPreferences } from "../../src/rendering/GraphicsPreferences.js";
import { accountSession } from "../account/AccountSession.js";
import {inventoryWithScrollActions} from './react/inventoryItems.js';
import { DisplayOptions } from "./DisplayOptions.js";
import { PlayUiCoordinator } from "./PlayUiCoordinator.js";
import { TransientNotice } from "./TransientNotice.js";
import { bindSidebarFocusReturn } from "./SidebarFocus.js";
import { queryPlayDom } from "./dom.js";
import { closeArcadeResults, configureArcadeResultsUi, useArcadeResultsStore } from "./react/arcadeResultsStore.js";
import {
  closePlayerDirectory,
  configurePlayerDirectoryUi,
  useChatUiStore,
} from "./react/chatStore.js";
import {
  closeInventory,
  configureInventoryUi,
  openInventory,
  useInventoryStore,
} from "./react/inventoryStore.js";
import {
  closeCassettePlayer,
  configureCassettePlayerUi,
  useCassettePlayerStore,
} from "./react/cassettePlayerStore.js";
import {
  closeJournal,
  configureJournalUi,
  openJournal,
  useJournalStore,
} from "./react/journalStore.js";
import {
  closeSettings,
  configureSettingsUi,
  openSettings,
  useSettingsStore,
} from "./react/settingsStore.js";

export class PlayInterfaceAssembly {
  constructor({
    localDebug,
    getController,
    getMenuSounds,
    getWorldReady,
    getArcadeGames,
    getForkliftMode,
    getPoolRuntime,
    isCombatActive = () => false,
    getCombatInput = () => null,
    onToggleCombat = () => {},
    getStoryQtePresenter = () => null,
    onUnstuck = null,
    onReturnToCharacterSelect = null,
    resetAudio,
    mobileUiQuery = window.matchMedia("(max-width: 850px)"),
  }) {
    this.getArcadeGames = getArcadeGames;
    this.getStoryQtePresenter = getStoryQtePresenter;
    this.onUnstuck = onUnstuck;
    this.onReturnToCharacterSelect = onReturnToCharacterSelect;
    this.mobileUiQuery = mobileUiQuery;
    this.dom = queryPlayDom();
    this.dom.noClipControlRow.hidden = !localDebug;
    this.dom.mobileStuckButton.hidden = !localDebug;
    this.transientNotice = new TransientNotice({
      element: this.dom.transientNotice,
    });
    this.displayOptions = new DisplayOptions(this.dom);
    this.displayOptions.initialize({ debugEnabled: localDebug });
    this.playUi = new PlayUiCoordinator({
      canvas: this.dom.canvas,
      controlHintHud: this.dom.worldControlsHud,
      getBinding: action => generalPreferences.binding(action),
      getMenuRoot: () => this.menuRoot(),
      getMenuSounds,
      // Account menus can open before an avatar/controller exists.
      acquireMovementLock: () => getController()?.acquireMovementLock() || (() => {}),
    });
    this.playInput = new PlayInputRuntime({
      getBinding: action => generalPreferences.binding(action),
    });
    this.configureDebugCopyButtons();
    bindSidebarFocusReturn(this.dom.sidebar, () => this.focusGameSurface());
    bindSidebarFocusReturn(
      this.dom.combatMoveList,
      () => this.focusGameSurface(),
    );
    this.configureMenus({ getMenuSounds, resetAudio });
    this.gamepadInput = this.playInput.attachDevice(new GamepadInput({
      preferences: gamepadPreferences,
      actions: this.playInput.actions,
      onActiveInput: device => this.setActiveInputDevice(device),
      getController,
      isForkliftMounted: () => getForkliftMode()?.driving === true,
      isPoolActive: () => getPoolRuntime()?.active === true,
      isCombatActive,
      getCombatInput,
      isIntroPromptActive: () => Boolean(document.querySelector(".account-intro-prompt")),
      onIntroContinue: () => window.dispatchEvent(new Event("new-yokosuka:gamepad-continue")),
      onToggleCombat,
      isPaused: () => !getWorldReady() || Boolean(getArcadeGames()?.active),
      isMenuActive: () => this.playUi.menuIsActive(),
      isStoryQteActive: () => getStoryQtePresenter()?.storyQteActive === true,
      onStoryQteButton: (code, pressed) => getStoryQtePresenter()?.setStoryQteButton(code, pressed),
      isArcadeQteActive: () => {
        const arcade = getArcadeGames();
        return Boolean(arcade?.active && arcade.game?.id === "qte");
      },
      onArcadeQteInput: action => getArcadeGames()?.handleGamepadInput?.(action),
      onMenuDirection: direction => this.playUi.moveMenuFocus(direction),
      onMenuAccept: () => document.activeElement?.click?.(),
      onMenuBack: () => this.closeTopMenu(),
      onInteract: () => this.playUi.interactAtCanvasCenter(),
      onDialogueAdvance: () => (
        this.playUi.dispatchBoundAction("dialogueAdvance")
      ),
      onOpenNotebook: () => {
        closeInventory();
        openJournal();
      },
      onOpenInventory: () => {
        closeJournal();
        openInventory();
      },
      onOpenMenu: () => {
        closeJournal();
        closeInventory();
        if (useSettingsStore.getState().open) closeSettings();
        else openSettings(this.dom.settingsButton);
      },
      onExitForklift: () => getForkliftMode()?.exit(),
      onPoolDirection: (horizontal, vertical) => {
        getPoolRuntime()?.setGamepadDirection(horizontal, vertical);
      },
      onPoolAction: action => getPoolRuntime()?.handleGamepadAction(action),
    }));
    this.gamepadInput.start();
  }

  setActiveInputDevice(device) {
    this.playUi.setActiveControlHintDevice(device);
    this.getStoryQtePresenter?.()?.setInputDevice?.(device);
  }

  attachEngine(engine) {
    if (this.keyboardInput) return;
    this.keyboardInput = this.playInput.attachDevice(new BabylonInputDevice({
      engine,
      actions: this.playInput.actions,
      onActiveInput: device => this.setActiveInputDevice(device),
    }));
  }

  menuRoot() {
    if (useArcadeResultsStore.getState().open) {
      return document.getElementById("arcade-results-overlay");
    }
    if (useChatUiStore.getState().playerDirectoryOpen) {
      return document.getElementById("online-players-overlay");
    }
    if (useSettingsStore.getState().open) {
      return document.getElementById("settings-overlay");
    }
    if (useJournalStore.getState().open) {
      return document.getElementById("journal-overlay");
    }
    if (useInventoryStore.getState().open) {
      return document.getElementById("inventory-overlay");
    }
    if (useCassettePlayerStore.getState().open) {
      return document.getElementById("cassette-player-overlay");
    }
    if (document.body.classList.contains("account-menu-visible")) {
      return document.getElementById("account-ui-root");
    }
    return null;
  }

  configureDebugCopyButtons() {
    this.bindCopyButton(
      this.dom.copyWorldCoordinates,
      () => this.dom.worldCoordinates.textContent.trim(),
      "Copy coordinates",
    );
    this.bindCopyButton(
      this.dom.copyWorldFacing,
      () => this.dom.worldFacing.dataset.pose || "",
      "Copy facing and camera pose",
    );
  }

  bindCopyButton(button, value, resetTitle) {
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(value());
        button.title = "Copied!";
      } catch {
        button.title = "Copy failed";
      }
      window.setTimeout(() => { button.title = resetTitle; }, 1200);
    });
  }

  configureMenus({ getMenuSounds, resetAudio }) {
    configureArcadeResultsUi({
      onOpen: () => this.playUi.openModal("arcade-results"),
      onClose: () => {
        this.playUi.closeModal("arcade-results");
      },
      onAfterClose: () => {
        if (!this.playUi.menuIsActive()) this.focusGameSurface();
      },
    });
    configureSettingsUi({
      onOpen: () => this.playUi.openModal("settings"),
      onClose: () => {
        this.playUi.closeModal("settings");
        this.focusGameSurface();
      },
      onReset: tab => {
        if (tab === "general") {
          generalPreferences.resetGeneral();
          this.displayOptions.reset();
        } else if (tab === "controls") {
          generalPreferences.resetControls();
        } else if (tab === "gamepad") {
          gamepadPreferences.reset();
        } else if (tab === "graphics") {
          graphicsPreferences.reset();
        } else if (tab === "audio") {
          audioPreferences.reset();
          resetAudio();
        }
      },
      onCheckboxChange: () => getMenuSounds().changeValueQuiet(),
    });
    this.dom.settingsButton.addEventListener("click", event => {
      event.stopPropagation();
      openSettings(this.dom.settingsButton);
    });
    if (this.dom.unstuckButton) {
      this.dom.unstuckButton.addEventListener("click", event => {
        event.stopPropagation();
        const result = this.onUnstuck?.();
        if (result?.recovered) {
          getMenuSounds().confirm();
        } else {
          getMenuSounds().blocked();
        }
        if (result?.message) {
          this.transientNotice.show(result.message, 3200);
        }
        this.focusGameSurface();
      });
    }
    accountSession.setSettingsOpener(openSettings);
    this.onCharacterSelectClick = async event => {
      event.stopPropagation();
      const button = this.dom.characterSelectButton;
      if (!button || button.disabled) return;
      button.disabled = true;
      if (this.dom.logoutButton) this.dom.logoutButton.disabled = true;
      getMenuSounds().move();
      try {
        if (typeof this.onReturnToCharacterSelect === "function") {
          await this.onReturnToCharacterSelect();
        } else {
          await accountSession.returnToCharacterSelect();
        }
      } catch (error) {
        console.error("[Account] return to character select failed", error);
        button.disabled = false;
        if (this.dom.logoutButton) this.dom.logoutButton.disabled = false;
      }
    };
    this.dom.characterSelectButton?.addEventListener(
      "click",
      this.onCharacterSelectClick,
    );
    this.onLogoutClick = async event => {
      event.stopPropagation();
      if (this.dom.logoutButton.disabled) return;
      this.dom.logoutButton.disabled = true;
      if (this.dom.characterSelectButton) {
        this.dom.characterSelectButton.disabled = true;
      }
      getMenuSounds().move();
      try {
        await accountSession.logout();
      } catch (error) {
        console.error("[Account] logout failed", error);
        this.dom.logoutButton.disabled = false;
        if (this.dom.characterSelectButton) {
          this.dom.characterSelectButton.disabled = false;
        }
      }
    };
    this.dom.logoutButton.addEventListener("click", this.onLogoutClick);
    configureJournalUi({
      onOpen: () => {
        this.playUi.openModal("journal");
        getMenuSounds().move();
      },
      onClose: () => {
        this.playUi.closeModal("journal");
        getMenuSounds().move();
        this.focusGameSurface();
      },
      onBlocked: () => getMenuSounds().blocked(),
      onPageBack: () => getMenuSounds().pageBack(),
      onPageForward: () => getMenuSounds().pageForward(),
    });
    this.dom.journalButton.addEventListener("click", event => {
      event.stopPropagation();
      closeInventory();
      openJournal();
    });
    this.dom.inventoryButton.addEventListener("click", event => {
      event.stopPropagation();
      closeJournal();
      openInventory();
    });
    this.dom.collectionButton.addEventListener('click', event => {
      event.stopPropagation();
      closeJournal();
      openInventory('collection');
    });
    configureInventoryUi({
      loadInventory: async signal => {
        const characterId = accountSession.character?.id;
        const modeRevision = accountSession.character?.modeRevision;
        if (!characterId) throw new Error('Enter the world with a character to view inventory.');
        const state = await accountSession.request(`/api/characters/${characterId}/state`, {signal, cache: 'no-store'});
        if (accountSession.character?.id !== characterId || accountSession.character?.modeRevision !== modeRevision)
          throw new Error('Character or play mode changed. Reopen inventory.');
        return inventoryWithScrollActions(state);
      },
      readScroll: async (itemKey,signal) => {
        const {id,modeRevision}=accountSession.character||{};
        if(!id)throw new Error('Enter the world with a character first.');
        const state=await accountSession.request(`/api/characters/${id}/use-item`,{
          method:'POST',signal,body:JSON.stringify({itemKey,modeRevision}),
        });
        signal.throwIfAborted();
        if(accountSession.character?.id!==id||accountSession.character?.modeRevision!==modeRevision||state.character?.modeRevision!==modeRevision)
          throw new Error('Character or play mode changed. Reopen inventory.');
        const items=inventoryWithScrollActions(state);
        // Do not replace live position/time with an HTTP snapshot taken earlier.
        if((state.character.scriptStateRevision??0)>=(accountSession.character.scriptStateRevision??0))
          accountSession.applyWelcome({storyFlags:state.character.storyFlags,scriptStateRevision:state.character.scriptStateRevision},state.inventory);
        return items;
      },
      onOpen: () => {
        this.playUi.openModal("inventory");
        getMenuSounds().move();
      },
      onClose: () => {
        this.playUi.closeModal("inventory");
        getMenuSounds().move();
        this.focusGameSurface();
      },
    });
    configurePlayerDirectoryUi({
      onOpen: () => {
        this.playUi.openModal("player-directory");
        getMenuSounds().move();
      },
      onClose: () => {
        this.playUi.closeModal("player-directory");
        getMenuSounds().move();
        this.focusGameSurface();
      },
    });
    configureCassettePlayerUi({
      onOpen: () => {
        this.playUi.openModal("cassette-player");
        getMenuSounds().move();
      },
      onClose: () => {
        this.playUi.closeModal("cassette-player");
        getMenuSounds().move();
        this.focusGameSurface();
      },
    });
  }

  closeTopMenu() {
    if (useArcadeResultsStore.getState().open) closeArcadeResults();
    else if (useChatUiStore.getState().playerDirectoryOpen) closePlayerDirectory();
    else if (useSettingsStore.getState().open) closeSettings();
    else if (useJournalStore.getState().open) closeJournal();
    else if (useInventoryStore.getState().open) closeInventory();
    else if (useCassettePlayerStore.getState().open) closeCassettePlayer();
    else document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true,
    }));
  }

  focusGameSurface() {
    if (this.getArcadeGames()?.active || this.mobileUiQuery.matches) return false;
    const focused = document.activeElement;
    if (focused?.matches?.("input, textarea, select, [contenteditable='true']")) {
      return false;
    }
    try {
      this.dom.canvas.focus({ preventScroll: true });
      return document.activeElement === this.dom.canvas;
    } catch {
      return false;
    }
  }

  dispose() {
    closeArcadeResults();
    configureArcadeResultsUi({});
    this.dom.characterSelectButton?.removeEventListener(
      "click",
      this.onCharacterSelectClick,
    );
    this.dom.logoutButton.removeEventListener("click", this.onLogoutClick);
    this.playInput.dispose();
    this.playUi.dispose();
  }
}

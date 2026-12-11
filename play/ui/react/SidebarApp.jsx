import { useEffect, useState } from "react";
import { Button, Dialog, Flex, IconButton, ScrollArea, Text } from "@radix-ui/themes";
import "../../styles/ingame-hud.css";

import { AvatarBrowserDialog } from "../../account/react/AvatarBrowserDialog.jsx";
import {
  INTRO_CUTSCENE_SELECTIONS,
  TRAVEL_DESTINATION_GROUPS,
} from "./SidebarData.js";
import {
  chatViewState,
  openPlayerDirectory,
  useChatUiStore,
} from "./chatStore.js";
import { OnlinePlayersDialog } from "./OnlinePlayersDialog.jsx";
import { graphicsPreferences } from "../../../src/rendering/GraphicsPreferences.js";
import {
  focusGameAfterSidebarSelect,
  selectSidebarCharacter,
  selectSidebarCutscene,
  selectSidebarEmote,
  selectSidebarPlayMode,
  selectSidebarStoryWait,
  selectSidebarTravel,
  setSidebarPickerOpen,
  useSidebarStore,
} from "./sidebarStore.js";
import { useJournalStore } from "./journalStore.js";
import { useInventoryStore } from "./inventoryStore.js";
import { useSettingsStore } from "./settingsStore.js";
import { useArcadeResultsStore } from "./arcadeResultsStore.js";
import storyTime from "../../data/story-time-transitions.json" with { type: "json" };

function SidebarToggle() {
  return (
    <IconButton
      className="sidebar-toggle"
      id="sidebar-toggle"
      type="button"
      size="2"
      color="gray"
      variant="soft"
      aria-label="Collapse sidebar"
      aria-expanded="false"
      tabIndex={-1}
    >
      <svg className="sidebar-toggle-collapse" viewBox="0 0 20 20" aria-hidden="true">
        <rect x="2.5" y="3" width="15" height="14" rx="2" />
      </svg>
      <svg className="sidebar-toggle-expand" viewBox="0 0 20 20" aria-hidden="true">
        <rect x="2.5" y="3" width="15" height="14" rx="2" />
      </svg>
    </IconButton>
  );
}

export function SidebarApp() {
  const playMode = useSidebarStore((state) => state.playMode);
  const modeBusy = useSidebarStore((state) => state.modeBusy);
  const modeError = useSidebarStore((state) => state.modeError);
  const openPicker = useSidebarStore((state) => state.openPicker);
  const emotes = useSidebarStore((state) => state.emotes);
  const characters = useSidebarStore((state) => state.characters);
  const activeEmoteId = useSidebarStore((state) => state.activeEmoteId);
  const activeCharacterId = useSidebarStore((state) => state.activeCharacterId);
  const defaultCharacterId = useSidebarStore((state) => state.defaultCharacterId);
  const canUseStoryMode = playMode === "story" || !defaultCharacterId || defaultCharacterId === "ryo";
  const animationDisabled = useSidebarStore((state) => state.animationDisabled);
  const animationDisabledReason = useSidebarStore((state) => state.animationDisabledReason);
  const characterDisabled = useSidebarStore((state) => state.characterDisabled);

  const [graphicsMode, setGraphicsMode] = useState(
    () => graphicsPreferences.getState().graphicsMode,
  );
  useEffect(
    () => graphicsPreferences.subscribe(({ graphicsMode: next }) => setGraphicsMode(next)),
    [],
  );

  const [avatarBrowserOpen, setAvatarBrowserOpen] = useState(false);
  const [cutscenesOpen, setCutscenesOpen] = useState(false);
  const [escMenuOpen, setEscMenuOpen] = useState(false);
  const [activeTravelTab, setActiveTravelTab] = useState(
    () => TRAVEL_DESTINATION_GROUPS[0]?.label || "Shenmue",
  );

  const connectionState = useChatUiStore((state) => state.connectionState);
  const playerCount = useChatUiStore((state) => state.playerCount);
  const {
    connected: multiplayerConnected,
    status: multiplayerStatus,
  } = chatViewState({ connectionState, playerCount });

  const togglePanel = (panel) => {
    setEscMenuOpen(false);
    setCutscenesOpen(false);
    setSidebarPickerOpen(panel, openPicker !== panel);
  };

  const closeAllPanels = () => {
    setSidebarPickerOpen(openPicker || "travel", false);
    setCutscenesOpen(false);
    setEscMenuOpen(false);
    focusGameAfterSidebarSelect();
  };

  // Capture-phase ESC handler: always lets any open dialog, popover, input,
  // arcade game, or modal close FIRST. Only opens the center ESC menu when
  // nothing else is open; closes the center ESC menu when it is open.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== "Escape" || event.repeat) return;
      if (document.body.classList.contains("account-menu-visible")) return;
      if (document.body.classList.contains("account-pending")) return;
      if (document.body.classList.contains("cutscene-active")) return;
      if (document.body.classList.contains("arcade-active")) return;
      if (document.body.classList.contains("dialogue-active")) return;

      if (escMenuOpen) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setEscMenuOpen(false);
        focusGameAfterSidebarSelect();
        return;
      }

      const activeTag = document.activeElement?.tagName;
      if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") {
        return;
      }

      // If any Radix/other dialog is open right now, let it close without opening ESC menu.
      if (
        useSettingsStore.getState().open
        || useJournalStore.getState().open
        || useInventoryStore.getState().open
        || useChatUiStore.getState().playerDirectoryOpen
        || useArcadeResultsStore.getState().open
        || avatarBrowserOpen
        || cutscenesOpen
      ) {
        return;
      }

      // Check only actually visible dialogs (ignore hidden DOM nodes like mobile player-info).
      const visibleDialogs = Array.from(
        document.querySelectorAll(
          '[role="dialog"]:not(.ny-esc-overlay):not(.ny-hotbar-popover), [role="alertdialog"]',
        ),
      ).filter((el) => {
        if (el.closest("[hidden]")) return false;
        if (el.getClientRects().length === 0) return false;
        const style = window.getComputedStyle(el);
        return style.display !== "none" && style.visibility !== "hidden";
      });
      if (visibleDialogs.length > 0) return;

      // Close any open hotbar popover first before opening the ESC center menu.
      if (openPicker) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setSidebarPickerOpen(openPicker, false);
        focusGameAfterSidebarSelect();
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation();
      setEscMenuOpen(true);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [escMenuOpen, openPicker, avatarBrowserOpen, cutscenesOpen]);

  const waitTransitions = storyTime.transitions.filter(
    (target) => target.id.startsWith("s1.wait."),
  );

  return (
    <>
      <SidebarToggle />

      {/* Mobile Menu Button (opens the ESC center menu on touch/narrow viewports) */}
      <button
        id="mobile-menu-button"
        type="button"
        className="ny-mobile-menu-btn menu-framed-surface"
        aria-label="Open menu"
        aria-expanded={escMenuOpen}
        onClick={() => setEscMenuOpen((open) => !open)}
      >
        <span aria-hidden="true">☰</span>
        <span>Menu</span>
      </button>

      {/* Bottom Hotbar */}
      <nav
        className="ny-hotbar menu-framed-surface"
        aria-label="In-game hotbar"
      >
        <button
          id="travel-button"
          type="button"
          className="ny-hotbar-btn"
          aria-expanded={openPicker === "travel"}
          disabled={modeBusy}
          onClick={() => togglePanel("travel")}
        >
          Travel
        </button>

        <button
          id="journal-button"
          type="button"
          className="ny-hotbar-btn"
          aria-haspopup="dialog"
          aria-controls="journal-overlay"
        >
          Notebook
        </button>

        <button
          id="inventory-button"
          type="button"
          className="ny-hotbar-btn"
          aria-haspopup="dialog"
          aria-controls="inventory-overlay"
        >
          Inventory
        </button>

        <button
          id="collection-button"
          type="button"
          className="ny-hotbar-btn"
          aria-haspopup="dialog"
          aria-controls="inventory-overlay"
        >
          Collection
        </button>

        <span className="ny-hotbar-divider" aria-hidden="true" />

        <button
          id="animation-button"
          type="button"
          className="ny-hotbar-btn"
          aria-expanded={openPicker === "animation"}
          disabled={animationDisabled}
          title={animationDisabled ? (animationDisabledReason || "Emotes unavailable") : "Emotes"}
          onClick={() => togglePanel("animation")}
        >
          Emotes
        </button>

        <button
          id="browse-avatars-button"
          type="button"
          className="ny-hotbar-btn"
          disabled={characterDisabled || playMode === "story" || modeBusy}
          title={playMode === "story" ? "Avatar selection is unavailable in Story Mode" : "Browse Avatars"}
          onClick={() => {
            setSidebarPickerOpen("character", false);
            setEscMenuOpen(false);
            setCutscenesOpen(false);
            setAvatarBrowserOpen(true);
          }}
        >
          Avatar
        </button>

        <button
          id="cutscene-button"
          type="button"
          className="ny-hotbar-btn"
          disabled={modeBusy}
          aria-haspopup="dialog"
          aria-controls="cutscenes-overlay"
          aria-expanded={cutscenesOpen}
          onClick={() => {
            setSidebarPickerOpen("travel", false);
            setEscMenuOpen(false);
            setCutscenesOpen(true);
          }}
        >
          Cutscenes
        </button>

        {playMode === "story" && (
          <button
            id="story-wait-button"
            type="button"
            className="ny-hotbar-btn"
            aria-expanded={openPicker === "wait"}
            disabled={modeBusy}
            onClick={() => togglePanel("wait")}
          >
            Wait
          </button>
        )}

        <span className="ny-hotbar-divider" aria-hidden="true" />

        <button
          type="button"
          className="ny-hotbar-btn"
          disabled={!multiplayerConnected}
          aria-haspopup="dialog"
          aria-controls="online-players-overlay"
          title={multiplayerStatus}
          onClick={() => {
            setSidebarPickerOpen("travel", false);
            setEscMenuOpen(false);
            setCutscenesOpen(false);
            openPlayerDirectory();
          }}
        >
          <span
            className="ny-hotbar-status-dot"
            data-state={multiplayerConnected ? "online" : connectionState}
            aria-hidden="true"
          />
          <span>{multiplayerConnected ? `${playerCount} Online` : "Offline"}</span>
        </button>

        <button
          type="button"
          className="ny-hotbar-btn ny-hotbar-btn-menu"
          aria-expanded={escMenuOpen}
          onClick={() => {
            setSidebarPickerOpen("travel", false);
            setCutscenesOpen(false);
            setEscMenuOpen((prev) => !prev);
          }}
        >
          Menu
        </button>
      </nav>

      {/* Travel Centered Dialog (matches Notebook / Inventory panel style, scrollable) */}
      <Dialog.Root
        open={openPicker === "travel"}
        onOpenChange={(nextOpen) => {
          setSidebarPickerOpen("travel", nextOpen);
          if (!nextOpen) focusGameAfterSidebarSelect();
        }}
      >
        <Dialog.Content
          id="travel-overlay"
          className="menu-framed-surface"
          maxWidth="760px"
          aria-describedby={undefined}
        >
          <Flex align="center" justify="between" gap="4">
            <Dialog.Title as="h2" trim="normal" mb="0">
              Travel
            </Dialog.Title>
            <Dialog.Close>
              <IconButton
                type="button"
                color="gray"
                variant="soft"
                aria-label="Close travel"
              >
                ×
              </IconButton>
            </Dialog.Close>
          </Flex>
          <div className="ny-travel-tabs" role="tablist" aria-label="Travel regions">
            {TRAVEL_DESTINATION_GROUPS.map((group) => {
              const active = group.label === activeTravelTab;
              const shortLabel = group.label
                .replace("Shenmue II · Disc ", "S2 Disc ")
                .replace(" exploration", "");
              return (
                <button
                  key={group.label}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-state={active ? "active" : "inactive"}
                  className="ny-travel-tab"
                  onClick={() => setActiveTravelTab(group.label)}
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>
          <ScrollArea
            type="auto"
            scrollbars="vertical"
            mt="3"
            style={{ maxHeight: "min(460px, 58dvh)" }}
          >
            <div className="ny-travel-dialog-body">
              {TRAVEL_DESTINATION_GROUPS.filter(
                (group) => group.label === activeTravelTab,
              ).map((group) => (
                <div key={group.label}>
                  <div className="ny-travel-grid">
                    {group.destinations.map(([worldId, label]) => (
                      <button
                        key={worldId}
                        type="button"
                        role="option"
                        className="ny-panel-option-btn"
                        disabled={modeBusy}
                        onClick={() => {
                          selectSidebarTravel(worldId);
                          focusGameAfterSidebarSelect();
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        </Dialog.Content>
      </Dialog.Root>

      {/* Emotes Popover Panel */}
      {openPicker === "animation" && (
        <section
          id="animation-dropdown"
          className="ny-hotbar-popover menu-framed-surface"
          role="dialog"
          aria-label="Emotes"
        >
          <header className="ny-hotbar-popover-header">
            <h2 className="ny-hotbar-popover-title">Emotes</h2>
            <button
              type="button"
              className="ny-hotbar-popover-close"
              aria-label="Close emotes"
              onClick={closeAllPanels}
            >
              ×
            </button>
          </header>
          <div className="ny-hotbar-popover-body">
            <div className="ny-travel-grid">
              {emotes.map((emote) => (
                <button
                  key={emote.id}
                  type="button"
                  className={`ny-panel-option-btn${emote.id === activeEmoteId ? " is-active" : ""}`}
                  disabled={animationDisabled || modeBusy}
                  onClick={() => {
                    selectSidebarEmote(emote.id);
                    setSidebarPickerOpen("animation", false);
                    focusGameAfterSidebarSelect();
                  }}
                >
                  {emote.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Story Mode Wait Until Popover Panel */}
      {openPicker === "wait" && playMode === "story" && (
        <section
          id="wait-dropdown"
          className="ny-hotbar-popover menu-framed-surface"
          role="dialog"
          aria-label="Wait until"
        >
          <header className="ny-hotbar-popover-header">
            <h2 className="ny-hotbar-popover-title">Wait Until</h2>
            <button
              type="button"
              className="ny-hotbar-popover-close"
              aria-label="Close wait panel"
              onClick={closeAllPanels}
            >
              ×
            </button>
          </header>
          <div className="ny-hotbar-popover-body">
            <div className="ny-travel-grid">
              {waitTransitions.map((target) => (
                <button
                  key={target.id}
                  type="button"
                  role="option"
                  className="ny-panel-option-btn"
                  disabled={modeBusy}
                  onClick={() => {
                    selectSidebarStoryWait(target.id);
                    focusGameAfterSidebarSelect();
                  }}
                >
                  {target.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Cutscenes Modal Dialog (matches Notebook / Inventory panel style) */}
      <Dialog.Root
        open={cutscenesOpen}
        onOpenChange={(nextOpen) => {
          setCutscenesOpen(nextOpen);
          if (!nextOpen) focusGameAfterSidebarSelect();
        }}
      >
        <Dialog.Content
          id="cutscenes-overlay"
          className="menu-framed-surface"
          maxWidth="720px"
          aria-describedby="cutscenes-description"
        >
          <Flex align="center" justify="between" gap="4">
            <Dialog.Title as="h2" trim="normal" mb="0">
              Cutscenes
            </Dialog.Title>
            <Dialog.Close>
              <IconButton
                type="button"
                color="gray"
                variant="soft"
                aria-label="Close cutscenes"
              >
                ×
              </IconButton>
            </Dialog.Close>
          </Flex>
          <Dialog.Description id="cutscenes-description" mt="3" size="2" color="gray">
            Select a story cutscene to replay in the current scene.
          </Dialog.Description>
          <div className="ny-cutscenes-grid">
            {INTRO_CUTSCENE_SELECTIONS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className="ny-panel-option-btn"
                disabled={modeBusy}
                onClick={() => {
                  setCutscenesOpen(false);
                  selectSidebarCutscene(id);
                }}
              >
                <Text as="span">{label}</Text>
              </button>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Root>

      {/* Center ESC Menu (always mounted so #settings-button and #logout-button keep listeners) */}
      <div
        className="ny-esc-overlay"
        hidden={!escMenuOpen}
        role="dialog"
        aria-modal="true"
        aria-label="Game menu"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            closeAllPanels();
          }
        }}
      >
        <div className="ny-esc-panel menu-framed-surface">
          <header className="ny-esc-header">
            <h2 className="ny-esc-title">New Yokosuka</h2>
          </header>

          <div className="ny-esc-section ny-esc-mobile-nav">
            <span className="ny-esc-label">Quick Access</span>
            <div className="ny-esc-mobile-grid">
              <button
                type="button"
                className="ny-panel-option-btn"
                disabled={modeBusy}
                onClick={() => {
                  setEscMenuOpen(false);
                  togglePanel("travel");
                }}
              >
                Travel
              </button>
              <button
                type="button"
                className="ny-panel-option-btn"
                onClick={() => {
                  setEscMenuOpen(false);
                  document.getElementById("journal-button")?.click();
                }}
              >
                Notebook
              </button>
              <button
                type="button"
                className="ny-panel-option-btn"
                onClick={() => {
                  setEscMenuOpen(false);
                  document.getElementById("inventory-button")?.click();
                }}
              >
                Inventory
              </button>
              <button
                type="button"
                className="ny-panel-option-btn"
                onClick={() => {
                  setEscMenuOpen(false);
                  document.getElementById("collection-button")?.click();
                }}
              >
                Collection
              </button>
              <button
                type="button"
                className="ny-panel-option-btn"
                disabled={animationDisabled}
                onClick={() => {
                  setEscMenuOpen(false);
                  togglePanel("animation");
                }}
              >
                Emotes
              </button>
              <button
                type="button"
                className="ny-panel-option-btn"
                disabled={characterDisabled || playMode === "story" || modeBusy}
                onClick={() => {
                  setEscMenuOpen(false);
                  setAvatarBrowserOpen(true);
                }}
              >
                Avatar
              </button>
              <button
                type="button"
                className="ny-panel-option-btn"
                disabled={modeBusy}
                onClick={() => {
                  setEscMenuOpen(false);
                  setCutscenesOpen(true);
                }}
              >
                Cutscenes
              </button>
              {playMode === "story" && (
                <button
                  type="button"
                  className="ny-panel-option-btn"
                  disabled={modeBusy}
                  onClick={() => {
                    setEscMenuOpen(false);
                    togglePanel("wait");
                  }}
                >
                  Wait
                </button>
              )}
              <button
                type="button"
                className="ny-panel-option-btn"
                disabled={!multiplayerConnected}
                onClick={() => {
                  setEscMenuOpen(false);
                  openPlayerDirectory();
                }}
              >
                {multiplayerConnected ? `${playerCount} Online` : "Offline"}
              </button>
            </div>
          </div>

          <div className="ny-esc-section">
            <span className="ny-esc-label">Play Mode</span>
            <div className="ny-esc-segmented menu-framed-surface" role="group" aria-label="Play mode">
              <button
                type="button"
                className="ny-esc-seg-btn"
                aria-pressed={playMode === "story"}
                disabled={modeBusy || !canUseStoryMode}
                title={!canUseStoryMode ? "Story Mode is only available for Ryo characters" : undefined}
                onClick={() => selectSidebarPlayMode("story")}
              >
                Story Mode
              </button>
              <button
                type="button"
                className="ny-esc-seg-btn"
                aria-pressed={playMode === "free_roam"}
                disabled={modeBusy}
                onClick={() => selectSidebarPlayMode("free_roam")}
              >
                Free Roam
              </button>
            </div>
            {modeBusy && <p className="ny-esc-note" role="status">Saving and changing mode…</p>}
            {modeError && <p className="ny-esc-error" role="alert">{modeError}</p>}
            {playMode === "story" && (
              <p className="ny-esc-note">Ryo · Personal story and clock</p>
            )}
            {!canUseStoryMode && (
              <p className="ny-esc-note">Story Mode is only available for Ryo characters.</p>
            )}
          </div>

          <div className="ny-esc-section">
            <span className="ny-esc-label">Graphics</span>
            <div
              id="graphics-mode-toggle"
              className="ny-esc-segmented menu-framed-surface"
              role="group"
              aria-label="Graphics mode"
            >
              <button
                type="button"
                className="ny-esc-seg-btn"
                aria-pressed={graphicsMode === "classic"}
                onClick={() => graphicsPreferences.setGraphicsMode("classic")}
              >
                Classic
              </button>
              <button
                type="button"
                className="ny-esc-seg-btn"
                aria-pressed={graphicsMode === "enhanced"}
                onClick={() => graphicsPreferences.setGraphicsMode("enhanced")}
              >
                Enhanced
              </button>
            </div>
          </div>

          <div className="ny-esc-actions">
            <Button
              type="button"
              variant="soft"
              data-tone="olive"
              className="account-control menu-panel-button ny-esc-action-btn"
              onClick={closeAllPanels}
            >
              Resume
            </Button>
            <Button
              id="settings-button"
              data-settings-trigger
              type="button"
              variant="soft"
              data-tone="olive"
              className="account-control menu-panel-button ny-esc-action-btn"
              aria-haspopup="dialog"
              aria-controls="settings-overlay"
              onClick={() => setEscMenuOpen(false)}
            >
              Settings
            </Button>
            <Button
              id="unstuck-button"
              type="button"
              variant="soft"
              data-tone="olive"
              className="account-control menu-panel-button ny-esc-action-btn"
              onClick={() => setEscMenuOpen(false)}
            >
              Unstuck
            </Button>
            <Button
              id="character-select-button"
              type="button"
              variant="soft"
              data-tone="olive"
              className="account-control menu-panel-button ny-esc-action-btn"
            >
              Character Select
            </Button>
            <Button
              id="logout-button"
              type="button"
              variant="soft"
              data-tone="burgundy"
              className="account-control menu-panel-button ny-esc-action-btn"
            >
              Log Out
            </Button>
          </div>
        </div>
      </div>

      <AvatarBrowserDialog
        characters={characters}
        selectedId={activeCharacterId}
        open={avatarBrowserOpen}
        onOpenChange={setAvatarBrowserOpen}
        onCloseAutoFocus={focusGameAfterSidebarSelect}
        onSelect={(character) => {
          selectSidebarCharacter(character.id);
          setAvatarBrowserOpen(false);
        }}
        dark
        title="Browse Avatars"
        description="Choose a temporary appearance for this session."
      />
      <OnlinePlayersDialog />
    </>
  );
}

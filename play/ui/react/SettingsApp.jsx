import {
  AlertDialog,
  Box,
  Button,
  Dialog,
  Flex,
  ScrollArea,
  Select,
  Tabs,
} from "@radix-ui/themes";
import { useEffect, useRef, useState } from "react";
import menuPreviewUrl from '../../assets/account/menu-yokosuka-harbor-sunset.png?url';
import logoUrl from '../../assets/account/new-yokosuka-logo.png?url';
import { SettingsCategoryIcon, SettingsHelpContext } from './SettingsControls.jsx';
import '../../styles/settings-menu.css';
import '../../styles/menu-panel-button.css';

import { useAccountStore } from "../../account/react/accountStore.js";
import { generalPreferences } from "../../settings/GeneralPreferences.js";
import {
  AudioSettings,
  ControlsSettings,
  GamepadSettings,
  GeneralSettings,
  GraphicsSettings,
} from "./SettingsPanels.jsx";
import {
  closeSettings,
  resetSettings,
  settingsCheckboxChanged,
  settingsValueChanged,
  useSettingsStore,
} from "./settingsStore.js";

const TABS = ["general", "controls", "gamepad", "graphics", "audio"];
const SECTION_HELP = {
  general: 'Adjust dialogue captions, spoken dialogue, and the information shown on screen.',
  controls: 'Tune mouse sensitivity and choose your keyboard bindings. Select a binding, then press its new key.',
  gamepad: 'Choose a connected controller and adjust movement, camera sensitivity, and deadzones.',
  graphics: 'Balance visual detail and performance using the rendering options below.',
  audio: 'Balance music, ambience, dialogue, and sound effects. Each channel can be adjusted separately.',
};

function tabLabel(tab) {
  return tab[0].toUpperCase() + tab.slice(1);
}

export function SettingsApp() {
  const open = useSettingsStore((state) => state.open);
  const activeTab = useSettingsStore((state) => state.activeTab);
  const returnFocus = useSettingsStore((state) => state.returnFocus);
  const returnFocusRef = useRef(null);
  const inGame = useAccountStore((state) => state.screen === "closed");
  const resetCancelRef = useRef(null);
  const [generalState, setGeneralState] = useState(
    () => generalPreferences.getState(),
  );
  const [capturingBinding, setCapturingBinding] = useState(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [settingHelp, setSettingHelp] = useState(null);

  useEffect(
    () => generalPreferences.subscribe(setGeneralState),
    [],
  );

  useEffect(() => {
    const hideAccountMenu = open && !inGame;
    document.body.classList.toggle(
      "account-settings-open",
      hideAccountMenu,
    );
    // Restore only after the account menu is visible and the dialog has released
    // its focus trap. Focusing synchronously in the store targets hidden DOM.
    let focusFrame;
    if (open) {
      returnFocusRef.current = returnFocus;
    } else if (returnFocusRef.current) {
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      focusFrame = requestAnimationFrame(() => {
        if (target.isConnected) target.focus({ preventScroll: true });
      });
    }
    return () => {
      if (focusFrame !== undefined) cancelAnimationFrame(focusFrame);
      document.body.classList.remove("account-settings-open");
    };
  }, [inGame, open, returnFocus]);

  useEffect(() => {
    if (!open) {
      setCapturingBinding(null);
      setConfirmingReset(false);
      setSettingHelp(null);
      return;
    }
    requestAnimationFrame(() => {
      const desktopTab = document.getElementById(
        `settings-${activeTab}-tab`,
      );
      const focusTarget = desktopTab?.getClientRects().length
        ? desktopTab
        : document.getElementById("settings-section-select");
      focusTarget?.focus();
    });
  }, [open]);

  const changeTab = (tab) => {
    setSettingHelp(null);
    if (tab !== activeTab) settingsValueChanged();
    useSettingsStore.setState({ activeTab: tab });
  };

  const captureKey = (event, action) => {
    if (capturingBinding !== action) return;
    if (event.code === "Escape" || event.code === "Tab") {
      if (event.code === "Escape") event.preventDefault();
      setCapturingBinding(null);
      return;
    }
    if (
      event.code.startsWith("Control")
      || event.code.startsWith("Alt")
      || event.code.startsWith("Meta")
    ) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    generalPreferences.setBinding(action, event.code);
    setCapturingBinding(null);
    settingsCheckboxChanged();
  };

  const closeFromEscape = (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (confirmingReset) {
      setConfirmingReset(false);
    } else if (capturingBinding) {
      setCapturingBinding(null);
    } else {
      closeSettings();
    }
  };

  return (
    <>
      <Dialog.Root
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeSettings();
        }}
      >
        <Dialog.Content
          id="settings-overlay"
          forceMount
          className={[
            "settings-dialog-frame settings-menu",
          ].join(" ")}
          maxWidth="none"
          aria-describedby="settings-description"
          onEscapeKeyDown={closeFromEscape}
          onPointerDownOutside={(event) => {
            const target = event.detail.originalEvent.target;
            if (target?.closest?.("[data-settings-trigger]")) {
              event.preventDefault();
            }
          }}
        >
          <header className="settings-menu-header">
            <div className="settings-menu-logo" role="img" aria-label="New Yokosuka"
              style={{ maskImage: `url("${logoUrl}")` }} />
            <button className="settings-menu-back" onClick={closeSettings}>← Go Back</button>
            <Dialog.Title
              id="settings-title"
              as="h2"
              size="5"
              trim="normal"
              mb="0"
            >
              Settings
            </Dialog.Title>
            <Dialog.Description
              id="settings-description"
              size="2"
              color="gray"
              mt="1"
            >
              Adjust controls, graphics, audio, and display options.
            </Dialog.Description>
          </header>
          <Tabs.Root
            value={activeTab}
            className="settings-menu-tabs"
            onValueChange={changeTab}
          >
            <Box display={{ initial: "block", sm: "none" }}>
              <Select.Root value={activeTab} onValueChange={changeTab}>
                <Select.Trigger
                  id="settings-section-select"
                  aria-label="Settings section"
                  style={{ width: "100%" }}
                />
                <Select.Content className="settings-menu-select-content" position="popper">
                  {TABS.map((tab) => (
                    <Select.Item value={tab} key={tab}>
                      {tabLabel(tab)}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Box>
            <Box display={{ initial: "none", sm: "block" }}>
              <Tabs.List aria-label="Settings sections" size="2">
                {TABS.map((tab) => (
                  <Tabs.Trigger
                    id={`settings-${tab}-tab`}
                    value={tab}
                    key={tab}
                  >
                    <SettingsCategoryIcon category={tab} />{tabLabel(tab)}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
            </Box>
            <div className="settings-menu-layout">
            <SettingsHelpContext.Provider value={setSettingHelp}>
            <section className="settings-menu-options menu-framed-surface" aria-label={`${tabLabel(activeTab)} settings`}>
            <ScrollArea
              type="auto"
              scrollbars="vertical"
              style={{ flex: 1, minHeight: 0 }}
            >
              <Box className="settings-menu-fields">
                <h3 className="settings-menu-section-title">{tabLabel(activeTab)}</h3>
                <Tabs.Content value="general" forceMount>
                  <Box
                    style={{
                      display: activeTab === "general" ? "block" : "none",
                    }}
                  >
                    <GeneralSettings generalState={generalState} />
                  </Box>
                </Tabs.Content>
                <Tabs.Content value="controls" forceMount>
                  <Box
                    style={{
                      display: activeTab === "controls" ? "block" : "none",
                    }}
                  >
                    <ControlsSettings
                      capturingBinding={capturingBinding}
                      generalState={generalState}
                      setCapturingBinding={setCapturingBinding}
                      captureKey={captureKey}
                    />
                  </Box>
                </Tabs.Content>
                <Tabs.Content value="audio" forceMount>
                  <Box
                    style={{
                      display: activeTab === "audio" ? "block" : "none",
                    }}
                  >
                    <AudioSettings />
                  </Box>
                </Tabs.Content>
                <Tabs.Content value="graphics" forceMount>
                  <Box
                    style={{
                      display: activeTab === "graphics" ? "block" : "none",
                    }}
                  >
                    <GraphicsSettings />
                  </Box>
                </Tabs.Content>
                <Tabs.Content value="gamepad" forceMount>
                  <Box
                    style={{
                      display: activeTab === "gamepad" ? "block" : "none",
                    }}
                  >
                    <GamepadSettings />
                  </Box>
                </Tabs.Content>
              </Box>
            </ScrollArea>
          <Flex className="settings-menu-actions" gap="3" align="center" justify="end" wrap="wrap">
            <p>Changes are saved automatically.</p>
            <Button
              id="settings-reset"
              className="menu-panel-button"
              type="button"
              variant="soft"
              onClick={() => setConfirmingReset(true)}
            >
              Reset {tabLabel(activeTab)} Defaults
            </Button>
            <Button
              id="settings-done"
              className="menu-panel-button"
              data-tone="olive"
              type="button"
              variant="soft"
              onClick={closeSettings}
            >
              Done
            </Button>
          </Flex>
            </section>
            </SettingsHelpContext.Provider>
            <aside className="settings-menu-description menu-framed-surface">
              <img src={menuPreviewUrl} alt="Yokosuka harbor at sunset" />
              <h3>{settingHelp?.title ?? tabLabel(activeTab)}</h3>
              <p>{settingHelp?.description ?? SECTION_HELP[activeTab]}</p>
              <p className="settings-menu-help">Point to a setting or focus its control to learn more.</p>
            </aside>
            </div>
          </Tabs.Root>
        </Dialog.Content>
      </Dialog.Root>

      <AlertDialog.Root
        open={confirmingReset}
        onOpenChange={setConfirmingReset}
      >
        <AlertDialog.Content
          className={[
            "settings-reset-dialog account-menu-card-parchment settings-menu-reset",
          ].filter(Boolean).join(" ")}
          maxWidth="420px"
        >
          <AlertDialog.Title>
            Reset {tabLabel(activeTab)} settings?
          </AlertDialog.Title>
          <AlertDialog.Description size="2">
            This restores only the settings in the {tabLabel(activeTab)} tab
            to their defaults. Settings in the other tabs won’t change.
          </AlertDialog.Description>
          <Flex gap="3" mt="5" justify="end">
            <AlertDialog.Cancel>
              <Button
                ref={resetCancelRef}
                className="menu-panel-button"
                type="button"
                variant="soft"
              >
                Cancel
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action>
              <Button
                type="button"
                className="menu-panel-button"
                data-tone="olive"
                variant="soft"
                onClick={() => {
                  resetSettings(activeTab);
                  setConfirmingReset(false);
                }}
              >
                Reset {tabLabel(activeTab)}
              </Button>
            </AlertDialog.Action>
          </Flex>
        </AlertDialog.Content>
      </AlertDialog.Root>
    </>
  );
}

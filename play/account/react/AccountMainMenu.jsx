import { forwardRef, useEffect, useRef, useState } from "react";
import { Button, Dialog, Flex } from "@radix-ui/themes";
import { AccountMenuKeyboard } from "../AccountMenuKeyboard.js";
import { openSettings, useSettingsStore } from "../../ui/react/settingsStore.js";
import logoUrl from "../../assets/account/new-yokosuka-logo.png?url";
import "../../styles/account-main-menu.css";
import "../../styles/menu-panel-button.css";

const MenuPanelButton = forwardRef(function MenuPanelButton({ tone = "burgundy", className = "", ...props }, ref) {
  return <Button {...props} ref={ref} variant="soft" data-tone={tone}
    className={`menu-panel-button ${className}`.trim()} />;
});

// Adapted from TerraSunder's landing-menu composition. Keep presentation here;
// authentication, status polling, sound, and navigation stay with their owners.
function MenuAction({ children, actionRef, ...props }) {
  return (
    <button {...props} ref={actionRef} type="button" className="account-control account-menu-action"
      onPointerEnter={event => {
        if (event.pointerType !== "touch" && !event.currentTarget.disabled) {
          event.currentTarget.focus({ preventScroll: true });
        }
      }}>
      <span className="account-menu-label"><span className="account-menu-highlight" aria-hidden="true" />{children}</span>
    </button>
  );
}

export function AccountMainMenu({ controller, status, onClose, children }) {
  const menuRef = useRef(null);
  const firstAction = useRef(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const settingsOpen = useSettingsStore(state => state.open);
  useEffect(() => {
    const keyboard = new AccountMenuKeyboard({ overlay: menuRef.current, sounds: controller?.sounds });
    firstAction.current?.focus({ preventScroll: true });
    return () => keyboard.dispose();
  }, [controller]);
  useEffect(() => {
    const closeOnEscape = event => {
      // Let the portalled dialog/Settings own Escape and restore trigger focus.
      if (event.key !== "Escape" || settingsOpen || infoOpen) return;
      event.preventDefault();
      event.stopPropagation();
      controller?.sounds?.confirm();
      onClose?.();
    };
    window.addEventListener("keydown", closeOnEscape, true);
    return () => window.removeEventListener("keydown", closeOnEscape, true);
  }, [controller, onClose, settingsOpen, infoOpen]);
  const actions = [
    ["Quick Play", "play", () => controller?.quickPlay()],
    ["Sign In", "login", () => controller?.showCredentials("login")],
    ["Create Account", "account", () => controller?.showCredentials("register")],
    ["Settings", "settings", event => openSettings(event.currentTarget)],
    ["Back", "back", onClose],
  ];
  return (
    <section className="account-gate account-main-menu" ref={menuRef} aria-label="New Yokosuka main menu"
      onClick={event => {
        if (event.target.closest("button:not(:disabled), a[href]")) controller?.sounds?.confirm();
      }}>
      <div className="account-menu-logo" role="img" aria-label="New Yokosuka"
        style={{ '--menu-logo-mask': `url("${logoUrl}")` }} />
      <div className="account-menu-content">
        <nav className="account-menu-navigation" aria-label="Main navigation">
          {actions.map(([label, id, action], index) => (
            <MenuAction key={id} actionRef={index === 0 ? firstAction : null}
              disabled={!controller && index < 3} onClick={action}
              data-settings-trigger={id === "settings" ? "" : undefined}>{label}</MenuAction>
          ))}
        </nav>
        <aside className="account-menu-panels" aria-label="Game information">
          <section className="account-menu-card account-menu-card-parchment account-menu-server">
            <h2 data-state={status.state} aria-live="polite">{status.text}</h2>
            {status.state === 'connected' && status.world && <>
              <p className="account-menu-world-time">{status.world.time}</p>
              <p className="account-menu-world-date">{status.world.date}</p>
            </>}
          </section>
          <section className="account-menu-card account-menu-card-welcome menu-framed-surface">
            <h1>Welcome to<br />New Yokosuka</h1>
            <p>Explore the worlds of Shenmue I and II in your browser. Meet other players, visit the arcade, and race some forklifts!</p>
            <div className="account-menu-card-actions">
              <Dialog.Root open={infoOpen} onOpenChange={setInfoOpen}>
                <Dialog.Trigger><MenuPanelButton className="account-control">More Info</MenuPanelButton></Dialog.Trigger>
                <Dialog.Content className="account-menu-about account-menu-card-parchment" maxWidth="660px">
                  <Dialog.Title className="account-menu-dialog-title">About New Yokosuka</Dialog.Title>
                  <Dialog.Description>New Yokosuka is a fan-made multiplayer recreation of the worlds of Shenmue I and II. Shenmue is SEGA’s adventure series, first released in Japan in 1999 for the Dreamcast.</Dialog.Description>
                  <p>Explore, talk to characters, drive forklifts, and play arcade games. The project is still in development; story progression is not yet available.</p>
                  <Flex justify="end"><Dialog.Close><MenuPanelButton tone="olive">Close</MenuPanelButton></Dialog.Close></Flex>
                </Dialog.Content>
              </Dialog.Root>
              <MenuPanelButton asChild tone="olive"><a href="https://discord.gg/vH4GPChWKY" target="_blank" rel="noopener noreferrer">Join Discord</a></MenuPanelButton>
            </div>
            {children}
          </section>
        </aside>
      </div>
      <footer className="account-menu-notice">New Yokosuka is an unofficial fan project, not affiliated with or endorsed by SEGA.<br />Shenmue and its original game content belong to their respective rights holders.</footer>
    </section>
  );
}

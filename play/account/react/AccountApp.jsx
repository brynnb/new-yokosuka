import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import logoUrl from "../../assets/account/new-yokosuka-logo.png?url";
import { readReviewComments } from "../../ui/react/cutsceneReviewComments.js";
import { isAudioActivationGesture } from "../../audio/UserActivation.js";
import {
  Button,
  Callout,
  Card,
  Checkbox,
  Dialog,
  TextField,
} from "@radix-ui/themes";
import { graphicsPreferences } from "../../../src/rendering/GraphicsPreferences.js";

import {
  MAX_CHARACTER_SLOTS,
  characterSlots,
} from "../AccountRules.js";
import "../../styles/character-screens.css";
import { AccountMenuKeyboard } from "../AccountMenuKeyboard.js";
import {
  MENU_DIORAMA_PLACEMENT_EVENT,
  MENU_HARBOR_LOAD_EVENT,
  MENU_HARBOR_PLACEMENT_EVENT,
  MENU_MOUNTAIN_PLACEMENT_EVENT,
  MENU_SHIP_PLACEMENT_EVENT,
  MENU_SHRINE_PLACEMENT_EVENT,
  MENU_WIND_SETTINGS_EVENT,
  getMenuDioramaPlacement,
  getMenuHarborLoadState,
  getMenuHarborPlacement,
  getMenuMountainPlacement,
  getMenuShipPlacement,
  getMenuShrinePlacement,
  getMenuWindSettings,
  readStoredEntryTheme,
  setAccountMenuVisible,
  setMenuCharacterPreview,
  setMenuDioramaPlacement,
  setMenuHarborPlacement,
  setMenuMountainPlacement,
  setMenuShipPlacement,
  setMenuShrinePlacement,
  setMenuWindSettings,
} from "../AccountMenuPresentation.js";
import {
  openSettings,
  useSettingsStore,
} from "../../ui/react/settingsStore.js";
import { worldLabelForId } from "../../config/worlds.js";
import { CUTSCENES } from "../../config/cutscenes.js";
import CHARACTER_DESCRIPTIONS from "../../data/character-descriptions.json" with { type: "json" };
import {
  AVATAR_FILTER_CATEGORIES,
  AvatarBrowserDialog,
  CharacterPreview,
  avatarPortraitUrl,
  filterPlayableCharacters,
} from "./AvatarBrowserDialog.jsx";
import {
  setAccountEntryTheme,
  useAccountStore,
} from "./accountStore.js";
import { AccountMainMenu } from "./AccountMainMenu.jsx";

function useMobileAccountLayout() {
  const query = "(max-width: 760px)";
  const [mobile, setMobile] = useState(
    () => globalThis.matchMedia?.(query).matches ?? false,
  );

  useEffect(() => {
    const media = globalThis.matchMedia?.(query);
    if (!media) return undefined;
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  return mobile;
}

function AccountButton({
  children,
  className = "",
  ...props
}) {
  return (
    <Button
      type="button"
      variant="classic"
      className={`account-control ${className}`.trim()}
      {...props}
    >
      {children}
    </Button>
  );
}

function ChevronIcon({ direction }) {
  const path = direction === "left"
    ? "M15.5 19 8.5 12l7-7"
    : "M8.5 5l7 7-7 7";
  return (
    <svg
      className="character-model-chevron"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d={path} />
    </svg>
  );
}

function ErrorMessage({ error }) {
  if (!error || (Array.isArray(error) && error.length === 0)) return null;
  const messages = Array.isArray(error) ? error : [error];
  const title = Array.isArray(error)
    ? "Check the details below"
    : "We couldn't complete that request";
  const retryHint = !Array.isArray(error)
    && /(?:unavailable|failed|request failed|network)/i.test(error);
  return (
    <Callout.Root
      className="ny-error-callout"
      color="red"
      variant="surface"
      size="1"
      mt="1"
      role="alert"
      aria-live="polite"
    >
      <Callout.Icon>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M12 8v5.25M12 17h.01" />
          <circle cx="12" cy="12" r="9" />
        </svg>
      </Callout.Icon>
      <Callout.Text>
        <strong>{title}</strong>
        {messages.map((message, index) => (
          <span key={message}>
            <br />
            {messages.length > 1 ? "• " : ""}
            {message}
          </span>
        ))}
        {retryHint ? (
          <span>
            <br />
            Please check the server and try again.
          </span>
        ) : null}
      </Callout.Text>
    </Callout.Root>
  );
}

function AccountShell({
  title,
  copy,
  kicker = "",
  kickerClassName = "",
  className = "",
  children,
  onKeyDown,
  radixCard = true,
}) {
  const controller = useAccountStore((state) => state.controller);
  const screen = useAccountStore((state) => state.screen);
  const gateRef = useRef(null);

  useEffect(() => {
    if (!gateRef.current || !controller) return undefined;
    const keyboard = new AccountMenuKeyboard({
      overlay: gateRef.current,
      sounds: controller.sounds,
    });
    return () => keyboard.dispose();
  }, [controller, screen]);

  const playButtonSound = (event) => {
    const control = event.target.closest?.("button.account-control");
    if (!control || control.disabled) return;
    if (control.classList.contains("selection-change")) {
      controller?.sounds?.move();
    } else if (
      control.classList.contains("character-model-arrow")
      || control.classList.contains("character-carousel-arrow")
      || (
        control.classList.contains("character-slot")
        && !control.classList.contains("empty")
      )
    ) {
      // Character changes play when state is updated so keyboard and pointer
      // interaction share one sound.
    } else {
      controller?.sounds?.confirm();
    }
  };

  const shell = (
    <div
      className={[
        "account-shell",
        className,
        radixCard ? "account-shell-radix" : "",
      ].filter(Boolean).join(" ")}
    >
      <header className="account-header">
        {kicker && (
          <span
            className={`account-kicker ${kickerClassName}`.trim()}
          >
            {kicker}
          </span>
        )}
        <h1>{title}</h1>
        {copy && <p className="account-copy">{copy}</p>}
      </header>
      <div className="account-content">{children}</div>
    </div>
  );

  return (
    <section
      className="account-gate"
      ref={gateRef}
      onClick={playButtonSound}
      onKeyDown={onKeyDown}
    >
      {radixCard
        ? (
          <Card asChild size="4" variant="surface">
            {shell}
          </Card>
        )
        : shell}
    </section>
  );
}

function EntryThemeToggle() {
  const entryTheme = useAccountStore((state) => state.entryTheme);
  const dark = entryTheme === "dark";
  return (
    <button
      type="button"
      className={`entry-theme-toggle${dark ? " is-dark" : ""}`}
      aria-pressed={dark}
      aria-label={dark ? "Switch entry screen to day sky" : "Switch entry screen to night sky"}
      title={dark ? "Day sky" : "Night sky"}
      onClick={(event) => {
        event.stopPropagation();
        setAccountEntryTheme(dark ? "light" : "dark");
        event.currentTarget.blur();
      }}
    >
      {dark ? (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="4" fill="currentColor" />
          <path
            d="M10 2v2M10 16v2M2 10h2M16 10h2M4.34 4.34l1.42 1.42M14.24 14.24l1.42 1.42M15.66 4.34l-1.42 1.42M5.76 14.24l-1.42 1.42"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path
            d="M14.9 12.6A5.9 5.9 0 0 1 7.4 5.1a6.2 6.2 0 1 0 7.5 7.5Z"
            fill="currentColor"
          />
        </svg>
      )}
      <span>{dark ? "Day" : "Night"}</span>
    </button>
  );
}

function IntroPrompt({ onContinue }) {
  useEffect(() => {
    const continueToMenu = (event) => {
      if (event.target?.closest?.(".entry-theme-toggle")) {
        const isSpace = event.type === "keydown" && (event.key === " " || event.code === "Space");
        if (!isSpace) return;
      }
      if (!isAudioActivationGesture(event)) return;
      event.preventDefault();
      event.stopPropagation();
      onContinue();
    };
    const continueFromGamepad = () => {
      onContinue();
    };
    window.addEventListener("keydown", continueToMenu, {
      capture: true,
    });
    window.addEventListener("click", continueToMenu, {
      capture: true,
    });
    window.addEventListener("new-yokosuka:gamepad-continue", continueFromGamepad);
    return () => {
      window.removeEventListener("keydown", continueToMenu, true);
      window.removeEventListener("click", continueToMenu, true);
      window.removeEventListener("new-yokosuka:gamepad-continue", continueFromGamepad);
    };
  }, [onContinue]);

  return (
    <section
      className="account-intro-prompt"
      aria-label="Open the New Yokosuka menu"
    >
      <p>Press Any Key</p>
    </section>
  );
}

function EntryScreen({ onClose }) {
  const controller = useAccountStore((state) => state.controller);
  const status = useAccountStore((state) => state.connectionStatus);
  const error = useAccountStore((state) => state.error);
  return (
    <AccountMainMenu controller={controller} status={status} onClose={onClose}>
      <ErrorMessage error={error} />
    </AccountMainMenu>
  );
}

function CutsceneSelectionScreen() {
  const controller = useAccountStore((state) => state.controller);
  const error = useAccountStore((state) => state.error);
  const reviewOptions = useAccountStore((state) => state.cutsceneOptions);
  // This screen remounts on return from a preview, so the counts include any
  // notes just submitted without re-reading local storage on each keystroke.
  const commentCounts = useMemo(() => reviewOptions
    ? new Map(reviewOptions.map(({ id }) => [id, readReviewComments(id).length]))
    : null, [reviewOptions]);
  const query = useAccountStore((state) => state.cutsceneQuery);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const numberQuery = /^#?(\d+)$/.exec(query.trim());
  const options = reviewOptions
    ? reviewOptions.filter(({ label, areaLabel, id, reviewNumber }) => {
      if (numberQuery) return reviewNumber === Number(numberQuery[1]);
      const searchText = `${label} ${areaLabel} ${id}`.toLowerCase();
      return words.every(word => searchText.includes(word));
    })
    : CUTSCENES;
  const selectedId = useAccountStore((state) => state.selectedCutsceneId);
  const selected = options.find(({ id }) => id === selectedId) ?? options[0] ?? null;
  const selectedOption = useRef(null);
  const setSelectedId = selectedCutsceneId => useAccountStore.setState({ selectedCutsceneId });
  useEffect(() => {
    selectedOption.current?.scrollIntoView({ block: "nearest" });
  }, [selected?.id]);
  return (
    <AccountShell
      title="Cutscenes"
      copy={reviewOptions
        ? "Preview a Story scene without signing in or changing your save."
        : "Select an available cutscene to play. You will return here when it ends."}
      className="account-shell-characters account-shell-cutscenes"
    >
      {reviewOptions ? (
        <div className="cutscene-search">
          <label htmlFor="cutscene-search">Search cutscenes</label>
          <TextField.Root
            id="cutscene-search"
            placeholder="Name, number, location, or scene ID"
            type="search"
            value={query}
            onChange={event => useAccountStore.setState({ cutsceneQuery: event.target.value })}
          />
        </div>
      ) : null}
      <div className="character-select-layout cutscene-select-layout">
        <div
          className="cutscene-list"
          role="listbox"
          aria-label="Available cutscenes"
          onWheel={(event) => event.stopPropagation()}
        >
          {options.map((cutscene, index) => (
            <Fragment key={cutscene.id}>
              {cutscene.sectionLabel && cutscene.sectionLabel !== options[index - 1]?.sectionLabel ? (
                <div className="cutscene-list-section" role="presentation">{cutscene.sectionLabel}</div>
              ) : null}
              <div
                className={[
                  "cutscene-list-item",
                  cutscene.id === selected?.id ? "selected" : "",
                ].filter(Boolean).join(" ")}
                data-cutscene-id={cutscene.id}
                role="option"
                ref={cutscene.id === selected?.id ? selectedOption : null}
                tabIndex={0}
                aria-selected={cutscene.id === selected?.id}
                onClick={() => setSelectedId(cutscene.id)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  setSelectedId(cutscene.id);
                }}
              >
                <strong>
                  {cutscene.reviewNumber ? <span className="cutscene-reference-number">#{cutscene.reviewNumber}</span> : null}
                  <span>{cutscene.label}</span>
                </strong>
                <small>{commentCounts
                  ? commentCounts.get(cutscene.id) === 1 ? "1 comment" : `${commentCounts.get(cutscene.id)} comments`
                  : cutscene.areaLabel}</small>
              </div>
            </Fragment>
          ))}
        </div>
        <section className="character-detail cutscene-detail">
          <div
            className="cutscene-detail-art cutscene-art-surface"
            aria-hidden="true"
          >
            <span>{selected?.review ? "Story" : selected?.id || "—"}</span>
          </div>
          <div className="character-detail-copy">
            <h2>
              {selected?.reviewNumber ? <span className="cutscene-reference-number">#{selected.reviewNumber}</span> : null}
              <span>{selected?.label || (words.length ? "No matching cutscenes" : "No cutscene selected")}</span>
            </h2>
            <p>{selected?.areaLabel || "Select a cutscene from the list."}</p>
            {selected?.description ? (
              <p className="cutscene-description">{selected.description}</p>
            ) : null}
          </div>
        </section>
      </div>
      <div className="account-footer-actions">
        {reviewOptions ? null : (
          <AccountButton
            className="selection-change ny-button-light"
            onClick={() => controller.showEntry()}
          >
            Back
          </AccountButton>
        )}
        <AccountButton
          className="ny-button-primary account-button-big"
          disabled={!selected}
          onClick={() => controller.playCutscene(selected.id)}
        >
          Enter Cutscene
        </AccountButton>
      </div>
      <ErrorMessage error={error} />
    </AccountShell>
  );
}

function GuestWarningScreen() {
  const controller = useAccountStore((state) => state.controller);
  const isExiting = useAccountStore(
    (state) => state.characterScreenTransition === "leaving",
  );

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      controller.showEntry();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [controller]);

  return (
    <section
      className={`ny-auth-screen ny-guest-notice-screen${isExiting ? " is-exiting" : ""}`}
      aria-label="Guest Notice"
    >
      <header className="ny-auth-header">
        <button
          type="button"
          className="ny-character-back account-control"
          onClick={() => controller.showEntry()}
        >
          ← Back
        </button>
        <h1 className="ny-auth-title">Guest Notice</h1>
        <div
          className="ny-auth-logo"
          aria-hidden="true"
          style={{
            WebkitMaskImage: `url("${logoUrl}")`,
            maskImage: `url("${logoUrl}")`,
          }}
        />
      </header>
      <div className="ny-auth-body">
        <div className="ny-auth-card-wrap">
          <div className="ny-auth-panel menu-framed-surface ny-guest-notice-panel">
            <span className="ny-guest-notice-kicker">Browser-Saved Progress</span>
            <p className="ny-guest-notice-copy">
              Guest characters are tied to this browser. Clearing browser data, using a private
              window, or changing browsers can make them unavailable.
            </p>
            <p className="ny-guest-notice-subcopy">
              Guest accounts can later be converted to regular accounts if you change your mind.
            </p>
            <div className="ny-auth-actions">
              <PeriodPanelButton
                tone="burgundy"
                className="ny-auth-submit"
                onClick={() => controller.quickPlay({ confirmed: true })}
              >
                Continue as Guest
              </PeriodPanelButton>
              <PeriodPanelButton
                tone="olive"
                className="ny-auth-cancel"
                onClick={() => controller.showEntry()}
              >
                Back
              </PeriodPanelButton>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

let pendingAutofillCleanupTimers = [];

function cancelPendingAutofillCleanup() {
  for (const id of pendingAutofillCleanupTimers) {
    window.clearTimeout(id);
  }
  pendingAutofillCleanupTimers = [];
}

/**
 * Trigger KeePassXC-Browser's MutationObserver icon teardown when the
 * credentials form unmounts. KeePassXC-Browser (1.9.x–1.10.4.x) ignores
 * already-identified inputs inside a removed container node, but runs
 * deleteAllHiddenIcons() when an <input> node itself is directly removed.
 */
function triggerPasswordManagerCleanup() {
  if (typeof document === "undefined" || !document.body) return;
  const probe = document.createElement("input");
  probe.type = "text";
  probe.className = "autofill-cleanup-probe";
  probe.setAttribute("aria-hidden", "true");
  probe.tabIndex = -1;
  probe.style.cssText =
    "position:fixed;left:-9999px;top:-9999px;width:0;height:0;opacity:0;pointer-events:none;";
  document.body.appendChild(probe);
  probe.remove();
}

function schedulePasswordManagerCleanup(capturedInputs) {
  cancelPendingAutofillCleanup();
  const runCleanup = () => {
    if (capturedInputs.some((input) => input.isConnected)) return;
    for (const input of capturedInputs) {
      input.blur();
      input.disabled = true;
    }
    triggerPasswordManagerCleanup();
  };
  queueMicrotask(runCleanup);
  pendingAutofillCleanupTimers = [
    window.setTimeout(runCleanup, 80),
    window.setTimeout(runCleanup, 350),
  ];
}

function CredentialsScreen() {
  const controller = useAccountStore((state) => state.controller);
  const mode = useAccountStore((state) => state.credentialMode);
  const error = useAccountStore((state) => state.error);
  const isExiting = useAccountStore(
    (state) => state.characterScreenTransition === "leaving",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const formRef = useRef(null);
  const login = mode === "login";
  const title = login ? "Sign In" : "Create Account";

  useEffect(() => {
    cancelPendingAutofillCleanup();
    const capturedInputs = Array.from(formRef.current?.querySelectorAll("input") ?? []);
    return () => {
      schedulePasswordManagerCleanup(capturedInputs);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      controller.showEntry();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [controller]);

  return (
    <section className={`ny-auth-screen${isExiting ? " is-exiting" : ""}`} aria-label={title}>
      <header className="ny-auth-header">
        <button
          type="button"
          className="ny-character-back account-control"
          onClick={() => controller.showEntry()}
        >
          ← Back
        </button>
        <h1 className="ny-auth-title">{title}</h1>
        <div
          className="ny-auth-logo"
          aria-hidden="true"
          style={{
            WebkitMaskImage: `url("${logoUrl}")`,
            maskImage: `url("${logoUrl}")`,
          }}
        />
      </header>

      <div className="ny-auth-body">
        <div className="ny-auth-card-wrap">
          <div className="ny-auth-tabs" role="tablist" aria-label="Account mode">
            <button
              type="button"
              role="tab"
              aria-selected={login}
              className="ny-auth-tab"
              data-state={login ? "active" : "inactive"}
              onClick={() => {
                if (!login) controller.showCredentials("login");
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!login}
              className="ny-auth-tab"
              data-state={!login ? "active" : "inactive"}
              onClick={() => {
                if (login) controller.showCredentials("register");
              }}
            >
              Create Account
            </button>
          </div>

          <div className="ny-auth-panel menu-framed-surface">
            <form
              ref={formRef}
              className="ny-auth-form"
              onSubmit={(event) => {
                event.preventDefault();
                controller.submitCredentials(email, password);
              }}
            >
              <label className="ny-auth-field">
                <span className="ny-auth-field-label">Email Address</span>
                <input
                  className="ny-auth-input"
                  type="email"
                  placeholder="Email address"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoFocus
                />
              </label>
              <label className="ny-auth-field">
                <span className="ny-auth-field-label">Password</span>
                <input
                  className="ny-auth-input"
                  type="password"
                  placeholder="Password"
                  autoComplete={login ? "current-password" : "new-password"}
                  minLength="8"
                  maxLength="72"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <ErrorMessage error={error} />
              <div className="ny-auth-actions">
                <PeriodPanelButton
                  tone="burgundy"
                  className="ny-auth-submit"
                  type="submit"
                >
                  {title}
                </PeriodPanelButton>
                <PeriodPanelButton
                  tone="olive"
                  className="ny-auth-cancel"
                  onClick={() => controller.showEntry()}
                >
                  Back
                </PeriodPanelButton>
              </div>
            </form>
            <p className="ny-auth-copy" aria-hidden={login}>
              {login
                ? ""
                : "Guest characters saved in this browser will move to your new account."}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function ConnectingScreen() {
  const copy = useAccountStore((state) => state.connectingCopy);
  return (
    <section
      className="ny-auth-screen ny-status-screen"
      aria-label="Connecting"
      aria-live="polite"
    >
      <header className="ny-auth-header">
        <span className="ny-auth-header-spacer" aria-hidden="true" />
        <h1 className="ny-auth-title">Connecting</h1>
        <div
          className="ny-auth-logo"
          aria-hidden="true"
          style={{
            WebkitMaskImage: `url("${logoUrl}")`,
            maskImage: `url("${logoUrl}")`,
          }}
        />
      </header>
      <div className="ny-auth-body">
        <div className="ny-auth-card-wrap">
          <div className="ny-auth-panel menu-framed-surface ny-guest-notice-panel">
            <span className="ny-guest-notice-kicker">Please Wait</span>
            <p className="ny-guest-notice-copy">
              {copy || "Retrieving your characters from the server."}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function avatarFor(character, playableCharacters) {
  return playableCharacters.find(({ id }) => id === character?.avatarId)
    || playableCharacters[0]
    || null;
}

function PeriodPanelButton({
  tone = "burgundy",
  className = "",
  type = "button",
  ...props
}) {
  return (
    <Button
      {...props}
      type={type}
      variant="soft"
      data-tone={tone}
      className={`account-control menu-panel-button ${className}`.trim()}
    />
  );
}

const CHARACTER_SELECT_DESTINATIONS = Object.freeze([
  Object.freeze({
    id: "exterior",
    kicker: "District",
    title: "Hazuki Residence",
    image: "/images/location-cards/exterior.webp?v=2",
  }),
  Object.freeze({
    id: "yamanose",
    kicker: "District",
    title: "Yamanose",
    image: "/images/location-cards/yamanose.webp?v=2",
  }),
  Object.freeze({
    id: "sakuragaoka",
    kicker: "District",
    title: "Sakuragaoka",
    image: "/images/location-cards/sakuragaoka.webp?v=2",
  }),
  Object.freeze({
    id: "dobuita",
    kicker: "District",
    title: "Dobuita",
    image: "/images/location-cards/dobuita.webp?v=2",
  }),
  Object.freeze({
    id: "mfsy",
    kicker: "District",
    title: "New Yokosuka Harbor",
    image: "/images/location-cards/mfsy.webp?v=2",
  }),
  Object.freeze({
    id: "arcade",
    kicker: "Arcade",
    title: "You Arcade",
    image: "/images/location-cards/arcade.webp?v=2",
  }),
  Object.freeze({
    id: "cinema",
    kicker: "Cinema",
    title: "Cinema",
    image: "/images/location-cards/cinema.webp?v=2",
  }),
]);

function CharacterSelectScreen() {
  const controller = useAccountStore((state) => state.controller);
  const characters = useAccountStore((state) => state.characters);
  const selected = useAccountStore((state) => state.selectedCharacter);
  const justCreatedCharacterId = useAccountStore(
    (state) => state.justCreatedCharacterId,
  );
  const selectedDestinationWorldId = useAccountStore(
    (state) => state.selectedDestinationWorldId || null,
  );
  const isExiting = useAccountStore(
    (state) => Boolean(state.characterScreenTransition),
  );
  const error = useAccountStore((state) => state.error);
  const selectionRef = useRef(null);
  const destinationsRef = useRef(null);
  const avatar = selected
    ? avatarFor(selected, controller.playableCharacters)
    : null;
  const isStoryCharacter = selected?.playMode === "story";
  const isNewStoryCharacter = isStoryCharacter && selected?.openingCompleted === false;
  const showLocationCards = !isStoryCharacter;

  useEffect(() => {
    const list = destinationsRef.current;
    if (!list || !showLocationCards) return undefined;
    const onWheel = (event) => {
      if (!Number.isFinite(event.deltaY) || event.deltaY === 0) return;
      const maximum = Math.max(0, list.scrollHeight - list.clientHeight);
      if (maximum <= 0) return;
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= Math.max(1, list.clientHeight);
      list.scrollTop = Math.max(0, Math.min(maximum, list.scrollTop + delta));
      event.preventDefault();
      event.stopPropagation();
    };
    list.addEventListener("wheel", onWheel, { passive: false });
    return () => list.removeEventListener("wheel", onWheel);
  }, [showLocationCards]);

  const [mobileStep, setMobileStep] = useState("character");

  useEffect(() => {
    if ((!selected || isStoryCharacter) && mobileStep !== "character") {
      setMobileStep("character");
    }
  }, [selected, isStoryCharacter, mobileStep]);

  useEffect(() => {
    const host = selectionRef.current;
    if (!host) return undefined;
    const keyboard = new AccountMenuKeyboard({
      overlay: host,
      sounds: controller?.sounds,
    });
    host.querySelector(
      '[aria-pressed="true"], .ny-character-card:not(:disabled)',
    )?.focus({ preventScroll: true });
    return () => keyboard.dispose();
  }, [controller]);

  return (
    <section
      ref={selectionRef}
      className={`ny-character-screen${isExiting ? " is-exiting" : ""}`}
      data-mobile-step={mobileStep}
      aria-label="Character Select"
      onClick={(event) => {
        if (event.target.closest("button:not(:disabled)")) {
          controller?.sounds?.confirm();
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        controller?.sounds?.confirm();
        if (mobileStep === "location") {
          setMobileStep("character");
          return;
        }
        controller?.returnToMainMenu();
      }}
    >
      <header className="ny-character-header">
        <button
          type="button"
          className="ny-character-back account-control"
          onClick={() => {
            if (mobileStep === "location") {
              setMobileStep("character");
              return;
            }
            controller.returnToMainMenu();
          }}
        >
          {mobileStep === "location" ? "‹ Characters" : "‹ Go Back"}
        </button>
        <h1 className="ny-character-title">
          {mobileStep === "location" ? "Choose Location" : "Character Select"}
        </h1>
      </header>

      <section className="ny-character-stage" aria-label="Selected character preview">
        {!avatar && (
          <p className="ny-character-empty">
            Choose a character or create a new traveler.
          </p>
        )}
      </section>

      <aside className="ny-character-roster" aria-label="Characters">
        <h2 className="ny-character-section-heading">
          Characters · {characters.length} / {MAX_CHARACTER_SLOTS}
        </h2>
        <div className="ny-character-cards">
          {characters.map((character, index) => {
            const model = avatarFor(character, controller.playableCharacters);
            const isSelected = character.id === selected?.id;
            const isNewlyCreated = character.id === justCreatedCharacterId;
            return (
              <button
                key={character.id}
                type="button"
                className={`ny-character-card menu-framed-surface account-control${isNewlyCreated ? " is-newly-created" : ""}`}
                aria-pressed={isSelected}
                onClick={() => controller.selectCharacter(character)}
              >
                <span className="ny-character-card-main">
                  <span className="ny-character-card-slot">Slot {index + 1}</span>
                  <strong className="ny-character-card-name">{character.name}</strong>
                  {model && (
                    <span className="ny-character-card-model">{model.label}</span>
                  )}
                </span>
                <span className="ny-character-card-location">
                  {character.playMode === "story" && character.openingCompleted === false
                    ? "Story Mode"
                    : worldLabelForId(character.worldId)}
                </span>
              </button>
            );
          })}
          {characters.length < MAX_CHARACTER_SLOTS && controller.canCreateCharacter() && (
            <button
              type="button"
              className="ny-character-card ny-character-card-empty account-control"
              onClick={() => controller.showCharacterCreator()}
            >
              + Create New Character
            </button>
          )}
        </div>
      </aside>

      <div className="ny-mobile-next-step">
        <PeriodPanelButton
          tone="burgundy"
          className="ny-character-primary-btn"
          disabled={!selected}
          onClick={() => (
            isStoryCharacter
              ? controller.enterWorldAt(null)
              : setMobileStep("location")
          )}
        >
          {isStoryCharacter ? "Enter World" : "Choose Location →"}
        </PeriodPanelButton>
      </div>

      <div className="ny-character-management">
        <PeriodPanelButton
          tone="olive"
          disabled={!controller.canCreateCharacter()}
          onClick={() => controller.showCharacterCreator()}
        >
          New Character
        </PeriodPanelButton>
        <PeriodPanelButton
          tone="burgundy"
          disabled={!selected}
          onClick={() => controller.confirmDelete(selected)}
        >
          Delete
        </PeriodPanelButton>
      </div>

      <aside
        className={`ny-character-details-panel${isStoryCharacter ? " is-story-only" : ""}`}
        aria-label={isStoryCharacter ? "Enter World" : "Locations"}
      >
        {showLocationCards && (
          <div
            ref={destinationsRef}
            className="ny-location-cards"
            aria-label="Major areas, arcade, and cinema"
          >
            {CHARACTER_SELECT_DESTINATIONS.map((destination) => (
              <button
                key={destination.id}
                type="button"
                disabled={!selected}
                className="account-menu-card account-menu-card-welcome menu-framed-surface ny-location-card account-control"
                style={{
                  "--ny-location-card-image": `url("${destination.image}")`,
                }}
                onClick={() => controller.enterWorldAt(destination.id)}
              >
                <strong className="ny-location-card-title">
                  {destination.title}
                </strong>
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          disabled={!selected}
          className="account-menu-card account-menu-card-parchment ny-character-journey-card account-control"
          onClick={() => controller.enterWorldAt(null)}
        >
          <span
            className="ny-character-journey-kicker"
            data-badge={isNewStoryCharacter ? "Start" : "Continue"}
          >
            {isStoryCharacter ? "Story Mode" : "Last Known Location"}
          </span>
          <strong className="ny-character-journey-location">
            {isStoryCharacter
              ? "Enter World"
              : (selected ? worldLabelForId(selected.worldId) : "Yokosuka")}
          </strong>
          {isStoryCharacter && !isNewStoryCharacter && selected?.worldId && (
            <span className="ny-character-journey-subtitle">
              {worldLabelForId(selected.worldId)}
            </span>
          )}
        </button>
      </aside>

      {error && (
        <div className="ny-character-launch">
          <ErrorMessage error={error} />
        </div>
      )}
    </section>
  );
}

function CharacterCreateScreen() {
  const controller = useAccountStore((state) => state.controller);
  const creatorStep = useAccountStore((state) => state.creatorStep || "mode");
  const creatorPlayMode = useAccountStore(
    (state) => state.creatorPlayMode || "free_roam",
  );
  const avatarIndex = useAccountStore(
    (state) => state.creatorAvatarIndex || 0,
  );
  const name = useAccountStore((state) => state.creatorName || "");
  const error = useAccountStore((state) => state.error);
  const isExiting = useAccountStore(
    (state) => Boolean(state.characterScreenTransition),
  );
  const isStoryMode = creatorPlayMode === "story";
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const avatarPanelRef = useRef(null);
  const avatarGridRef = useRef(null);
  const avatar = controller.playableCharacters[avatarIndex];
  const avatarDescription = (avatar && CHARACTER_DESCRIPTIONS[avatar.id])
    || "A resident of Yokosuka navigating the streets of Yamanose, Dobuita, and the harbor. Ready to explore the town and cross paths with locals across every district.";

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      controller.sounds?.confirm();
      if (creatorStep === "mode") {
        controller.backToCharacterSelect();
      } else {
        controller.backToCreatorMode();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [controller, creatorStep]);

  useEffect(() => {
    const panel = avatarPanelRef.current;
    const grid = avatarGridRef.current;
    if (!panel || !grid || isStoryMode) return undefined;
    const onWheel = (event) => {
      if (!Number.isFinite(event.deltaY) || event.deltaY === 0) return;
      const maximum = Math.max(0, grid.scrollHeight - grid.clientHeight);
      if (maximum <= 0) return;
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= Math.max(1, grid.clientHeight);
      grid.scrollTop = Math.max(0, Math.min(maximum, grid.scrollTop + delta));
      event.preventDefault();
      event.stopPropagation();
    };
    panel.addEventListener("wheel", onWheel, { passive: false });
    return () => panel.removeEventListener("wheel", onWheel);
  }, [creatorStep, isStoryMode]);

  const avatarIndexById = useMemo(() => {
    const map = new Map();
    controller.playableCharacters.forEach((entry, index) => {
      map.set(entry.id, index);
    });
    return map;
  }, [controller.playableCharacters]);

  const filteredAvatars = useMemo(() => {
    const matched = filterPlayableCharacters(controller.playableCharacters, {
      query: searchQuery,
      category: selectedCategory,
    });
    return matched;
  }, [controller.playableCharacters, searchQuery, selectedCategory]);

  if (creatorStep === "mode") {
    return (
      <section
        className={`ny-character-screen ny-creation-mode-screen${isExiting ? " is-exiting" : ""}`}
        aria-label="Choose Play Mode"
      >
        <header className="ny-character-header">
          <button
            type="button"
            className="ny-character-back account-control"
            onClick={() => {
              controller.sounds?.confirm();
              controller.backToCharacterSelect();
            }}
          >
            ‹ Go Back
          </button>
          <h1 className="ny-character-title">Character Creation</h1>
          <p className="ny-creation-mode-subtitle">
            Choose how you want to begin your journey in Yokosuka.
          </p>
        </header>

        <div className="ny-mode-panels">
          <button
            type="button"
            className="ny-mode-panel ny-mode-panel-story menu-framed-surface account-control"
            onClick={() => {
              controller.sounds?.confirm();
              controller.selectCreatorPlayMode("story");
            }}
          >
            <span className="ny-mode-panel-kicker">Solo Narrative</span>
            <h2 className="ny-mode-panel-title">Story Mode</h2>
            <p className="ny-mode-panel-body">
              Follow the Shenmue story with your own personal progression and
              clock.
            </p>
            <p className="ny-mode-panel-note">
              Story Mode can only be done with Ryo, and you can switch to Free
              Roam whenever you want.
            </p>
            <span className="ny-mode-panel-cta">Choose Story Mode</span>
          </button>

          <button
            type="button"
            className="ny-mode-panel ny-mode-panel-freeroam menu-framed-surface account-control"
            onClick={() => {
              controller.sounds?.confirm();
              controller.selectCreatorPlayMode("free_roam");
            }}
          >
            <span className="ny-mode-panel-kicker">Open World</span>
            <h2 className="ny-mode-panel-title">Free Roam</h2>
            <p className="ny-mode-panel-body">
              Explore Yokosuka freely across every district, arcade, and harbor
              at your own pace.
            </p>
            <p className="ny-mode-panel-note">
              Choose from the full roster of playable Yokosuka characters in the
              avatar picker.
            </p>
            <span className="ny-mode-panel-cta">Choose Free Roam</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <form
      className={`ny-character-screen ny-character-creator-screen${isExiting ? " is-exiting" : ""}`}
      aria-label="Character Creation"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        controller.createCharacter();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        controller.sounds?.confirm();
        controller.backToCreatorMode();
      }}
    >
      <header className="ny-character-header">
        <button
          type="button"
          className="ny-character-back account-control"
          onClick={() => {
            controller.sounds?.confirm();
            controller.backToCreatorMode();
          }}
        >
          ‹ Change Mode
        </button>
        <div className="ny-character-title-row">
          <h1 className="ny-character-title">Character Creation</h1>
          <span className="ny-creation-mode-badge">
            {isStoryMode ? "Story Mode · Ryo" : "Free Roam"}
          </span>
        </div>
      </header>

      <section className="ny-character-stage" aria-label="New character preview" />

      <aside className="ny-creation-lore" aria-label="Character details and name">
        <section className="account-menu-card account-menu-card-welcome menu-framed-surface ny-creation-lore-card">
          <h2>{avatar?.label || "Traveler"}</h2>
          <p>{avatarDescription}</p>
        </section>

        <section className="account-menu-card-parchment ny-creation-option">
          <label htmlFor="ny-creator-name">
            Character Name
            <input
              id="ny-creator-name"
              className="ny-creation-name-input"
              type="text"
              placeholder="Enter a name"
              autoComplete="off"
              minLength="3"
              maxLength="24"
              value={name}
              onChange={(event) => controller.setCreatorName(event.target.value)}
              autoFocus
            />
          </label>
          <p className="ny-creation-guidance">
            3–24 letters, with at most one internal space and one internal
            hyphen. Capitalization is automatic, and main Shenmue character
            names aren’t allowed.
          </p>
        </section>

        <div className="ny-creation-submit">
          <PeriodPanelButton
            type="submit"
            tone="olive"
            className="ny-character-primary-btn"
          >
            Create Character
          </PeriodPanelButton>
        </div>

        <ErrorMessage error={error} />
      </aside>

      <aside
        ref={avatarPanelRef}
        className={`ny-creation-avatars menu-framed-surface${isStoryMode ? " is-locked" : ""}`}
        aria-label="Playable character models"
        aria-disabled={isStoryMode}
      >
        <div className="ny-avatar-filter-bar">
          <div className="ny-avatar-search-row">
            <input
              id="ny-avatar-search"
              type="search"
              className="ny-avatar-search-input"
              placeholder="Search by name"
              aria-label="Search by name"
              autoComplete="off"
              disabled={isStoryMode}
              tabIndex={isStoryMode ? -1 : 0}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            <span
              className="ny-avatar-filter-status"
              role="status"
              aria-live="polite"
            >
              {filteredAvatars.length} / {controller.playableCharacters.length}
            </span>
          </div>
          <div
            className="ny-avatar-category-tabs"
            role="tablist"
            aria-label="Character categories"
          >
            {AVATAR_FILTER_CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                disabled={isStoryMode}
                tabIndex={isStoryMode ? -1 : 0}
                aria-selected={selectedCategory === item.id}
                className="ny-avatar-category-chip"
                onClick={() => setSelectedCategory(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div
          ref={avatarGridRef}
          className="ny-avatar-grid"
          role="listbox"
          aria-label="Playable avatars"
        >
          {filteredAvatars.map((character) => {
            const isSelected = character.id === avatar?.id;
            const targetIndex = avatarIndexById.get(character.id) ?? 0;
            return (
              <button
                key={character.id}
                type="button"
                role="option"
                disabled={isStoryMode}
                tabIndex={isStoryMode ? -1 : 0}
                aria-selected={isSelected}
                aria-pressed={isSelected}
                className={`ny-avatar-tile account-control${isSelected ? " is-selected" : ""}`}
                onClick={() => {
                  if (isStoryMode) return;
                  controller.sounds?.confirm();
                  controller.setCreatorAvatarIndex(targetIndex);
                }}
              >
                <span className="ny-avatar-tile-media">
                  <img
                    className="ny-avatar-portrait"
                    src={avatarPortraitUrl(character.id)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </span>
                <span className="ny-avatar-tile-label">{character.label}</span>
              </button>
            );
          })}
          {filteredAvatars.length === 0 && (
            <p className="ny-avatar-empty">No characters match your filter.</p>
          )}
        </div>

        {isStoryMode && (
          <div className="ny-avatar-locked-overlay" role="note">
            <div className="ny-avatar-locked-card">
              <span className="ny-avatar-locked-kicker">Story Mode</span>
              <strong className="ny-avatar-locked-title">
                Avatar Picker Unavailable
              </strong>
              <p className="ny-avatar-locked-copy">
                Story Mode can only be played with Ryo, so avatar selection is
                not available for Story Mode characters. You can switch to Free
                Roam whenever you want.
              </p>
            </div>
          </div>
        )}
      </aside>

      <div className="ny-creation-cancel">
        <PeriodPanelButton
          tone="burgundy"
          className="ny-character-primary-btn"
          onClick={() => {
            controller.sounds?.confirm();
            controller.backToCharacterSelect();
          }}
        >
          Cancel
        </PeriodPanelButton>
      </div>
    </form>
  );
}

function GraphicsModeScreen() {
  const controller = useAccountStore((state) => state.controller);
  const selectedCharacter = useAccountStore((state) => state.selectedCharacter);
  const isExiting = useAccountStore(
    (state) => Boolean(state.characterScreenTransition),
  );
  const [remember, setRemember] = useState(true);

  return (
    <section
      className={`ny-character-screen ny-creation-mode-screen ny-graphics-mode-screen${isExiting ? " is-exiting" : ""}`}
      aria-label="Choose Graphics Mode"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        controller?.sounds?.confirm();
        controller?.backToCharacterSelect();
      }}
    >
      <header className="ny-character-header">
        <button
          type="button"
          className="ny-character-back account-control"
          onClick={() => {
            controller?.sounds?.confirm();
            controller?.backToCharacterSelect();
          }}
        >
          ‹ Go Back
        </button>
        <h1 className="ny-character-title">Choose Graphics</h1>
        <p className="ny-creation-mode-subtitle">
          {selectedCharacter
            ? `Select how New Yokosuka looks for ${selectedCharacter.name}. You can switch anytime in the pause menu or settings.`
            : "Select how New Yokosuka looks. You can switch anytime in the pause menu or settings."}
        </p>
      </header>

      <div className="ny-mode-panels">
        <button
          type="button"
          className="ny-mode-panel ny-mode-panel-story ny-mode-panel-enhanced menu-framed-surface account-control"
          onClick={() => {
            controller?.sounds?.confirm();
            controller?.confirmGraphicsMode("enhanced", { remember });
          }}
        >
          <span className="ny-mode-panel-kicker">Recommended</span>
          <h2 className="ny-mode-panel-title">Enhanced</h2>
          <p className="ny-mode-panel-body">
            Atmospheric skybox with drifting clouds, sun and moon scattering,
            and full upward look in first person.
          </p>
          <p className="ny-mode-panel-note">
            Best for modern displays and a richer Yokosuka atmosphere.
          </p>
          <span className="ny-mode-panel-cta">Enter with Enhanced</span>
        </button>

        <button
          type="button"
          className="ny-mode-panel ny-mode-panel-freeroam ny-mode-panel-classic menu-framed-surface account-control"
          onClick={() => {
            controller?.sounds?.confirm();
            controller?.confirmGraphicsMode("classic", { remember });
          }}
        >
          <span className="ny-mode-panel-kicker">Original 1999 Look</span>
          <h2 className="ny-mode-panel-title">Classic</h2>
          <p className="ny-mode-panel-body">
            Original Dreamcast-style skybox textures and classic camera look
            limits.
          </p>
          <p className="ny-mode-panel-note">
            Faithful to the original release with lighter rendering overhead.
          </p>
          <span className="ny-mode-panel-cta">Enter with Classic</span>
        </button>
      </div>

      <div className="ny-graphics-remember-bar">
        <label className="ny-graphics-remember-toggle">
          <Checkbox
            id="remember-graphics-mode"
            checked={remember}
            onCheckedChange={(checked) => {
              setRemember(checked === true);
              controller?.sounds?.move();
            }}
          />
          <span>Remember my choice for future sessions</span>
        </label>
      </div>
    </section>
  );
}

function DeleteCharacterScreen() {
  const controller = useAccountStore((state) => state.controller);
  const character = useAccountStore((state) => state.deleteTarget);
  const error = useAccountStore((state) => state.error);
  return (
    <Dialog.Root open>
      <Dialog.Content
        className="account-menu-about account-menu-card-parchment ny-delete-dialog"
        maxWidth="520px"
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          controller.backToCharacterSelect();
        }}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <Dialog.Title className="account-menu-dialog-title">
          Delete {character?.name}?
        </Dialog.Title>
        <Dialog.Description>
          This permanently deletes this character and all of their saved progress.
        </Dialog.Description>
        <ErrorMessage error={error} />
        <div className="ny-delete-dialog-actions">
          <PeriodPanelButton
            tone="olive"
            onClick={() => controller.backToCharacterSelect()}
          >
            Cancel
          </PeriodPanelButton>
          <PeriodPanelButton
            tone="burgundy"
            onClick={() => controller.deleteCharacter()}
          >
            Delete Character
          </PeriodPanelButton>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
}

function SessionEndedScreen() {
  const message = useAccountStore((state) => state.sessionEndedMessage);
  return (
    <section
      className="ny-auth-screen ny-status-screen"
      aria-label="Session Ended"
    >
      <header className="ny-auth-header">
        <span className="ny-auth-header-spacer" aria-hidden="true" />
        <h1 className="ny-auth-title">Session Ended</h1>
        <div
          className="ny-auth-logo"
          aria-hidden="true"
          style={{
            WebkitMaskImage: `url("${logoUrl}")`,
            maskImage: `url("${logoUrl}")`,
          }}
        />
      </header>
      <div className="ny-auth-body">
        <div className="ny-auth-card-wrap">
          <div className="ny-auth-panel menu-framed-surface ny-guest-notice-panel">
            <span className="ny-guest-notice-kicker">Connection Closed</span>
            <p className="ny-guest-notice-copy">
              {message || "Your session has ended."}
            </p>
            <div className="ny-auth-actions">
              <PeriodPanelButton
                tone="burgundy"
                className="ny-auth-submit"
                onClick={() => {
                  location.href = "/";
                }}
              >
                Back to Homepage
              </PeriodPanelButton>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function useMenuHarborLoadState() {
  const [loadState, setLoadState] = useState(() => getMenuHarborLoadState());
  useEffect(() => {
    setLoadState(getMenuHarborLoadState());
    const onUpdate = (event) => {
      setLoadState(event.detail || getMenuHarborLoadState());
    };
    window.addEventListener(MENU_HARBOR_LOAD_EVENT, onUpdate);
    return () => window.removeEventListener(MENU_HARBOR_LOAD_EVENT, onUpdate);
  }, []);
  return loadState;
}

function MenuHarborLoadingOverlay({ loadState, visible }) {
  const pct = Math.max(0, Math.min(100, Math.round((loadState?.progress || 0) * 100)));
  return (
    <div
      className={`menu-harbor-loading-overlay${visible ? "" : " is-hidden"}`}
      role="status"
      aria-live="polite"
      aria-hidden={!visible}
    >
      <div className="menu-harbor-loading-panel menu-framed-surface">
        <div className="menu-harbor-loading-header">
          <p className="menu-harbor-loading-title">LOADING...</p>
          <span className="menu-harbor-loading-percent">{pct}%</span>
        </div>
        <div
          className="menu-harbor-loading-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div
            className="menu-harbor-loading-fill"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    </div>
  );
}

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
// Camera forward & right basis in XZ for intuitive screen-relative panning.
const MENU_CAM_FWD_X = 0.527;
const MENU_CAM_FWD_Z = 0.85;
const MENU_CAM_RIGHT_X = 0.85;
const MENU_CAM_RIGHT_Z = -0.527;

function MenuDioramaDebugPanel() {
  const initialDioramaRef = useRef(null);
  const initialHarborRef = useRef(null);
  const initialMountainRef = useRef(null);
  const initialShipRef = useRef(null);
  const initialShrineRef = useRef(null);
  const initialWindRef = useRef(null);
  const [target, setTarget] = useState("shrine");
  const [diorama, setDiorama] = useState(() => {
    const current = getMenuDioramaPlacement();
    initialDioramaRef.current = { ...current };
    return current;
  });
  const [harbor, setHarbor] = useState(() => {
    const current = getMenuHarborPlacement();
    initialHarborRef.current = { ...current };
    return current;
  });
  const [mountain, setMountain] = useState(() => {
    const current = getMenuMountainPlacement();
    initialMountainRef.current = { ...current };
    return current;
  });
  const [ship, setShip] = useState(() => {
    const current = getMenuShipPlacement();
    initialShipRef.current = { ...current };
    return current;
  });
  const [shrine, setShrine] = useState(() => {
    const current = getMenuShrinePlacement();
    initialShrineRef.current = { ...current };
    return current;
  });
  const [wind, setWind] = useState(() => {
    const current = getMenuWindSettings();
    initialWindRef.current = { ...current };
    return current;
  });
  const [open, setOpen] = useState(true);
  const [dragEnabled, setDragEnabled] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const curDiorama = getMenuDioramaPlacement();
    if (!initialDioramaRef.current) initialDioramaRef.current = { ...curDiorama };
    setDiorama(curDiorama);
    const curHarbor = getMenuHarborPlacement();
    if (!initialHarborRef.current) initialHarborRef.current = { ...curHarbor };
    setHarbor(curHarbor);
    const curMountain = getMenuMountainPlacement();
    if (!initialMountainRef.current) initialMountainRef.current = { ...curMountain };
    setMountain(curMountain);
    const curShip = getMenuShipPlacement();
    if (!initialShipRef.current) initialShipRef.current = { ...curShip };
    setShip(curShip);
    const curShrine = getMenuShrinePlacement();
    if (!initialShrineRef.current) initialShrineRef.current = { ...curShrine };
    setShrine(curShrine);
    const curWind = getMenuWindSettings();
    if (!initialWindRef.current) initialWindRef.current = { ...curWind };
    setWind(curWind);
    const onDiorama = (event) => {
      if (event.detail) setDiorama(event.detail);
    };
    const onHarbor = (event) => {
      if (event.detail) setHarbor(event.detail);
    };
    const onMountain = (event) => {
      if (event.detail) setMountain(event.detail);
    };
    const onShip = (event) => {
      if (event.detail) setShip(event.detail);
    };
    const onShrine = (event) => {
      if (event.detail) setShrine(event.detail);
    };
    const onWind = (event) => {
      if (event.detail) setWind(event.detail);
    };
    window.addEventListener(MENU_DIORAMA_PLACEMENT_EVENT, onDiorama);
    window.addEventListener(MENU_HARBOR_PLACEMENT_EVENT, onHarbor);
    window.addEventListener(MENU_MOUNTAIN_PLACEMENT_EVENT, onMountain);
    window.addEventListener(MENU_SHIP_PLACEMENT_EVENT, onShip);
    window.addEventListener(MENU_SHRINE_PLACEMENT_EVENT, onShrine);
    window.addEventListener(MENU_WIND_SETTINGS_EVENT, onWind);
    return () => {
      window.removeEventListener(MENU_DIORAMA_PLACEMENT_EVENT, onDiorama);
      window.removeEventListener(MENU_HARBOR_PLACEMENT_EVENT, onHarbor);
      window.removeEventListener(MENU_MOUNTAIN_PLACEMENT_EVENT, onMountain);
      window.removeEventListener(MENU_SHIP_PLACEMENT_EVENT, onShip);
      window.removeEventListener(MENU_SHRINE_PLACEMENT_EVENT, onShrine);
      window.removeEventListener(MENU_WIND_SETTINGS_EVENT, onWind);
    };
  }, []);

  useEffect(() => {
    if (!dragEnabled || target === "wind") return undefined;
    let mode = null;
    let lastX = 0;
    let lastY = 0;

    const isInteractive = (targetEl) => Boolean(
      targetEl?.closest?.(
        ".menu-diorama-debug-panel, .menu-diorama-debug-toggle, button, a, input, select, textarea, [role='dialog']",
      ),
    );

    const onPointerDown = (event) => {
      if (isInteractive(event.target)) return;
      if (event.button === 0) mode = "pan";
      else if (event.button === 2) mode = "rotate";
      else return;
      lastX = event.clientX;
      lastY = event.clientY;
    };

    const onPointerMove = (event) => {
      if (!mode) return;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      if (target === "harbor") {
        const cur = getMenuHarborPlacement();
        if (mode === "pan") {
          const speed = 1.4;
          setMenuHarborPlacement({
            offsetX: +(cur.offsetX + (dx * MENU_CAM_RIGHT_X - dy * MENU_CAM_FWD_X) * speed).toFixed(2),
            offsetZ: +(cur.offsetZ + (dx * MENU_CAM_RIGHT_Z - dy * MENU_CAM_FWD_Z) * speed).toFixed(2),
          });
        } else if (mode === "rotate") {
          setMenuHarborPlacement({
            yaw: +(cur.yaw + dx * 0.005).toFixed(4),
          });
        }
        return;
      }
      if (target === "mountain") {
        const cur = getMenuMountainPlacement();
        if (mode === "pan") {
          const speed = 2.0;
          setMenuMountainPlacement({
            offsetX: +(cur.offsetX + (dx * MENU_CAM_RIGHT_X - dy * MENU_CAM_FWD_X) * speed).toFixed(2),
            offsetZ: +(cur.offsetZ + (dx * MENU_CAM_RIGHT_Z - dy * MENU_CAM_FWD_Z) * speed).toFixed(2),
          });
        } else if (mode === "rotate") {
          setMenuMountainPlacement({
            yaw: +(cur.yaw + dx * 0.005).toFixed(4),
          });
        }
        return;
      }
      if (target === "ship") {
        const cur = getMenuShipPlacement();
        if (mode === "pan") {
          const speed = 1.1;
          setMenuShipPlacement({
            offsetX: +(cur.offsetX + (dx * MENU_CAM_RIGHT_X - dy * MENU_CAM_FWD_X) * speed).toFixed(2),
            offsetZ: +(cur.offsetZ + (dx * MENU_CAM_RIGHT_Z - dy * MENU_CAM_FWD_Z) * speed).toFixed(2),
          });
        } else if (mode === "rotate") {
          setMenuShipPlacement({
            yaw: +(cur.yaw + dx * 0.005).toFixed(4),
          });
        }
        return;
      }
      if (target === "shrine") {
        const cur = getMenuShrinePlacement();
        if (mode === "pan") {
          const speed = 0.2;
          setMenuShrinePlacement({
            offsetX: +(cur.offsetX + dx * speed * MENU_CAM_RIGHT_X).toFixed(2),
            offsetY: +(cur.offsetY - dy * speed).toFixed(2),
            offsetZ: +(cur.offsetZ + dx * speed * MENU_CAM_RIGHT_Z).toFixed(2),
          });
        } else if (mode === "rotate") {
          setMenuShrinePlacement({
            yaw: +(cur.yaw + dx * 0.005).toFixed(4),
            pitch: +Math.max(-Math.PI / 2, Math.min(Math.PI / 2, (cur.pitch || 0) + dy * 0.004)).toFixed(4),
          });
        }
        return;
      }
      const cur = getMenuDioramaPlacement();
      if (mode === "pan") {
        const speed = 0.25;
        setMenuDioramaPlacement({
          offsetX: +(cur.offsetX + dx * speed * MENU_CAM_RIGHT_X).toFixed(2),
          offsetY: +(cur.offsetY - dy * speed).toFixed(2),
          offsetZ: +(cur.offsetZ + dx * speed * MENU_CAM_RIGHT_Z).toFixed(2),
        });
      } else if (mode === "rotate") {
        setMenuDioramaPlacement({
          yaw: +(cur.yaw + dx * 0.005).toFixed(4),
          pitch: +Math.max(-Math.PI / 2, Math.min(Math.PI / 2, (cur.pitch || 0) + dy * 0.004)).toFixed(4),
        });
      }
    };

    const onPointerUp = () => {
      mode = null;
    };

    const onWheel = (event) => {
      if (isInteractive(event.target)) return;
      event.preventDefault();
      if (target === "harbor") {
        const step = -Math.sign(event.deltaY) * 18;
        const cur = getMenuHarborPlacement();
        setMenuHarborPlacement({
          offsetX: +(cur.offsetX + step * MENU_CAM_FWD_X).toFixed(2),
          offsetZ: +(cur.offsetZ + step * MENU_CAM_FWD_Z).toFixed(2),
        });
        return;
      }
      if (target === "mountain") {
        const step = -Math.sign(event.deltaY) * 28;
        const cur = getMenuMountainPlacement();
        setMenuMountainPlacement({
          offsetX: +(cur.offsetX + step * MENU_CAM_FWD_X).toFixed(2),
          offsetZ: +(cur.offsetZ + step * MENU_CAM_FWD_Z).toFixed(2),
        });
        return;
      }
      if (target === "ship") {
        const step = -Math.sign(event.deltaY) * 14;
        const cur = getMenuShipPlacement();
        setMenuShipPlacement({
          offsetX: +(cur.offsetX + step * MENU_CAM_FWD_X).toFixed(2),
          offsetZ: +(cur.offsetZ + step * MENU_CAM_FWD_Z).toFixed(2),
        });
        return;
      }
      if (target === "shrine") {
        const step = -Math.sign(event.deltaY) * 2.5;
        const cur = getMenuShrinePlacement();
        setMenuShrinePlacement({
          offsetX: +(cur.offsetX + step * MENU_CAM_FWD_X).toFixed(2),
          offsetZ: +(cur.offsetZ + step * MENU_CAM_FWD_Z).toFixed(2),
        });
        return;
      }
      const step = -Math.sign(event.deltaY) * 3.5;
      const cur = getMenuDioramaPlacement();
      setMenuDioramaPlacement({
        offsetX: +(cur.offsetX + step * MENU_CAM_FWD_X).toFixed(2),
        offsetZ: +(cur.offsetZ + step * MENU_CAM_FWD_Z).toFixed(2),
      });
    };

    const onContextMenu = (event) => {
      if (isInteractive(event.target)) return;
      event.preventDefault();
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, [dragEnabled, target]);

  const updateField = (key, value) => {
    if (!Number.isFinite(value)) return;
    if (target === "harbor") {
      setMenuHarborPlacement({ [key]: value });
    } else if (target === "mountain") {
      setMenuMountainPlacement({ [key]: value });
    } else if (target === "ship") {
      setMenuShipPlacement({ [key]: value });
    } else if (target === "shrine") {
      setMenuShrinePlacement({ [key]: value });
    } else if (target === "wind") {
      setMenuWindSettings({ [key]: value });
    } else {
      setMenuDioramaPlacement({ [key]: value });
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        className="menu-diorama-debug-toggle"
        onClick={() => setOpen(true)}
      >
        Scene Debug
      </button>
    );
  }

  const rows = target === "harbor"
    ? [
      { key: "offsetX", label: "Pos X", min: -1200, max: 1600, step: 2, val: harbor.offsetX },
      { key: "offsetZ", label: "Pos Z", min: -1200, max: 1600, step: 2, val: harbor.offsetZ },
      { key: "yaw", label: "Yaw (°)", min: -360, max: 360, step: 0.5, deg: true, val: +((harbor.yaw || 0) * RAD_TO_DEG).toFixed(1) },
      { key: "scale", label: "Scale", min: 0.5, max: 6, step: 0.05, val: harbor.scale },
    ]
    : target === "mountain"
      ? [
        { key: "offsetX", label: "Pos X", min: -500, max: 3000, step: 5, val: mountain.offsetX },
        { key: "offsetY", label: "Pos Y", min: -350, max: -120, step: 1, val: mountain.offsetY },
        { key: "offsetZ", label: "Pos Z", min: -1000, max: 2500, step: 5, val: mountain.offsetZ },
        { key: "yaw", label: "Yaw (°)", min: -360, max: 360, step: 0.5, deg: true, val: +((mountain.yaw || 0) * RAD_TO_DEG).toFixed(1) },
        { key: "scale", label: "Scale", min: 0.1, max: 2.5, step: 0.02, val: mountain.scale },
      ]
      : target === "ship"
        ? [
          { key: "offsetX", label: "Pos X", min: -600, max: 1200, step: 2, val: ship.offsetX },
          { key: "offsetY", label: "Pos Y", min: -240, max: -100, step: 0.5, val: ship.offsetY },
          { key: "offsetZ", label: "Pos Z", min: -600, max: 1200, step: 2, val: ship.offsetZ },
          { key: "yaw", label: "Yaw (°)", min: -360, max: 360, step: 0.5, deg: true, val: +((ship.yaw || 0) * RAD_TO_DEG).toFixed(1) },
          { key: "scale", label: "Scale", min: 0.3, max: 6, step: 0.05, val: ship.scale },
        ]
        : target === "shrine"
          ? [
            { key: "offsetX", label: "Pos X", min: -120, max: 120, step: 0.25, val: shrine.offsetX },
            { key: "offsetY", label: "Pos Y", min: -120, max: 40, step: 0.25, val: shrine.offsetY },
            { key: "offsetZ", label: "Pos Z", min: -40, max: 160, step: 0.25, val: shrine.offsetZ },
            { key: "yaw", label: "Yaw (°)", min: -360, max: 360, step: 0.5, deg: true, val: +((shrine.yaw || 0) * RAD_TO_DEG).toFixed(1) },
            { key: "pitch", label: "Pitch (°)", min: -90, max: 90, step: 0.5, deg: true, val: +((shrine.pitch || 0) * RAD_TO_DEG).toFixed(1) },
            { key: "roll", label: "Roll (°)", min: -90, max: 90, step: 0.5, deg: true, val: +((shrine.roll || 0) * RAD_TO_DEG).toFixed(1) },
            { key: "scale", label: "Scale", min: 0.5, max: 35, step: 0.1, val: shrine.scale },
          ]
          : target === "wind"
            ? [
              { key: "strength", label: "Strength", min: 0, max: 3, step: 0.05, val: wind.strength },
              { key: "speed", label: "Speed", min: 0, max: 3, step: 0.05, val: wind.speed },
              { key: "flutter", label: "Flutter", min: 0, max: 3, step: 0.05, val: wind.flutter },
              { key: "groundPlants", label: "Plants", min: 0, max: 3, step: 0.05, val: wind.groundPlants },
            ]
            : [
              { key: "offsetX", label: "Pos X", min: -250, max: 250, step: 0.5, val: diorama.offsetX },
              { key: "offsetY", label: "Pos Y", min: -250, max: 120, step: 0.5, val: diorama.offsetY },
              { key: "offsetZ", label: "Pos Z", min: -250, max: 250, step: 0.5, val: diorama.offsetZ },
              { key: "yaw", label: "Yaw (°)", min: -360, max: 360, step: 0.5, deg: true, val: +((diorama.yaw || 0) * RAD_TO_DEG).toFixed(1) },
              { key: "pitch", label: "Pitch (°)", min: -90, max: 90, step: 0.5, deg: true, val: +((diorama.pitch || 0) * RAD_TO_DEG).toFixed(1) },
              { key: "roll", label: "Roll (°)", min: -90, max: 90, step: 0.5, deg: true, val: +((diorama.roll || 0) * RAD_TO_DEG).toFixed(1) },
              { key: "scale", label: "Scale", min: 0.5, max: 20, step: 0.1, val: diorama.scale },
            ];

  const handleCopy = () => {
    const payload = target === "harbor"
      ? JSON.stringify({
        scale: +harbor.scale.toFixed(4),
        yaw: +(harbor.yaw || 0).toFixed(4),
        offsetX: +harbor.offsetX.toFixed(2),
        offsetY: +harbor.offsetY.toFixed(2),
        offsetZ: +harbor.offsetZ.toFixed(2),
      }, null, 2)
      : target === "mountain"
        ? JSON.stringify({
          scale: +mountain.scale.toFixed(4),
          yaw: +(mountain.yaw || 0).toFixed(4),
          offsetX: +mountain.offsetX.toFixed(2),
          offsetY: +mountain.offsetY.toFixed(2),
          offsetZ: +mountain.offsetZ.toFixed(2),
        }, null, 2)
        : target === "ship"
          ? JSON.stringify({
            scale: +ship.scale.toFixed(4),
            yaw: +(ship.yaw || 0).toFixed(4),
            offsetX: +ship.offsetX.toFixed(2),
            offsetY: +ship.offsetY.toFixed(2),
            offsetZ: +ship.offsetZ.toFixed(2),
          }, null, 2)
          : target === "shrine"
            ? JSON.stringify({
              scale: +shrine.scale.toFixed(3),
              yaw: +(shrine.yaw || 0).toFixed(4),
              pitch: +(shrine.pitch || 0).toFixed(4),
              roll: +(shrine.roll || 0).toFixed(4),
              offsetX: +shrine.offsetX.toFixed(2),
              offsetY: +shrine.offsetY.toFixed(2),
              offsetZ: +shrine.offsetZ.toFixed(2),
            }, null, 2)
            : target === "wind"
              ? JSON.stringify({
                strength: +wind.strength.toFixed(2),
                speed: +wind.speed.toFixed(2),
                flutter: +wind.flutter.toFixed(2),
                groundPlants: +wind.groundPlants.toFixed(2),
              }, null, 2)
              : JSON.stringify({
                scale: +diorama.scale.toFixed(3),
                yaw: +(diorama.yaw || 0).toFixed(4),
                pitch: +(diorama.pitch || 0).toFixed(4),
                roll: +(diorama.roll || 0).toFixed(4),
                offsetX: +diorama.offsetX.toFixed(2),
                offsetY: +diorama.offsetY.toFixed(2),
                offsetZ: +diorama.offsetZ.toFixed(2),
              }, null, 2);
    navigator.clipboard?.writeText(payload).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <aside className="menu-diorama-debug-panel" aria-label="Menu Scene Placement Debug">
      <div className="menu-diorama-debug-header">
        <strong>Menu Scene (Local)</strong>
        <button type="button" onClick={() => setOpen(false)}>Hide</button>
      </div>
      <div className="menu-diorama-debug-tabs" role="tablist" aria-label="Active scene object">
        <button
          type="button"
          role="tab"
          aria-selected={target === "forest"}
          className={target === "forest" ? "is-active" : ""}
          onClick={() => setTarget("forest")}
        >
          Forest
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={target === "harbor"}
          className={target === "harbor" ? "is-active" : ""}
          onClick={() => setTarget("harbor")}
        >
          Harbor
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={target === "mountain"}
          className={target === "mountain" ? "is-active" : ""}
          onClick={() => setTarget("mountain")}
        >
          Mtn
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={target === "ship"}
          className={target === "ship" ? "is-active" : ""}
          onClick={() => setTarget("ship")}
        >
          Ship
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={target === "shrine"}
          className={target === "shrine" ? "is-active" : ""}
          onClick={() => setTarget("shrine")}
        >
          Shrine
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={target === "wind"}
          className={target === "wind" ? "is-active" : ""}
          onClick={() => setTarget("wind")}
        >
          Wind
        </button>
      </div>
      {rows.map((row) => (
        <div className="menu-diorama-debug-row" key={`${target}-${row.key}`}>
          <label htmlFor={`scene-${target}-${row.key}`}>{row.label}</label>
          <input
            id={`scene-${target}-${row.key}`}
            type="range"
            min={row.min}
            max={row.max}
            step={row.step}
            value={row.val}
            onChange={(e) => {
              const num = Number(e.target.value);
              updateField(row.key, row.deg ? +(num * DEG_TO_RAD).toFixed(4) : num);
            }}
          />
          <input
            type="number"
            step={row.step}
            value={row.val}
            onChange={(e) => {
              const num = Number(e.target.value);
              updateField(row.key, row.deg ? +(num * DEG_TO_RAD).toFixed(4) : num);
            }}
          />
        </div>
      ))}
      <p className="menu-diorama-debug-hint">
        {target === "harbor"
          ? "Flat on water (height locked) · Left-drag: slide · Right-drag: yaw · Wheel: depth"
          : target === "mountain" || target === "ship"
            ? "Left-drag: slide on water · Right-drag: yaw · Wheel: depth · Pos Y: height"
            : target === "wind"
              ? "Live breeze controls for pine trees, foreground bushes, and hillside plants"
              : "Left-drag: pan · Right-drag: rotate · Wheel: depth"}
      </p>
      <div className="menu-diorama-debug-actions">
        <button
          type="button"
          className={dragEnabled ? "is-active" : ""}
          onClick={() => setDragEnabled((v) => !v)}
        >
          {dragEnabled ? "Mouse: On" : "Mouse: Off"}
        </button>
        <button
          type="button"
          onClick={() => {
            if (target === "harbor") {
              if (initialHarborRef.current) setMenuHarborPlacement(initialHarborRef.current);
            } else if (target === "mountain") {
              if (initialMountainRef.current) setMenuMountainPlacement(initialMountainRef.current);
            } else if (target === "ship") {
              if (initialShipRef.current) setMenuShipPlacement(initialShipRef.current);
            } else if (target === "shrine") {
              if (initialShrineRef.current) setMenuShrinePlacement(initialShrineRef.current);
            } else if (target === "wind") {
              if (initialWindRef.current) setMenuWindSettings(initialWindRef.current);
            } else if (initialDioramaRef.current) {
              setMenuDioramaPlacement(initialDioramaRef.current);
            }
          }}
        >
          Reset
        </button>
        <button type="button" onClick={handleCopy}>
          {copied ? "Copied!" : "Copy"}
        </button>
      </div>
    </aside>
  );
}

export function AccountApp() {
  const screen = useAccountStore((state) => state.screen);
  const controller = useAccountStore((state) => state.controller);
  const selectedCharacter = useAccountStore((state) => state.selectedCharacter);
  const creatorAvatarIndex = useAccountStore((state) => state.creatorAvatarIndex || 0);
  const [introAccepted, setIntroAccepted] = useState(false);
  const harborLoad = useMenuHarborLoadState();
  const [menuRevealReady, setMenuRevealReady] = useState(() => harborLoad.ready);
  const sawLoadingPanelRef = useRef(false);

  // Keep the 3D stage camera smoothly zoomed in across Character Select,
  // Story Mode / Free Roam choice, and Character Creation without zooming out
  // between steps.
  useEffect(() => {
    const inCharacterFlow = screen === "characterSelect" || screen === "characterCreate";
    if (!inCharacterFlow) {
      setMenuCharacterPreview({ character: null, zoomed: false });
      return;
    }
    const playable = controller?.playableCharacters || [];
    const activeAvatar = screen === "characterCreate"
      ? (playable[creatorAvatarIndex] || null)
      : (selectedCharacter ? avatarFor(selectedCharacter, playable) : null);
    setMenuCharacterPreview({ character: activeAvatar, zoomed: true });
  }, [screen, controller, selectedCharacter, creatorAvatarIndex]);
  useEffect(() => {
    const media = globalThis.window?.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return undefined;
    const onSchemeChange = (event) => {
      if (readStoredEntryTheme()) return;
      useAccountStore.setState({ entryTheme: event.matches ? "dark" : "light" });
    };
    media.addEventListener?.("change", onSchemeChange);
    return () => media.removeEventListener?.("change", onSchemeChange);
  }, []);
  const wantsMenu = screen !== "entry" || introAccepted;
  useEffect(() => {
    if (!wantsMenu || screen === "closed") {
      sawLoadingPanelRef.current = false;
      setMenuRevealReady(harborLoad.ready);
      return undefined;
    }
    if (!harborLoad.ready) {
      sawLoadingPanelRef.current = true;
      setMenuRevealReady(false);
      return undefined;
    }
    // If the loading panel was shown, let the bar visibly reach 100% before
    // fading the panel out and revealing the 3D menu scene.
    if (sawLoadingPanelRef.current) {
      const timer = window.setTimeout(() => {
        sawLoadingPanelRef.current = false;
        setMenuRevealReady(true);
      }, 280);
      return () => window.clearTimeout(timer);
    }
    setMenuRevealReady(true);
    return undefined;
  }, [wantsMenu, screen, harborLoad.ready]);
  useEffect(() => {
    // Closing character selection must release the same menu-visibility
    // state used by the gameplay input router, not just remove its DOM.
    if (screen === "closed") {
      setAccountMenuVisible(false);
      return;
    }
    if (screen === "cutscenes" && !introAccepted) {
      setIntroAccepted(true);
    }
    // Keep the splash screen visible behind the loading panel until every
    // 3D menu asset reaches 100%, then crossfade cleanly to the full menu.
    setAccountMenuVisible(wantsMenu && menuRevealReady);
  }, [screen, introAccepted, wantsMenu, menuRevealReady]);
  if (screen === "closed") {
    return null;
  }
  const waitingForMenuScene = wantsMenu && !menuRevealReady;
  let content = null;
  if (screen === "entry" && !introAccepted) {
    content = (
      <IntroPrompt
        onContinue={() => {
          setIntroAccepted(true);
        }}
      />
    );
  } else if (!waitingForMenuScene) {
    switch (screen) {
      case "cutscenes":
        content = <CutsceneSelectionScreen />;
        break;
      case "guestWarning":
        content = <GuestWarningScreen />;
        break;
      case "credentials":
        content = <CredentialsScreen />;
        break;
      case "connecting":
        content = <ConnectingScreen />;
        break;
      case "characterSelect":
        content = <CharacterSelectScreen />;
        break;
      case "characterCreate":
        content = <CharacterCreateScreen />;
        break;
      case "graphicsMode":
        content = <GraphicsModeScreen />;
        break;
      case "deleteCharacter":
        content = <DeleteCharacterScreen />;
        break;
      case "sessionEnded":
        content = <SessionEndedScreen />;
        break;
      default:
        content = (
          <EntryScreen
            revealAnimation
            onClose={() => {
              setAccountMenuVisible(false);
              setIntroAccepted(false);
            }}
          />
        );
        break;
    }
  }
  const showMenuBackdrop = wantsMenu && menuRevealReady;
  return (
    <>
      <MenuHarborLoadingOverlay
        loadState={harborLoad}
        visible={waitingForMenuScene}
      />
      {false && import.meta.env.DEV && showMenuBackdrop && (
        <MenuDioramaDebugPanel />
      )}
      {!wantsMenu && <EntryThemeToggle />}
      {content}
    </>
  );
}

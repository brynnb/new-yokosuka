import { useMemo, useRef, useState } from "react";
import {
  Badge,
  Box,
  Button,
  Dialog,
  Flex,
  IconButton,
  ScrollArea,
  Text,
} from "@radix-ui/themes";

import { CASSETTE_SOURCES } from "../../../src/CassetteCatalog.js";
import { CASSETTE_STATE } from "../../audio/CassettePlayerRuntime.js";
import {
  cassettePlayerActions,
  closeCassettePlayer,
  openCassettePlayer,
  useCassettePlayerStore,
} from "./cassettePlayerStore.js";

function formatClock(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

const SOURCE_FILTERS = Object.freeze([
  { id: "all", label: "All (28)" },
  { id: CASSETTE_SOURCES.TOMATO_STORE, label: "Tomato Mart" },
  { id: CASSETTE_SOURCES.RAFFLE_3RD_PRIZE, label: "Raffle" },
  { id: CASSETTE_SOURCES.HARBOR_LOUNGE, label: "Harbor" },
  { id: CASSETTE_SOURCES.HAZUKI_RESIDENCE, label: "Hazuki" },
]);

function CassetteReels({ state }) {
  const spinClass = state === CASSETTE_STATE.PLAYING
    ? "cassette-reel-spinning"
    : state === CASSETTE_STATE.FAST_FORWARDING
      ? "cassette-reel-fast-forward"
      : state === CASSETTE_STATE.REWINDING
        ? "cassette-reel-rewind"
        : "";
  return (
    <div className={`cassette-window ${spinClass}`} aria-hidden="true">
      <svg viewBox="0 0 180 48" className="cassette-reels-svg">
        <rect x="6" y="4" width="168" height="40" rx="8" className="cassette-window-frame" />
        <g className="cassette-reel cassette-reel-left" transform="translate(52 24)">
          <circle r="13" className="cassette-reel-hub" />
          <line x1="-8" y1="0" x2="8" y2="0" className="cassette-reel-spoke" />
          <line x1="0" y1="-8" x2="0" y2="8" className="cassette-reel-spoke" />
          <circle r="4" className="cassette-reel-core" />
        </g>
        <rect x="72" y="16" width="36" height="16" rx="3" className="cassette-tape-bridge" />
        <g className="cassette-reel cassette-reel-right" transform="translate(128 24)">
          <circle r="13" className="cassette-reel-hub" />
          <line x1="-8" y1="0" x2="8" y2="0" className="cassette-reel-spoke" />
          <line x1="0" y1="-8" x2="0" y2="8" className="cassette-reel-spoke" />
          <circle r="4" className="cassette-reel-core" />
        </g>
      </svg>
    </div>
  );
}

export function CassettePlayerApp() {
  const {
    open,
    state,
    playing,
    cutsceneActive,
    cutsceneInterrupted,
    bgmOverridden,
    activeTape,
    currentTime,
    duration,
    repeatOne,
    ownedKeys,
    tapes,
  } = useCassettePlayerStore();
  const [filter, setFilter] = useState("all");
  const closeRef = useRef(null);

  const ownedSet = useMemo(() => new Set(ownedKeys), [ownedKeys]);
  const filteredTapes = useMemo(() => {
    if (filter === "all") return tapes;
    return tapes.filter((tape) => tape.source === filter);
  }, [filter, tapes]);

  const statusText = cutsceneActive && cutsceneInterrupted
    ? "PAUSED (CUTSCENE)"
    : state === CASSETTE_STATE.PLAYING
      ? "PLAY"
      : state === CASSETTE_STATE.PAUSED
        ? "PAUSE"
        : state === CASSETTE_STATE.FAST_FORWARDING
          ? "FF >>"
          : state === CASSETTE_STATE.REWINDING
            ? "<< REW"
            : "STOP";

  return (
    <>
      <Dialog.Root
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeCassettePlayer();
        }}
      >
        <Dialog.Content
          id="cassette-player-overlay"
          className="menu-framed-surface cassette-deck-dialog"
          maxWidth="540px"
          aria-labelledby="cassette-player-title"
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            closeRef.current?.focus();
          }}
        >
          <Flex align="center" justify="between" gap="3">
            <Flex align="center" gap="2">
              <Dialog.Title id="cassette-player-title" as="h2" trim="normal" mb="0">
                Cassette Player
              </Dialog.Title>
              <Badge color={bgmOverridden ? "amber" : "gray"} variant="soft" size="1">
                {bgmOverridden ? "Walkman BGM" : "Area BGM"}
              </Badge>
            </Flex>
            <Dialog.Close>
              <IconButton
                ref={closeRef}
                type="button"
                color="gray"
                variant="soft"
                aria-label="Close cassette player"
              >
                ×
              </IconButton>
            </Dialog.Close>
          </Flex>

          <div className="cassette-deck-chassis">
            <div className="cassette-lcd-panel" role="status" aria-live="polite">
              <div className="cassette-lcd-top">
                <span className="cassette-lcd-status">{statusText}</span>
                <span className="cassette-lcd-clock">
                  {formatClock(currentTime)} / {formatClock(duration)}
                </span>
              </div>
              <div className="cassette-lcd-track">
                {activeTape?.walkmanLabel ?? "NO TAPE"}
              </div>
              <div className="cassette-lcd-sub">
                {activeTape ? `${activeTape.name} · ${activeTape.sourceLabel}` : "Select a tape"}
              </div>
            </div>

            <CassetteReels state={state} />

            <div className="cassette-scrubber-row">
              <input
                type="range"
                className="cassette-scrubber"
                min={0}
                max={Math.max(1, Math.floor(duration))}
                value={Math.min(Math.floor(duration), Math.floor(currentTime))}
                onChange={(event) => cassettePlayerActions.seekTo(Number(event.target.value))}
                aria-label="Tape position"
              />
            </div>

            <div className="cassette-transport" role="group" aria-label="Cassette transport controls">
              <Button
                type="button"
                size="2"
                variant="soft"
                color="gray"
                onClick={() => cassettePlayerActions.previousTrack()}
                aria-label="Previous tape"
                title="Previous tape"
              >
                ⏮
              </Button>
              <Button
                type="button"
                size="2"
                variant={state === CASSETTE_STATE.REWINDING ? "solid" : "soft"}
                color={state === CASSETTE_STATE.REWINDING ? "amber" : "gray"}
                onMouseDown={() => cassettePlayerActions.rewind()}
                onMouseUp={() => cassettePlayerActions.stopSeek({ resumePlay: true })}
                onMouseLeave={() => {
                  if (state === CASSETTE_STATE.REWINDING) {
                    cassettePlayerActions.stopSeek({ resumePlay: false });
                  }
                }}
                onClick={() => {
                  if (state === CASSETTE_STATE.REWINDING) {
                    cassettePlayerActions.stopSeek({ resumePlay: false });
                  } else {
                    cassettePlayerActions.rewind();
                  }
                }}
                aria-label="Rewind"
                title="Rewind"
              >
                ⏪
              </Button>
              <Button
                type="button"
                size="2"
                variant="solid"
                color={playing ? "amber" : "teal"}
                className="cassette-play-button"
                onClick={() => cassettePlayerActions.togglePlayPause()}
                aria-label={playing ? "Pause" : "Play"}
                title={playing ? "Pause" : "Play"}
              >
                {playing ? "⏸ Pause" : "▶ Play"}
              </Button>
              <Button
                type="button"
                size="2"
                variant="soft"
                color="gray"
                onClick={() => cassettePlayerActions.stop()}
                aria-label="Stop"
                title="Stop and restore area BGM"
              >
                ■
              </Button>
              <Button
                type="button"
                size="2"
                variant={state === CASSETTE_STATE.FAST_FORWARDING ? "solid" : "soft"}
                color={state === CASSETTE_STATE.FAST_FORWARDING ? "amber" : "gray"}
                onMouseDown={() => cassettePlayerActions.fastForward()}
                onMouseUp={() => cassettePlayerActions.stopSeek({ resumePlay: true })}
                onMouseLeave={() => {
                  if (state === CASSETTE_STATE.FAST_FORWARDING) {
                    cassettePlayerActions.stopSeek({ resumePlay: false });
                  }
                }}
                onClick={() => {
                  if (state === CASSETTE_STATE.FAST_FORWARDING) {
                    cassettePlayerActions.stopSeek({ resumePlay: false });
                  } else {
                    cassettePlayerActions.fastForward();
                  }
                }}
                aria-label="Fast forward"
                title="Fast forward"
              >
                ⏩
              </Button>
              <Button
                type="button"
                size="2"
                variant="soft"
                color="gray"
                onClick={() => cassettePlayerActions.nextTrack()}
                aria-label="Next tape"
                title="Next tape"
              >
                ⏭
              </Button>
              <Button
                type="button"
                size="2"
                variant={repeatOne ? "solid" : "soft"}
                color={repeatOne ? "teal" : "gray"}
                onClick={() => cassettePlayerActions.toggleRepeatOne()}
                aria-label="Toggle repeat tape"
                aria-pressed={repeatOne}
                title="Repeat tape"
              >
                🔁
              </Button>
            </div>
          </div>

          <Flex gap="1" wrap="wrap" mt="3" className="cassette-filter-row">
            {SOURCE_FILTERS.map((tab) => (
              <Button
                key={tab.id}
                type="button"
                size="1"
                variant={filter === tab.id ? "solid" : "soft"}
                color={filter === tab.id ? "teal" : "gray"}
                onClick={() => setFilter(tab.id)}
              >
                {tab.label}
              </Button>
            ))}
          </Flex>

          <ScrollArea
            type="auto"
            scrollbars="vertical"
            mt="2"
            style={{ maxHeight: "min(280px, 38dvh)" }}
          >
            <Box className="cassette-tape-list" role="listbox" aria-label="Cassette tapes">
              {filteredTapes.map((tape) => {
                const isSelected = activeTape?.key === tape.key;
                const isOwned = ownedSet.has(tape.key);
                return (
                  <button
                    key={tape.key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`cassette-tape-row ${isSelected ? "is-selected" : ""}`}
                    onClick={() => cassettePlayerActions.play(tape.key)}
                  >
                    <span className="cassette-tape-index">
                      {String(tape.index + 1).padStart(2, "0")}
                    </span>
                    <span className="cassette-tape-meta">
                      <span className="cassette-tape-name">{tape.name}</span>
                      <span className="cassette-tape-lcd-tag">{tape.walkmanLabel}</span>
                    </span>
                    <span className="cassette-tape-source">
                      {isOwned ? "Owned" : tape.priceYen ? `¥${tape.priceYen}` : "Raffle"}
                    </span>
                  </button>
                );
              })}
            </Box>
          </ScrollArea>

          <Text as="div" size="1" color="gray" mt="2">
            Playing a tape overrides area music and pauses cleanly during cutscenes.
          </Text>
        </Dialog.Content>
      </Dialog.Root>
    </>
  );
}

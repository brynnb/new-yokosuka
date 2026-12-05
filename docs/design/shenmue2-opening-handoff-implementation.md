# Shenmue II Opening Handoff Implementation Plan

This document specifies the concrete two-checkpoint handoff from the Shenmue I
closing credits to playable Shenmue II Worker's Pier (`s2ar02`), the client
catalog and server contract synchronization steps, the `s2ar01` outdoor world
fix, and the Disc 1 opening asset evidence captured in
[`tools/evidence/shenmue2-opening-pack-prototype.json`](../../tools/evidence/shenmue2-opening-pack-prototype.json).

## 1. Two-Checkpoint Handoff Wiring

The handoff uses two durable, retry-safe Story checkpoints inside the existing
server-owned Yarn, travel, region, and presentation architecture rather than a
single monolithic transition or a third play mode:

```text
story-s1-closing-credits (world: s1-voyage, area: MEND)
        │  [Checkpoint 1: closing credits completed/skipped]
        ▼
s2ar01 (area: AR01, "Worker's Pier Intro Area", outdoor interior: false)
        │  [Checkpoint 2: s2.ar01.opening triggered -> story-s2-opening acknowledged]
        ▼
s2ar02 (area: AR02, "Worker's Pier", playable Hong Kong arrival)
```

### Checkpoint 1: `story-s1-closing-credits` -> `s2ar01`

1. **Trigger & Existing S1 Event**
   - Region: `s1.voyage.closing-credits` in [`play/data/story-regions.json`](../../play/data/story-regions.json) (`worldId: "s1-voyage"`, `area: "MEND"`, `trigger: "enter"`, `requiredFlags: ["story.s1.departure.completed"]`, `completedFlag: "story.s1.closing-credits.completed"`).
   - Activity: `s1.voyage.closing-credits.scene` in [`play/scripts/ScriptEventPresentationCatalog.js`](../../play/scripts/ScriptEventPresentationCatalog.js) (`kind: "closing-credits"`, `durableEffects: "forbidden"`, `returnPlayerState: true`).
2. **Completion & Atomic Handoff**
   - When the closing credits complete naturally or are explicitly skipped, the server commits `story.s1.closing-credits.completed` and executes named Story travel to `s2.arrival.workers-pier-intro` (`worldId: "s2ar01"`, `area: "AR01"`, `entry: 1`).
   - Destination spawn coordinates come from the verified `AREATBL1.BIN` offset `0x1550` record (`destinationTableSha256: 5b6fbc313bfc037ff56992af6fb271d5a82b60e88c06da2f42899a9d539077cf`):
     - `position`: `[-187.5, 100.30000305175781, 326]`
     - `yaw`: `-1.5707963267948966` (`-π/2`)
   - Escape/cancel during credits continues to leave `story.s1.closing-credits.completed` unset and keeps the player on `s1-voyage`.
3. **Why a Separate Checkpoint**
   - Persisting arrival at `s2ar01` with `story.s1.closing-credits.completed` keeps S1 completion durable and recoverable if the player disconnects, reloads, or cancels during the Shenmue II opening sequence.

### Checkpoint 2: `s2ar01` -> `story-s2-opening` -> `s2ar02`

1. **Region Gate in `s2ar01`**
   - Add region `s2.ar01.opening` to the authoritative server region catalog (`internal/scriptevent/story_regions.json` -> [`play/data/story-regions.json`](../../play/data/story-regions.json)):
     - `area`: `"AR01"`
     - `worldId`: `"s2ar01"`
     - `actor`: `"AKIR"`
     - `trigger`: `"enter"`
     - `playMode`: `"story"`
     - `openingCompleted`: `true`
     - `requiredFlags`: `["story.s1.closing-credits.completed"]`
     - `completedFlag`: `"story.s2.opening.completed"`
     - `min` / `max`: tight volume enclosing the `s2ar01` arrival spawn `[-187.5, 100.30000305175781, 326]` (e.g., `[-191.5, 98.5, 322]` to `[-183.5, 103.5, 330]`).
2. **Presentation Activity (`story-s2-opening`)**
   - Declare closed capability `{"kind": "activity", "identifier": "s2.ar01.opening.scene"}` in `internal/scriptcontent/commands.v1.json` -> [`play/data/server-command-registry.json`](../../play/data/server-command-registry.json).
   - Register `"s2.ar01.opening.scene"` in `ACTIVITIES` inside [`play/scripts/ScriptEventPresentationCatalog.js`](../../play/scripts/ScriptEventPresentationCatalog.js) with `area: "AR01"`, `durableEffects: "forbidden"`, `returnPlayerState: true`, and `cutscene: { id: "story-s2-opening", packageId: "s2-opening", worldId: "s2ar01", storyPresentation: true, ... }`.
   - Cancellation/Escape aborts presentation cleanly without granting `story.s2.opening.completed`, leaving the player in `s2ar01` so the opening can be retried on re-entry or reload.
3. **Completion & Atomic Handoff to `s2ar02`**
   - Only after the server receives acknowledged completion of `story-s2-opening` does it atomically commit `story.s2.opening.completed` and travel the player to named destination `s2.arrival.workers-pier`:
     - `worldId`: `"s2ar02"`
     - `area`: `"AR02"`
     - `entry`: `5`
     - `position`: `[-187.5, 100.30000305175781, 326]`
     - `yaw`: `-1.5707963267948966`
     - Provenance: matches `s2-ar01-areatbl-1-to-ar02-5-generated-return` in [`play/data/shenmue2-boundary-transitions.json`](../../play/data/shenmue2-boundary-transitions.json) (`AREATBL1.BIN` offset `0x1550`).

## 2. Exact Client Catalog & Server Contract Sync Steps

All scripting catalogs are owned by the server repository and mirrored into the
client repository via [`scripts/check-server-contract.mjs`](../../scripts/check-server-contract.mjs).
Never hand-edit mirrored JSON files in `play/data/` without updating their
authoritative server source first.

1. **Extend Server Validation & Catalogs (Server Repo)**
   - Extend Story destination ID/scene validation beyond `^s1\.[a-z0-9.-]+$` (and scenes `1..3`) to accept `s2.*` destinations and Shenmue II disc/scene provenance, as noted in [`docs/design/shenmue2-story-feasibility.md`](shenmue2-story-feasibility.md).
   - Add `s2.arrival.workers-pier-intro` (`s2ar01`) and `s2.arrival.workers-pier` (`s2ar02`) to `internal/scriptcontent/story_travel.v1.json`.
   - Add region `s2.ar01.opening` to `internal/scriptevent/story_regions.json`.
   - Add closed capabilities to `internal/scriptcontent/commands.v1.json`:
     - `{"kind": "story-destination", "identifier": "s2.arrival.workers-pier-intro", ...}`
     - `{"kind": "story-destination", "identifier": "s2.arrival.workers-pier", ...}`
     - `{"kind": "bounds", "identifier": "s2.ar01.opening", ...}`
     - `{"kind": "activity", "identifier": "s2.ar01.opening.scene", ...}`
   - Wire the Yarn scripts for `closing-credits` (checkpoint 1 travel) and `story-s2-opening` (checkpoint 2 presentation + travel).
2. **Sync Authoritative Catalogs into the Client Repo**
   - Run:
     ```bash
     node scripts/check-server-contract.mjs --sync-scripting
     ```
   - This deterministically syncs `play/data/server-command-registry.json`, `play/data/story-regions.json`, `play/data/story-destinations.json`, and the six companion scripting catalogs from the server repo.
3. **Update Client Presentation Catalog**
   - Add `"s2.ar01.opening.scene"` to `ACTIVITIES` in [`play/scripts/ScriptEventPresentationCatalog.js`](../../play/scripts/ScriptEventPresentationCatalog.js).
   - `ScriptEventPresentationCatalog.js` enforces `requireExactCapabilities("activity", ACTIVITIES)` at module load time; the client will throw immediately if `play/data/server-command-registry.json` and `ACTIVITIES` diverge.
4. **Verify Contract & Test Suites**
   - Run in the client repo:
     ```bash
     npm run server:check-contract
     npm run server:test
     npm test
     npm run docs:check
     ```

## 3. `s2ar01` Outdoor `interior: false` Fix

### Root Cause

In [`tools/worlds/build_shenmue2_boundary_transition_catalog.mjs`](../../tools/worlds/build_shenmue2_boundary_transition_catalog.mjs)
(lines 700–711), every area listed in `AREA_LABELS` is emitted into
`play/data/shenmue2-boundary-transitions.json` with `interior: true`
unconditionally:

```js
const worlds = Object.entries(AREA_LABELS).map(([area, label]) => {
  const inbound = transitions.find((transition) => transition.destination.area === area);
  if (!inbound) throw new Error(`No generated inbound transition for ${area}`);
  return {
    id: `s2${area.toLowerCase()}`,
    area,
    label,
    interior: true,
    prefix: `S2DC_D1_${area}_MPK00`,
    spawn: inbound.destination.browserSpawn,
  };
});
```

Because [`play/config/worlds.js`](../../play/config/worlds.js) constructs
`SHENMUE2_TRAVERSABLE_WORLDS` directly from that catalog:

```js
interior: definition.interior,
fixedTimeOfDayIndex: definition.interior ? 0 : undefined,
```

`s2ar01` ("Worker's Pier Intro Area") is currently misclassified as an interior
world with a locked `fixedTimeOfDayIndex: 0` instead of an outdoor pier.

### Fix Steps

1. In `tools/worlds/build_shenmue2_boundary_transition_catalog.mjs`, define an
   explicit outdoor set for non-interior `AREA_LABELS` zones:
   ```js
   const OUTDOOR_TRAVERSABLE_AREAS = new Set(["AR01"]);
   ```
   and emit `interior: !OUTDOOR_TRAVERSABLE_AREAS.has(area)` when building the
   `worlds` array.
2. Regenerate [`play/data/shenmue2-boundary-transitions.json`](../../play/data/shenmue2-boundary-transitions.json):
   ```bash
   npm run extract:shenmue2-boundary-transitions
   ```
3. Confirm `s2ar01` now has `"interior": false` in
   `play/data/shenmue2-boundary-transitions.json`. Because `play/config/worlds.js`
   derives both `interior` and `fixedTimeOfDayIndex` from `definition.interior`,
   no duplicate world entry is needed in `play/config/worlds.js`.

## 4. Disc 1 Opening Pack Prototype Evidence

[`tools/cutscenes/build_shenmue2_opening_pack.mjs`](../../tools/cutscenes/build_shenmue2_opening_pack.mjs)
hashes all seven Disc 1 opening source files (`OP02`, `0004`, and `AR01`
`MAPINFO.BIN`, `MPK00.PKS`, and `SLEP.PKS`) and extracts all 15 embedded `TRCK`
scenes into [`tools/evidence/shenmue2-opening-pack-prototype.json`](../../tools/evidence/shenmue2-opening-pack-prototype.json).

Key format findings verified across all 15 scenes:

- **ASEQ v7 header**: Unlike Shenmue I ASEQ, ASEQ v7 inserts a 16-byte
  null-terminated `.qst` sequence name immediately after `durationFrames`
  (`offset + 16 .. offset + 32`), and command type `3` (`motion`) carries
  `argc = 6` (with argument 5 as a `float32` playback speed, `1.0`).
- **ACAM / AMOV / ASTR compatibility**: All 15 scenes parse cleanly with exact
  `-1` ASEQ terminators, zero trailing bytes, valid single-camera `ACAM`
  tracks, valid 9-channel `AMOV` actor splines, and resolved `ASTR` voice/sound
  references (46 voice cues and 250 sound cues total across 427.833 seconds).

| Area | Source | Embedded Scenes | Total Duration (s) | Voice Cues | Sound Cues |
| --- | --- | --- | --- | --- | --- |
| `OP02` | `SCENE/01/OP02/MAPINFO.BIN` | `SCEX` (`0001A010.qst`) | 80.000 | 9 | 15 |
| `0004` | `SCENE/01/0004/MAPINFO.BIN` | `SCEX` (`0004A000.qst`) | 125.333 | 0 | 90 |
| `AR01` | `SCENE/01/AR01/MAPINFO.BIN` | `AU01`–`AU05`, `YORU` (6 scenes) | 152.167 | 32 | 90 |
| `AR01` | `SCENE/01/AR01/SLEP.PKS::AUTHOR.AUTH` | `SLP0`–`SLP2`, `WUP0`–`WUP2`, `NBAD` (7 scenes) | 70.333 | 5 | 55 |

To regenerate or verify the prototype evidence JSON:

```bash
node tools/cutscenes/build_shenmue2_opening_pack.mjs --disc-root <disc1-data-dir> --check
```

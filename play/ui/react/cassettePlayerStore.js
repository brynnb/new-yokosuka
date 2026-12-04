import { create } from "zustand";
import { CASSETTE_TAPES } from "../../../src/CassetteCatalog.js";

const callbacks = {
  onOpen: () => {},
  onClose: () => {},
  play: () => {},
  pause: () => {},
  togglePlayPause: () => {},
  stop: () => {},
  nextTrack: () => {},
  previousTrack: () => {},
  fastForward: () => {},
  rewind: () => {},
  stopSeek: () => {},
  seekTo: () => {},
  selectTape: () => {},
  toggleRepeatOne: () => {},
};

export const useCassettePlayerStore = create(() => ({
  open: false,
  state: "stopped",
  playing: false,
  seeking: false,
  cutsceneActive: false,
  cutsceneInterrupted: false,
  bgmOverridden: false,
  activeTape: CASSETTE_TAPES.find((t) => t.key === "tape_shenmue") ?? CASSETTE_TAPES[0],
  activeTapeKey: "tape_shenmue",
  activeTapeIndex: 26,
  currentTime: 0,
  duration: 180,
  repeatOne: false,
  ownedKeys: ["tape_shenmue", "tape_sha_hua"],
  tapes: CASSETTE_TAPES,
}));

export function configureCassettePlayerUi(nextCallbacks) {
  Object.assign(callbacks, nextCallbacks);
}

export function syncCassettePlayerState(snapshot) {
  if (!snapshot) return;
  useCassettePlayerStore.setState({
    state: snapshot.state,
    playing: snapshot.playing,
    seeking: snapshot.seeking,
    cutsceneActive: snapshot.cutsceneActive,
    cutsceneInterrupted: snapshot.cutsceneInterrupted,
    bgmOverridden: snapshot.bgmOverridden,
    activeTape: snapshot.activeTape,
    activeTapeKey: snapshot.activeTapeKey,
    activeTapeIndex: snapshot.activeTapeIndex,
    currentTime: snapshot.currentTime,
    duration: snapshot.duration,
    repeatOne: snapshot.repeatOne,
    ownedKeys: snapshot.ownedKeys,
    tapes: snapshot.tapes,
  });
}

export function openCassettePlayer({ tapeKey = null, autoPlay = false } = {}) {
  const wasOpen = useCassettePlayerStore.getState().open;
  useCassettePlayerStore.setState({ open: true });
  if (!wasOpen) callbacks.onOpen();
  if (tapeKey) {
    callbacks.selectTape(tapeKey, { autoPlay });
  }
}

export function closeCassettePlayer() {
  if (!useCassettePlayerStore.getState().open) return;
  useCassettePlayerStore.setState({ open: false });
  callbacks.onClose();
}

export function toggleCassettePlayer() {
  if (useCassettePlayerStore.getState().open) closeCassettePlayer();
  else openCassettePlayer();
}

export const cassettePlayerActions = Object.freeze({
  play: (tapeKey) => callbacks.play(tapeKey),
  pause: () => callbacks.pause(),
  togglePlayPause: () => callbacks.togglePlayPause(),
  stop: () => callbacks.stop(),
  nextTrack: () => callbacks.nextTrack(),
  previousTrack: () => callbacks.previousTrack(),
  fastForward: () => callbacks.fastForward(),
  rewind: () => callbacks.rewind(),
  stopSeek: (options) => callbacks.stopSeek(options),
  seekTo: (seconds) => callbacks.seekTo(seconds),
  selectTape: (tapeKey, options) => callbacks.selectTape(tapeKey, options),
  toggleRepeatOne: () => callbacks.toggleRepeatOne(),
});

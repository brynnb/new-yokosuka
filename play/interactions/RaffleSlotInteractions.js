import {
  buildRaffleDrawRequest,
  formatRaffleOutcome,
  getRaffleStore,
} from "../../src/RaffleCatalog.js";
import {
  buildSlotSpinRequest,
  formatSlotOutcome,
  SLOT_MAX_LINES,
  SLOT_STAKES,
} from "../../src/SlotHouseMachine.js";

function createRequestId(prefix) {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

/**
 * Client-side presentation controller for server-authoritative Shenmue raffle
 * draws (Tomato Convenience Store, Abe Store, Harbor Lounge) and Slot House
 * spins. Never computes authoritative outcomes locally; submits requests to
 * the server and presents returned results through existing vignette/UI hooks.
 */
export class RaffleSlotInteractions {
  constructor({
    sendMessage = null,
    vignetteRuntime = null,
    showHint = null,
    onRaffleResult = null,
    onSlotResult = null,
  } = {}) {
    this.sendMessage = typeof sendMessage === "function" ? sendMessage : null;
    this.vignetteRuntime = vignetteRuntime || null;
    this.showHint = typeof showHint === "function" ? showHint : null;
    this.onRaffleResult = typeof onRaffleResult === "function" ? onRaffleResult : null;
    this.onSlotResult = typeof onSlotResult === "function" ? onSlotResult : null;
    this.pendingRaffles = new Map();
    this.pendingSlots = new Map();
  }

  requestRaffleDraw({
    storeId,
    holiday = false,
    preferredKey = "",
    useWinningCan = false,
    requestId = createRequestId("raffle"),
  }) {
    const store = getRaffleStore(storeId);
    if (!store) {
      throw new Error(`Unknown raffle store: ${storeId}`);
    }
    const payload = buildRaffleDrawRequest({
      requestId,
      storeId: store.id,
      holiday,
      preferredKey,
      useWinningCan,
    });
    this.pendingRaffles.set(requestId, payload);
    this.vignetteRuntime?.triggerById?.("shopRaffleDraw", {
      area: store.worldId.toUpperCase(),
      storeId: store.id,
    });
    this.sendMessage?.(payload);
    return payload;
  }

  handleRaffleResult(message) {
    if (!message || message.type !== "raffle_result") return null;
    this.pendingRaffles.delete(message.requestId);
    const presentation = formatRaffleOutcome(message);
    if (this.showHint) {
      this.showHint(`${presentation.title}: ${presentation.subtitle}`);
    }
    this.onRaffleResult?.(message, presentation);
    return presentation;
  }

  requestSlotSpin({
    machineId = "dslt-slot-0",
    level = 2,
    linesPlayed = 5,
    stakePerLine = 1,
    requestId = createRequestId("slot"),
  } = {}) {
    if (!Number.isInteger(linesPlayed) || linesPlayed < 1 || linesPlayed > SLOT_MAX_LINES) {
      throw new Error(`Invalid linesPlayed: ${linesPlayed}`);
    }
    if (!SLOT_STAKES.includes(stakePerLine)) {
      throw new Error(`Invalid stakePerLine: ${stakePerLine}`);
    }
    const payload = buildSlotSpinRequest({
      requestId,
      machineId,
      level,
      linesPlayed,
      stakePerLine,
    });
    this.pendingSlots.set(requestId, payload);
    this.sendMessage?.(payload);
    return payload;
  }

  handleSlotResult(message) {
    if (!message || message.type !== "slot_result") return null;
    this.pendingSlots.delete(message.requestId);
    const presentation = formatSlotOutcome(message);
    if (this.showHint) {
      this.showHint(`${presentation.headline} — ${presentation.detail}`);
    }
    this.onSlotResult?.(message, presentation);
    return presentation;
  }
}

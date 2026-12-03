// FUN_0c092f14 resolves every scheduled-actor motion request through a
// process-wide linked list of registered motion-bank ranges. The operation
// which submitted the request does not select the bank.
//
// These two ranges were verified against the live registry at 0x0c218408:
//   (0x0000, 0x0618) -> MOTION.BIN (1559 sequences)
//   (0x8000, 0x8358) -> M_MOBJ.BIN (855 sequences)
//
// Both bounds are exclusive in the original lookup. Sequence indices are
// zero-based, while the registered motion IDs begin one after the lower bound.
export const SCHEDULED_ACTOR_MOTION_BANK_RANGES = Object.freeze([
  Object.freeze({
    bank: "free",
    lowerExclusive: 0x0000,
    upperExclusive: 0x0618,
  }),
  Object.freeze({
    bank: "mobj",
    lowerExclusive: 0x8000,
    upperExclusive: 0x8358,
  }),
]);

export function scheduledActorMotionId(motionStateId) {
  return Number.isInteger(motionStateId)
    ? motionStateId & 0xffff
    : null;
}

export function resolveScheduledActorMotionState(motionStateId) {
  const motionId = scheduledActorMotionId(motionStateId);
  if (motionId === null) return null;
  const range = SCHEDULED_ACTOR_MOTION_BANK_RANGES.find(
    (candidate) => (
      motionId > candidate.lowerExclusive
      && motionId < candidate.upperExclusive
    ),
  );
  if (!range) return null;
  return Object.freeze({
    bank: range.bank,
    index: motionId - range.lowerExclusive - 1,
    motionId,
  });
}

// The subtype-1 operation-0x17 update at FUN_0c0f84b4 calls the game's PRNG,
// reduces the result modulo two through FUN_0c1dc440, and uses that result to
// index the first two 32-bit control values at record +0x1c. These are the
// authored ambient motions for a linked interaction target. The third value
// at +0x24 participates in the interaction transition and is not the standing
// ambient-motion choice.
export function scheduledActorInteractionMotionCandidates(controlValues) {
  if (!Array.isArray(controlValues)) return [];
  return controlValues.slice(0, 2).flatMap((value) => (
    resolveScheduledActorMotionState(value) ? [value & 0xffff] : []
  ));
}

function collectOperation1aMotionIds(record) {
  const ids = [];
  if (Number.isInteger(record?.motionStateId)) {
    ids.push(record.motionStateId);
  }
  if (
    Number.isInteger(record?.motionControlValue)
    && record.motionControlValue !== 0
    && resolveScheduledActorMotionState(record.motionControlValue)
  ) {
    ids.push(record.motionControlValue);
  }
  return ids;
}

// Extract all registered motion-state IDs referenced by a single scheduled
// operation (including nested op 0x16 subordinate-stream records). Shared by
// both build_scheduled_actor_motion_manifest.mjs and
// ScheduledActorMotionRequirements.js so global manifests and per-world shards
// stay in lockstep.
export function scheduledActorOperationMotionIds(operation) {
  if (!operation || typeof operation !== "object") return [];
  if (
    operation.operation === 0x09
    && Number.isInteger(operation.nativeDefaultMotionStateId)
  ) {
    return [operation.nativeDefaultMotionStateId];
  }
  if (operation.operation === 0x01) {
    const parsed = Number.parseInt(operation.movementMode, 16);
    return Number.isInteger(parsed) ? [parsed] : [];
  }
  if (operation.operation === 0x16) {
    const records = operation.subordinateStream?.records;
    if (!Array.isArray(records) || records.length === 0) return [];
    const ids = [];
    for (const record of records) {
      if (record?.operation === 0x02 && Number.isInteger(record.motionStateId)) {
        ids.push(record.motionStateId);
      } else if (record?.operation === 0x1a) {
        ids.push(...collectOperation1aMotionIds(record));
      }
    }
    return ids;
  }
  if (operation.operation === 0x17) {
    return scheduledActorInteractionMotionCandidates(operation.controlValues);
  }
  if (
    operation.operation === 0x1c
    && Number.isInteger(operation.secondaryControlWord)
  ) {
    return [operation.secondaryControlWord];
  }
  if (operation.operation === 0x30 && operation.actionControllerId) {
    return [operation.actionControllerId];
  }
  if (
    operation.operation === 0x35
    && (
      operation.routeCompletionMotionOverrideId
      || operation.routeCompletionDefaultIdleCandidateMotionIds
    )
  ) {
    return operation.routeCompletionMotionOverrideId
      ? [operation.routeCompletionMotionOverrideId]
      : (operation.routeCompletionDefaultIdleCandidateMotionIds || []);
  }
  if (operation.operation === 0x02) {
    return Number.isInteger(operation.motionStateId)
      ? [operation.motionStateId]
      : [];
  }
  if (operation.operation === 0x19) {
    return operation.motionStateControlWord === 0
      ? []
      : (Number.isInteger(operation.motionStateId) ? [operation.motionStateId] : []);
  }
  if (operation.operation === 0x1a) {
    return collectOperation1aMotionIds(operation);
  }
  return [];
}

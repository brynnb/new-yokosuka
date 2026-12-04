// Source-proven TELM receiver control and hand binding (1ST_READ.BIN consumer
// 0x0c16bb8c). All three native Shenmue I telephone models (TELS514G at Hazuki
// Residence TEL_, TELM402G at Dobuita TEL0, and TELM405G at Harbor/Sakuragaoka
// BTEL) share HRCM render key 3 for the handset mesh.
export const NATIVE_TELEPHONE_HAND_CORRECTION = Object.freeze({
  translation: Object.freeze([0.07499999552965164, 0.02499999850988388, 0]),
  rotationAxis: "z",
  rotationFixedTurnRaw: 0x4000,
});

export const NATIVE_TELEPHONE_CONTROLLER_TRANSFORM = Object.freeze({
  translation: Object.freeze([-0.04, -0.01, 0.02]),
  rotationWords: Object.freeze([0x0000c000, 0x000004f6, 0x0000ec16]),
});

export function createTelephoneReceiverBinding({
  objectTag,
  actorCode = "AKIR",
  bindingIndex = 3,
} = {}) {
  if (!/^[A-Z0-9_]{4}$/.test(objectTag || "")) {
    throw new TypeError(`Invalid telephone objectTag: ${objectTag}`);
  }
  if (!/^[A-Z0-9_]{4}$/.test(actorCode || "")) {
    throw new TypeError(`Invalid telephone actorCode: ${actorCode}`);
  }
  if (![3, 4].includes(bindingIndex)) {
    throw new RangeError(`Unsupported TELM bindingIndex: ${bindingIndex}`);
  }
  return Object.freeze({
    objectTag,
    actorCode,
    bindingIndex,
    objectRenderKey: 3,
    actorRenderKey: bindingIndex === 3 ? -0x42 : -0x41,
    actorRuntimeMatrixIndex: bindingIndex === 3 ? 30 : 21,
    handCorrection: NATIVE_TELEPHONE_HAND_CORRECTION,
    controllerTranslation: NATIVE_TELEPHONE_CONTROLLER_TRANSFORM.translation,
    controllerRotationWords: NATIVE_TELEPHONE_CONTROLLER_TRANSFORM.rotationWords,
    adapterStatus: "exact-telm-render-control-binding",
  });
}

export const JOMO_TELEPHONE_RECEIVER = createTelephoneReceiverBinding({
  objectTag: "TEL_",
});

export const DOBUITA_TELEPHONE_RECEIVER = createTelephoneReceiverBinding({
  objectTag: "TEL0",
});

export const HARBOR_TELEPHONE_RECEIVER = createTelephoneReceiverBinding({
  objectTag: "BTEL",
});

const RECEIVER_BY_TAG = Object.freeze({
  TEL_: JOMO_TELEPHONE_RECEIVER,
  TEL0: DOBUITA_TELEPHONE_RECEIVER,
  BTEL: HARBOR_TELEPHONE_RECEIVER,
});

export function telephoneReceiverBindingForTag(objectTag, actorCode = "AKIR") {
  if (!objectTag) return null;
  if (actorCode === "AKIR" && RECEIVER_BY_TAG[objectTag]) {
    return RECEIVER_BY_TAG[objectTag];
  }
  if (!/^[A-Z0-9_]{4}$/.test(objectTag)) return null;
  return createTelephoneReceiverBinding({ objectTag, actorCode });
}

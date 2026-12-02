export const NATIVE_COLLISION_ADJUSTMENTS = Object.freeze([
  Object.freeze({
    area: "D000",
    fieldId: "0000",
    sectionIndex: 0,
    recordOffset: 17776,
    code: 9,
    action: "exclude",
    browserLocation: Object.freeze([40.03, 0.07, 46.51]),
    feature: "dobuita-cinema-frontage",
    reason: "Obsolete fixture boundary in front of the Dobuita cinema.",
  }),
  ...[1968, 1996, 2024, 2108].map((recordOffset) => Object.freeze({
    area: "JHD0",
    fieldId: "0000",
    sectionIndex: 0,
    recordOffset,
    code: 200,
    action: "exclude",
    browserLocation: Object.freeze([2.46, 1.06, -21.66]),
    feature: "dojo-sparring-ring",
    reason: "Scripted perimeter around the Hazuki dojo sparring floor.",
    activationNote: (
      "Restore the complete four-segment perimeter only while the scripted "
      + "Fuku-san sparring mode is active."
    ),
  })),
  Object.freeze({
    area: "JOMO",
    fieldId: "0000",
    sectionIndex: 0,
    recordOffset: 3080,
    code: 9,
    action: "replace-geometry",
    browserLocation: Object.freeze([-15.55, 0, 2.35]),
    feature: "jomo-hallway-phone-and-shoe-cabinet",
    reason: (
      "Native COLI polygon extends to browser X=-15.30 (26 cm past the visible "
      + "phone stand and shoe cabinet front at X=-15.56); combined with the "
      + "controller radius (0.24 m), it creates a half-meter invisible blocker "
      + "across the clear hallway corner leading into the genkan."
    ),
    geometry: Object.freeze({
      kind: "polygon",
      vertices: Object.freeze([
        Object.freeze([15.55, -1.8037625551223755]),
        Object.freeze([16.21053695678711, -1.8037625551223755]),
        Object.freeze([16.21053695678711, -4.481721878051758]),
        Object.freeze([15.55, -4.481721878051758]),
      ]),
    }),
  }),
]);

export function nativeCollisionAdjustmentForRecord({
  area,
  fieldId,
  sectionIndex,
  record,
}) {
  return NATIVE_COLLISION_ADJUSTMENTS.find((adjustment) => (
    adjustment.area === area
    && adjustment.fieldId === fieldId
    && adjustment.sectionIndex === sectionIndex
    && adjustment.recordOffset === record.recordOffset
    && adjustment.code === record.code
  )) || null;
}

import { nativeFloat32FromWord } from "./NativeEventNumericRuntime.js";

function clamp01(value) {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1.5, Math.max(0, value));
}

/**
 * Babylon.js scene-lighting presentation adapter for NativeIndexedRecordRuntime
 * operations 0x0064..0x006a (reset, float4 color write, mode initialize).
 * Applies bounded ambient/diffuse color adjustments without disrupting scene
 * ownership and restores the pre-override lighting snapshot cleanly.
 */
export function createNativeIndexedLightingPresentation({ scene = null } = {}) {
  let snapshot = null;

  function captureSnapshot() {
    if (snapshot || !scene || scene.isDisposed) return;
    snapshot = {
      ambient: scene.ambientColor ? scene.ambientColor.clone() : null,
      lights: (scene.lights || []).map(light => ({
        light,
        diffuse: light.diffuse ? light.diffuse.clone() : null,
        intensity: light.intensity,
      })),
    };
  }

  function restore() {
    if (!snapshot || !scene || scene.isDisposed) {
      snapshot = null;
      return;
    }
    if (snapshot.ambient && scene.ambientColor) {
      scene.ambientColor.copyFrom(snapshot.ambient);
    }
    for (const entry of snapshot.lights) {
      if (entry.light.isDisposed?.()) continue;
      if (entry.diffuse && entry.light.diffuse) {
        entry.light.diffuse.copyFrom(entry.diffuse);
      }
      entry.light.intensity = entry.intensity;
    }
    snapshot = null;
  }

  function present(plan) {
    if (!plan || !scene || scene.isDisposed) return true;
    if (plan.kind === "reset" || plan.operation === "reset") {
      restore();
      return true;
    }
    const words = Array.isArray(plan.words)
      ? plan.words
      : Array.isArray(plan.float4Words)
        ? plan.float4Words
        : null;
    if (words && words.length >= 3) {
      captureSnapshot();
      const r = clamp01(nativeFloat32FromWord(words[0]));
      const g = clamp01(nativeFloat32FromWord(words[1]));
      const b = clamp01(nativeFloat32FromWord(words[2]));
      const a = words.length >= 4 ? clamp01(nativeFloat32FromWord(words[3])) : 1;
      if (scene.ambientColor) {
        scene.ambientColor.set(r * 0.35, g * 0.35, b * 0.35);
      }
      for (const light of scene.lights || []) {
        if (light.isDisposed?.()) continue;
        if (light.diffuse) {
          light.diffuse.set(r, g, b);
        }
        if (Number.isFinite(a) && a > 0 && snapshot) {
          const base = snapshot.lights.find(item => item.light === light);
          if (base) light.intensity = base.intensity * Math.min(1.5, Math.max(0.15, a));
        }
      }
    }
    return true;
  }

  return {
    present,
    restore,
  };
}

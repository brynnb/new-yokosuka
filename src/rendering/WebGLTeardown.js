// Shared teardown helper for Babylon WebGL engines, scenes, and physics plugins.
// Explicitly disposing physics plugins (Havok WASM), scenes, engine, and calling
// WEBGL_lose_context synchronously before a page reload lets Firefox/LibreWolf
// and Linux GPU drivers reclaim WebGL contexts and GPU buffers immediately
// instead of accumulating leaked contexts across Vite reloads in the same tab.

export function loseWebGLContext(gl) {
  if (!gl || typeof gl.getExtension !== "function") return false;
  try {
    if (typeof gl.isContextLost === "function" && gl.isContextLost()) {
      return false;
    }
    const ext = gl.getExtension("WEBGL_lose_context");
    if (ext && typeof ext.loseContext === "function") {
      ext.loseContext();
      return true;
    }
  } catch {
    // Context may already be lost or unavailable in NullEngine/tests.
  }
  return false;
}

export function releaseBabylonEngine(engine, ...scenes) {
  if (!engine) return false;
  try {
    engine.stopRenderLoop?.();
  } catch {}
  const gl = engine._gl || null;
  for (const scene of scenes) {
    if (!scene) continue;
    try {
      if (typeof scene.disablePhysicsEngine === "function" && scene.getPhysicsEngine?.()) {
        scene.disablePhysicsEngine();
      }
    } catch {}
    try {
      if (!scene.isDisposed) {
        scene.dispose?.();
      }
    } catch {}
  }
  try {
    if (!engine.isDisposed) {
      engine.dispose?.();
    }
  } catch {}
  return loseWebGLContext(gl);
}

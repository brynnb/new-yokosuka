import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial.js";
import {
  AreLightsTexturesReady,
  PrepareDefinesForCamera,
  PrepareDefinesForFrameBoundValues,
} from "@babylonjs/core/Materials/materialHelper.functions.js";
import { MaterialHelperGeometryRendering } from "@babylonjs/core/Materials/materialHelper.geometryrendering.js";

/**
 * Reuse prepared shaders for immutable map batches, without freezing binding.
 * Full material freezing also caches per-mesh uniforms and previously broke
 * shared MT7 materials. World/camera/fog/light/texture uniforms still bind via
 * StandardMaterial on every ordinary draw here.
 */
export class SceneStandardMaterial extends StandardMaterial {
  isReadyForSubMesh(mesh, subMesh, useInstances = false) {
    const wrapper = subMesh._drawWrapper;
    if (
      this.isFrozen
      && wrapper?.effect
      && wrapper._wasPreviouslyReady
      && wrapper._wasPreviouslyUsingInstances === useInstances
    ) {
      return true;
    }
    const defines = subMesh.materialDefines;
    const scene = this.getScene();
    const engine = scene.getEngine();
    if (
      mesh.isWorldMatrixFrozen
      && mesh.metadata?.dynamicWorldGeometry !== true
      && !mesh.skeleton && !mesh.morphTargetManager
      && !mesh.bakedVertexAnimationManager
      && !mesh.hasThinInstances
      && !this.checkReadyOnEveryCall
      && defines && !defines.isDirty
      && wrapper?._wasPreviouslyReady
      && wrapper._wasPreviouslyUsingInstances === useInstances
      && wrapper.materialContext === this._materialContext
      && wrapper.effect?.isReady()
      // Specialized render paths and plugins retain their own readiness hooks,
      // except plugins that explicitly opt in to fast readiness validation.
      && (!this.pluginManager?._activePlugins.length
        || this.pluginManager._activePlugins.every(
          plugin => plugin._allowSceneStandardFastReady === true,
        ))
      && !scene.prePassRenderer?.enabled && !defines.PREPASS
      && !scene.useOrderIndependentTransparency && !defines.ORDER_INDEPENDENT_TRANSPARENCY
      && !scene.activeCamera?.outputRenderTarget && !defines.MULTIVIEW
      && !MaterialHelperGeometryRendering.GetConfiguration(engine.currentRenderPassId)
    ) {
      // Babylon owns these per-submesh/per-render-pass caches. Its normal
      // dirty flags, markDirty, context restoration and effect replacement
      // invalidate readiness; do not keep a separate material-wide cache.
      // Clip planes, camera projection and depth-only passes are frame state,
      // not material setters. Let Babylon detect those changes before reuse.
      // Check projection separately: Babylon 9.18's frame helper overwrites
      // its camera-change result when it also checks clip planes.
      if (PrepareDefinesForCamera(scene, defines)) defines.markAsUnprocessed();
      PrepareDefinesForFrameBoundValues(scene, engine, this, defines, useInstances);
      if (!defines.isDirty) {
        if (this.pluginManager?._activePlugins.length) {
          for (const plugin of this.pluginManager._activePlugins) {
            if (!plugin.isReadyForSubMesh(defines, scene, engine, subMesh)) return false;
          }
        }
        if (!AreLightsTexturesReady(scene, mesh, this.maxSimultaneousLights, this.disableLighting)) return false;
        if ((defines.AREALIGHTUSED || defines.CLUSTLIGHT_BATCH)
          && mesh.lightSources.some(light => !light._isReady())) return false;
        return true;
      }
      defines._renderId = -1;
    }
    return super.isReadyForSubMesh(mesh, subMesh, useInstances);
  }
}

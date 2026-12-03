/**
 * Fast-path RenderingManager.dispatch shortcut for frozen static scenery submeshes.
 *
 * Babylon 9.18 re-classifies every active submesh on every frame inside
 * RenderingManager.dispatch -> RenderingGroup.dispatch (calling
 * needAlphaBlendingForMesh, needAlphaTestingForMesh, edges-renderer checks,
 * and rendering group lookups). For frozen static scenery meshes with frozen
 * opaque or alpha-test materials, that classification is invariant across
 * frames and can be replayed directly into the target RenderingGroup queue.
 */
export function installStaticRenderDispatch(scene) {
  const manager = scene?._renderingManager;
  if (!scene || !manager || scene._nyStaticRenderDispatchInstalled) return;
  const originalDispatch = manager.dispatch;
  if (typeof originalDispatch !== "function") return;
  scene._nyStaticRenderDispatchInstalled = true;

  const fastDispatch = function (subMesh, mesh, material) {
    if (this.maintainStateBetweenFrames) {
      return originalDispatch.call(this, subMesh, mesh, material);
    }
    const targetMesh = mesh !== undefined ? mesh : subMesh.getMesh();
    const targetMat = material !== undefined ? material : subMesh.getMaterial();
    if (
      targetMesh
      && targetMat
      && targetMesh.isWorldMatrixFrozen === true
      && targetMat.isFrozen === true
      && !targetMesh._edgesRenderer
      && targetMesh.visibility >= 1
      && !targetMesh.hasVertexAlpha
      && targetMesh.metadata?.dynamicWorldGeometry !== true
    ) {
      const groupId = targetMesh.renderingGroupId || 0;
      const activeGroup = this._renderingGroups[groupId];
      let cmd = subMesh._nyDispatchCmd;
      if (
        !cmd
        || cmd.mesh !== targetMesh
        || cmd.material !== targetMat
        || cmd.group !== activeGroup
        || cmd.transparencyMode !== targetMat._transparencyMode
        || cmd.alpha !== targetMat.alpha
        || cmd.needDepthPrePass !== targetMat.needDepthPrePass
        || cmd.diffuseTexture !== targetMat._diffuseTexture
      ) {
        if (targetMat.needAlphaBlendingForMesh(targetMesh)) {
          // Leave transparent submeshes on Babylon's native path.
          return originalDispatch.call(this, subMesh, targetMesh, targetMat);
        }
        const group = activeGroup || this.getRenderingGroup(groupId);
        const isAlphaTest = targetMat.needAlphaTestingForMesh(targetMesh);
        cmd = {
          mesh: targetMesh,
          material: targetMat,
          group,
          queue: isAlphaTest ? group._alphaTestSubMeshes : group._opaqueSubMeshes,
          transparencyMode: targetMat._transparencyMode,
          alpha: targetMat.alpha,
          needDepthPrePass: targetMat.needDepthPrePass,
          diffuseTexture: targetMat._diffuseTexture,
        };
        subMesh._nyDispatchCmd = cmd;
      }
      const group = cmd.group;
      if (cmd.needDepthPrePass && !group.disableDepthPrePass) {
        group._depthOnlySubMeshes.push(subMesh);
      }
      subMesh._wasDispatched = true;
      cmd.queue.push(subMesh);
      targetMesh._renderingGroup = group;
      group._empty = false;
      return;
    }
    return originalDispatch.call(this, subMesh, mesh, material);
  };

  manager.dispatch = fastDispatch;
  scene.onDisposeObservable.addOnce(() => {
    if (manager.dispatch === fastDispatch) {
      manager.dispatch = originalDispatch;
    }
    scene._nyStaticRenderDispatchInstalled = false;
  });
}

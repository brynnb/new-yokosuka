const CONTACT_RENDER_KEYS = Object.freeze({
  hand: Object.freeze([-66, -65, 11, 6]),
  leg: Object.freeze([23, 18, 24, 19]),
  guard: Object.freeze([-66, -65, 10, 5]),
  body: Object.freeze([1, -67]),
});

function transformLocalPointByMatrix(point, matrix) {
  const m = matrix?.m;
  if (!m || m.length < 16) return null;
  const x = point[0] * m[0] + point[1] * m[4] + point[2] * m[8] + m[12];
  const y = point[0] * m[1] + point[1] * m[5] + point[2] * m[9] + m[13];
  const z = point[0] * m[2] + point[1] * m[6] + point[2] * m[10] + m[14];
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return null;
  }
  return { x, y, z };
}

export function createCombatActorAdapter({
  root,
  animation,
  playerRoot,
  getController,
  getModel = null,
  resolveMove = null,
  setEnabled = () => {},
  targetHeight = 0,
  yawOffset = 0,
}) {
  let sharedPair = false;
  const yaw = () => root.rotation.y - yawOffset;
  const position = () => {
    // Combat can move a root several times between renders (placement, AI,
    // bounds and paired choreography). Babylon's render-ID cache can otherwise
    // return the previous pose even when its position vector is already dirty.
    root.computeWorldMatrix?.(true);
    return root.getAbsolutePosition();
  };
  const syncCollider = () => {
    const controller = getController();
    if (root !== playerRoot || !controller?.collider) return;
    controller.collider.position.x = root.position.x;
    controller.collider.position.z = root.position.z;
  };
  const moveBy = (dx, dz) => {
    const start = root.position;
    const controller = getController?.();
    const resolved = resolveMove
      ? resolveMove(start, dx, dz)
      : (controller?.resolveHorizontalMove
        ? controller.resolveHorizontalMove(start, dx, dz)
        : null);
    if (resolved) {
      root.position.x = resolved.x;
      root.position.z = resolved.z;
      syncCollider();
      return resolved;
    }
    root.position.x += dx;
    root.position.z += dz;
    syncCollider();
    return {
      x: root.position.x,
      z: root.position.z,
      hitWall: false,
      wallNormalX: 0,
      wallNormalZ: 0,
    };
  };
  const releaseOneShot = (blendSeconds = 0.15) => animation.releaseOneShot(
    "combatStance",
    { blendSeconds },
  );
  const contactPointFor = ({ role = "body", moveCategory = "hand", towardPosition = null } = {}) => {
    const model = getModel?.();
    const routes = model?.latestRetargetedRoutes;
    if (!routes?.get) return null;
    const contentRoot = (
      model.loader?.characterContentRoot?.(model.renderRoot)
      || model.renderRoot
      || root
    );
    const worldMatrix = contentRoot?.computeWorldMatrix?.(true);
    if (!worldMatrix) return null;
    const keys = role === "attack"
      ? (moveCategory === "leg" ? CONTACT_RENDER_KEYS.leg : CONTACT_RENDER_KEYS.hand)
      : role === "guard"
        ? CONTACT_RENDER_KEYS.guard
        : CONTACT_RENDER_KEYS.body;
    let best = null;
    let bestDistanceSq = Number.POSITIVE_INFINITY;
    for (const key of keys) {
      const routed = routes.get(key);
      if (!routed || routed.length < 16) continue;
      const worldPoint = transformLocalPointByMatrix(
        [routed[12], routed[13], routed[14]],
        worldMatrix,
      );
      if (!worldPoint) continue;
      if (!towardPosition || !Number.isFinite(towardPosition.x)) return worldPoint;
      const dx = worldPoint.x - towardPosition.x;
      const dy = Number.isFinite(towardPosition.y) ? worldPoint.y - towardPosition.y : 0;
      const dz = worldPoint.z - towardPosition.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < bestDistanceSq) {
        bestDistanceSq = distSq;
        best = worldPoint;
      }
    }
    return best;
  };
  return {
    position,
    targetHeight,
    targetPosition() {
      const p = position();
      return { x: p.x, y: p.y + targetHeight, z: p.z };
    },
    contactPointFor,
    yaw,
    setYaw: (value) => { root.rotation.y = value + yawOffset; },
    keepDistanceFrom(other, minimumDistance) {
      const source = position();
      const target = other.position();
      let deltaX = source.x - target.x;
      let deltaZ = source.z - target.z;
      const distance = Math.hypot(deltaX, deltaZ);
      if (distance >= minimumDistance) return false;
      if (distance <= 1e-8) {
        deltaX = -Math.sin(other.yaw());
        deltaZ = -Math.cos(other.yaw());
      } else {
        deltaX /= distance;
        deltaZ /= distance;
      }
      const push = minimumDistance - distance;
      moveBy(deltaX * push, deltaZ * push);
      return true;
    },
    alignPairedTo(other, { distance } = {}) {
      const yaw = other.yaw();
      root.rotation.y = yaw + yawOffset;
      if (!Number.isFinite(distance)) return;
      const source = other.position();
      root.position.x = source.x + Math.sin(yaw) * distance;
      root.position.z = source.z + Math.cos(yaw) * distance;
      syncCollider();
      animation.rebaseOneShotRootMotion();
    },
    activeOneShotRootMotionKind: () => animation.activeOneShotRootMotionKind(),
    activeOneShotChoreographySample: () => (
      animation.activeOneShotChoreographySample()
    ),
    combatVisualPosition() {
      const current = position();
      const translation = animation.activeOneShotPoseRootTranslation();
      if (!translation) return current;
      const yaw = root.rotation.y - yawOffset;
      const right = translation[0];
      const forward = -translation[2];
      return {
        x: current.x + right * Math.cos(yaw) + forward * Math.sin(yaw),
        y: current.y + translation[1],
        z: current.z - right * Math.sin(yaw) + forward * Math.cos(yaw),
      };
    },
    setSharedPair: (active) => { sharedPair = Boolean(active); },
    releasePaired({ atomic = false } = {}) {
      let committedPoseRoot = false;
      if (sharedPair) {
        const translation = animation.activeOneShotPoseRootTranslation();
        if (translation) {
          const yaw = root.rotation.y - yawOffset;
          const right = translation[0];
          const forward = -translation[2];
          root.position.x += right * Math.cos(yaw) + forward * Math.sin(yaw);
          root.position.z += -right * Math.sin(yaw) + forward * Math.cos(yaw);
          syncCollider();
          committedPoseRoot = true;
        }
      }
      sharedPair = false;
      // The old routed pose still contains the local root offset we just
      // baked into world space. Blending from it would apply that offset twice.
      return releaseOneShot(committedPoseRoot || atomic ? 0 : 0.15);
    },
    setCombatPosition(x, z, yaw) {
      root.position.x = x;
      root.position.z = z;
      root.rotation.y = yaw + yawOffset;
      syncCollider();
      animation.rebaseOneShotRootMotion();
    },
    setEnabled,
    placeAtOffset(other, { right, forward }) {
      const source = other.position();
      const yaw = other.yaw();
      root.position.set(
        source.x + Math.cos(yaw) * right + Math.sin(yaw) * forward,
        source.y,
        source.z - Math.sin(yaw) * right + Math.cos(yaw) * forward,
      );
      root.rotation.y = Math.atan2(source.x - root.position.x, source.z - root.position.z) + yawOffset;
    },
    placeRelativeTo(other, distance) {
      const source = other.position();
      const yaw = other.yaw();
      root.position.set(
        source.x + Math.sin(yaw) * distance,
        source.y,
        source.z + Math.cos(yaw) * distance,
      );
      root.rotation.y = yaw + Math.PI + yawOffset;
    },
    placeBeside(other, distance) {
      const source = other.position();
      const yaw = other.yaw();
      root.position.set(
        source.x + Math.cos(yaw) * distance,
        source.y,
        source.z - Math.sin(yaw) * distance,
      );
      root.rotation.y = yaw - Math.PI / 2 + yawOffset;
    },
    moveBy,
    moveFacing(distance) {
      return moveBy(Math.sin(yaw()) * distance, Math.cos(yaw()) * distance);
    },
    strafe(distance) {
      const angle = yaw();
      return moveBy(Math.cos(angle) * distance, -Math.sin(angle) * distance);
    },
    playMove: (moveId, options) => animation.playCombatMove(moveId, options),
    playEvade: (evadeId, options) => animation.playCombatEvade?.(evadeId, options)
      ?? animation.playCombatMove(evadeId, options),
    playThrowEscape: (moveId, role, options) => animation.playCombatThrowEscape?.(moveId, role, options)
      ?? animation.playCombatReaction(role === "attacker" ? "throwEscapeAttacker" : "throwEscape", options),
    playStringStage: (stageId, options) => (
      animation.playCombatStringStage(stageId, options)
    ),
    playFollowupStage: (stageId, options) => (
      animation.playCombatFollowupStage(stageId, options)
    ),
    playFollowupVictim: (stageId, options) => (
      animation.playCombatFollowupVictim(stageId, options)
    ),
    playMoveVictim: (moveId, options) => (
      animation.playCombatMoveVictim(moveId, options)
    ),
    playOpponentMoveVictim: (moveId, options) => (
      animation.playCombatOpponentVictim(moveId, options)
    ),
    playReaction: (reaction) => animation.playCombatReaction(reaction, {
      holdLastFrame: reaction === "defeated" || reaction === "knockdown",
    }),
    releaseReaction() {
      sharedPair = false;
      return releaseOneShot();
    },
  };
}

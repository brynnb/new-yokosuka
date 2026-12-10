export function createCombatRootMotionApplier(
  root,
  onMoved = () => {},
  getYaw = () => root.rotation.y,
  resolveMove = null,
) {
  let activeKey = null;
  let originX = 0;
  let originZ = 0;
  let originYaw = 0;
  let localOriginX = 0;
  let localOriginZ = 0;
  let prevLocalX = 0;
  let prevLocalZ = 0;
  return (sample) => {
    if (!sample) return;
    const key = `${sample.playbackRevision}:${sample.generation}`;
    const [localX = 0, , localZ = 0] = sample.translation;
    if (key !== activeKey) {
      activeKey = key;
      originX = root.position.x;
      originZ = root.position.z;
      originYaw = getYaw();
      localOriginX = localX;
      localOriginZ = localZ;
      prevLocalX = localX;
      prevLocalZ = localZ;
    }
    if (resolveMove) {
      const stepRight = localX - prevLocalX;
      const stepForward = -(localZ - prevLocalZ);
      prevLocalX = localX;
      prevLocalZ = localZ;
      const dx = stepRight * Math.cos(originYaw) + stepForward * Math.sin(originYaw);
      const dz = -stepRight * Math.sin(originYaw) + stepForward * Math.cos(originYaw);
      const resolved = resolveMove(root.position, dx, dz);
      if (resolved) {
        root.position.x = resolved.x;
        root.position.z = resolved.z;
      } else {
        root.position.x += dx;
        root.position.z += dz;
      }
      onMoved(root.position);
      return;
    }
    const right = localX - localOriginX;
    const forward = -(localZ - localOriginZ);
    root.position.x = (
      originX
      + right * Math.cos(originYaw)
      + forward * Math.sin(originYaw)
    );
    root.position.z = (
      originZ
      - right * Math.sin(originYaw)
      + forward * Math.cos(originYaw)
    );
    onMoved(root.position);
  };
}

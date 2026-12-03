// JKA's original hierarchy labels both feet 18. The sibling JKB outfit
// confirms that the foot below leg 22 belongs to route 23.
export function repairYoungRyoFootRoute(nodes, modelIdentity) {
  if (!/(?:^|[/_])JKA_M(?:\.(?:CHRM|MT5))?$/i.test(modelIdentity)) return;
  const key = node => node.flag & 0xffff;
  if (nodes.some(node => key(node) === 23)) return;
  const byAddr = new Map(nodes.map(node => [node.addr, node]));
  const feet = nodes.filter(node => node.model && key(node) === 18);
  if (feet.length !== 2) return;
  const parentKey = node => key(byAddr.get(node.parentAddr) ?? { flag: 0 });
  if (!feet.some(node => parentKey(node) === 17)) return;
  const otherFoot = feet.find(node => parentKey(node) === 22);
  if (otherFoot) otherFoot.flag = ((otherFoot.flag & 0xffff0000) | 23) >>> 0;
}

export function isCharacterRig(nodes, readFourCC) {
  if (nodes.length < 20) return false;
  const rootTag = readFourCC(nodes[0]?.unk1 || 0);
  if (!/^[A-Z0-9]{3}M$/.test(rootTag)) return false;
  const firstModelNode = nodes.find((node) => node.model);
  if (!firstModelNode) return false;
  const firstModelRotX = Math.round(firstModelNode.rot.x / (Math.PI / 2));
  const firstModelRotZ = Math.round(firstModelNode.rot.z / (Math.PI / 2));
  return firstModelRotX === 1 && firstModelRotZ === 1;
}

// One position per authored node, not per UV duplicate. Both baked body
// posing and CPU-solved cloth use this rule without changing topology or UVs.
// The caller owns buffer uploads and any normal policy (linings oppose skin).
export function weldCharacterRigSeamPositions(groups) {
  const positionsByChild = new Map();
  for (const group of groups) {
    const positionByNode = new Map();
    for (const vertex of group) {
      if (!positionsByChild.has(vertex.child)) {
        positionsByChild.set(vertex.child, vertex.child.getVerticesData("position"));
      }
      const positions = positionsByChild.get(vertex.child);
      const offset = vertex.vertexIndex * 3;
      if (!positions || offset + 2 >= positions.length) continue;
      if (!positionByNode.has(vertex.nodeIndex)) {
        positionByNode.set(vertex.nodeIndex, { sum: [0, 0, 0], count: 0 });
      }
      const node = positionByNode.get(vertex.nodeIndex);
      for (let axis = 0; axis < 3; axis++) node.sum[axis] += positions[offset + axis];
      node.count++;
    }
    const nodePositions = [...positionByNode.values()].map(node =>
      node.sum.map(value => value / node.count));
    if (nodePositions.length < 2) continue;
    const blended = [0, 1, 2].map(axis =>
      nodePositions.reduce((sum, point) => sum + point[axis], 0) / nodePositions.length);
    for (const vertex of group) {
      const positions = positionsByChild.get(vertex.child);
      const offset = vertex.vertexIndex * 3;
      if (!positions || offset + 2 >= positions.length) continue;
      for (let axis = 0; axis < 3; axis++) positions[offset + axis] = blended[axis];
    }
  }
  return positionsByChild;
}

export function buildMt5SourceVertexOwners(nodes) {
  const owners = new Map();
  if (!Array.isArray(nodes)) return owners;
  nodes.forEach((node, nodeIndex) => {
    const model = node?.model;
    if (
      !model
      || !Number.isInteger(model.vertexBase)
      || !Number.isInteger(model.nbVertex)
      || model.nbVertex <= 0
    ) {
      return;
    }
    const entry = { nodeIndex, node };
    for (let i = 0; i < model.nbVertex; i += 1) {
      owners.set(model.vertexBase + i, entry);
    }
  });
  return owners;
}

// MT7 meshes store local vertices without cross-node parent indices, so seam
// groups come from spatial matching. Two defects appear when clustering solely
// by bind position:
// 1. A double-sided garment node can place both an exterior vertex and an
//    opposing-normal interior lining vertex at the exact same position; only
//    the side agreeing with the adjacent node belongs to the cross-node seam.
//    Single-sided sharp/collar creases (where a node has no opposing duplicate)
//    must stay intact so neck/wrist seams do not open.
// 2. When a parent node meets two or more sibling child nodes at one point
//    (for example palm + two fingers, or torso + shoulder + hip), blending all
//    nodes equally couples siblings together. Binding that multi-child junction
//    strictly to the common parent keeps the seam watertight with zero sibling
//    cross-pulling.
export function refineMt7SeamGroup(group, parentIndexOf) {
  if (!Array.isArray(group) || group.length < 2) return null;
  const byNode = new Map();
  for (const vertex of group) {
    if (!byNode.has(vertex.nodeIndex)) byNode.set(vertex.nodeIndex, []);
    byNode.get(vertex.nodeIndex).push(vertex);
  }
  if (byNode.size < 2) return null;

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const hasNormal = (v) => (
    Array.isArray(v.sourceNormal)
    && v.sourceNormal.length === 3
    && v.sourceNormal.every(Number.isFinite)
    && Math.hypot(...v.sourceNormal) > 1e-6
  );

  // Exclude only opposing-hemisphere lining copies on nodes that already carry
  // a forward-agreeing vertex at the same seam point.
  const filtered = [];
  for (const [nodeIndex, nodeVerts] of byNode) {
    const otherNormals = [];
    for (const [otherIndex, otherVerts] of byNode) {
      if (otherIndex === nodeIndex) continue;
      for (const v of otherVerts) {
        if (hasNormal(v)) otherNormals.push(v.sourceNormal);
      }
    }
    if (otherNormals.length === 0 || nodeVerts.length < 2) {
      filtered.push(...nodeVerts);
      continue;
    }
    const maxDots = nodeVerts.map((v) => (
      hasNormal(v)
        ? Math.max(...otherNormals.map((n) => dot(v.sourceNormal, n)))
        : 1
    ));
    const hasForwardSide = maxDots.some((d) => d >= 0);
    if (!hasForwardSide) {
      filtered.push(...nodeVerts);
      continue;
    }
    nodeVerts.forEach((v, idx) => {
      if (maxDots[idx] >= -0.5) filtered.push(v);
    });
  }

  const remainingNodes = [...new Set(filtered.map((v) => v.nodeIndex))];
  if (remainingNodes.length < 2) return null;

  // Detect a common parent shared by two or more sibling child nodes.
  let commonParentNodeIndex = null;
  if (remainingNodes.length > 2 && typeof parentIndexOf === "function") {
    const nodeSet = new Set(remainingNodes);
    const roots = remainingNodes.filter((idx) => !nodeSet.has(parentIndexOf(idx)));
    if (roots.length === 1) {
      const root = roots[0];
      const allDirectChildren = remainingNodes.every(
        (idx) => idx === root || parentIndexOf(idx) === root,
      );
      if (allDirectChildren) commonParentNodeIndex = root;
    }
  }

  return {
    vertices: filtered,
    commonParentNodeIndex,
  };
}

export function findCharacterRigSeamGroups(
  vertices,
  epsilon = 1e-5,
  nodeAdjacent = null,
) {
  if (!Array.isArray(vertices) || vertices.length === 0) return [];
  const threshold = Math.max(0, epsilon);
  const parents = vertices.map((_, index) => index);
  const find = (sourceIndex) => {
    let index = sourceIndex;
    let root = index;
    while (parents[root] !== root) root = parents[root];
    while (parents[index] !== index) {
      const next = parents[index];
      parents[index] = root;
      index = next;
    }
    return root;
  };
  const union = (left, right) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parents[rightRoot] = leftRoot;
  };
  const buckets = new Map();
  const key = (x, y, z) => `${x}:${y}:${z}`;
  for (let right = 0; right < vertices.length; right += 1) {
    const rightPosition = vertices[right].sourcePosition;
    if (threshold === 0) {
      const exactKey = key(...rightPosition);
      for (const left of buckets.get(exactKey) || []) union(left, right);
      const bucket = buckets.get(exactKey) || [];
      bucket.push(right);
      buckets.set(exactKey, bucket);
      continue;
    }
    const cell = rightPosition.map((value) => Math.floor(value / threshold));
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          for (const left of buckets.get(key(
            cell[0] + dx,
            cell[1] + dy,
            cell[2] + dz,
          )) || []) {
            const leftPosition = vertices[left].sourcePosition;
            if (
              Math.abs(leftPosition[0] - rightPosition[0]) <= threshold
              && Math.abs(leftPosition[1] - rightPosition[1]) <= threshold
              && Math.abs(leftPosition[2] - rightPosition[2]) <= threshold
              && Math.hypot(
                leftPosition[0] - rightPosition[0],
                leftPosition[1] - rightPosition[1],
                leftPosition[2] - rightPosition[2],
              ) <= threshold
            ) {
              union(left, right);
            }
          }
        }
      }
    }
    const cellKey = key(...cell);
    const bucket = buckets.get(cellKey) || [];
    bucket.push(right);
    buckets.set(cellKey, bucket);
  }
  const groups = new Map();
  vertices.forEach((vertex, index) => {
    const root = find(index);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(vertex);
  });
  const positionalGroups = [...groups.values()];
  if (typeof nodeAdjacent !== "function") {
    return positionalGroups.filter((group) => (
      new Set(group.map((vertex) => vertex.nodeIndex)).size > 1
    ));
  }

  // Coincident vertices are not necessarily a seam. Mirrored sibling limbs
  // can meet on the model centerline in the bind pose; blending those vertices
  // gives one pant leg the other leg's bone and stretches a triangle between
  // them as soon as the character walks. Split every positional group by the
  // authored parent/child graph, so only body pieces that actually share a
  // hierarchy boundary exchange influences.
  const connectedGroups = [];
  for (const group of positionalGroups) {
    const nodeIndices = [...new Set(group.map((vertex) => vertex.nodeIndex))];
    const componentByNode = new Map();
    let componentIndex = 0;
    for (const start of nodeIndices) {
      if (componentByNode.has(start)) continue;
      componentByNode.set(start, componentIndex);
      const queue = [start];
      while (queue.length > 0) {
        const current = queue.shift();
        for (const candidate of nodeIndices) {
          if (
            componentByNode.has(candidate)
            || !nodeAdjacent(current, candidate)
          ) {
            continue;
          }
          componentByNode.set(candidate, componentIndex);
          queue.push(candidate);
        }
      }
      componentIndex += 1;
    }
    const components = new Map();
    for (const vertex of group) {
      const component = componentByNode.get(vertex.nodeIndex);
      if (!components.has(component)) components.set(component, []);
      components.get(component).push(vertex);
    }
    for (const component of components.values()) {
      if (new Set(component.map((vertex) => vertex.nodeIndex)).size > 1) {
        connectedGroups.push(component);
      }
    }
  }
  return connectedGroups;
}

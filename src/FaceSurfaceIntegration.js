import { bindBodyAttachmentParentVertices } from "./NativeAttachmentSeam.js";
import {
  detailedSurfaceCoverage,
  integrateDetailedSurface,
  restoreDetailedSurface,
} from "./NativeSurfaceOwnership.js";

// MT5 character units are metres. Three millimetres separates all five pinned
// OP00 FACE surfaces from their body-only neck geometry.
const MAX_SURFACE_SEPARATION = 0.003;

function textureSurfaceKind(textureId) {
  const normalized = String(textureId || "").toLowerCase();
  return /^[0-9a-f]{16}$/.test(normalized)
    ? normalized.slice(8)
    : normalized;
}

function texturesDescribeSameSurface(first, second) {
  if (!first || !second) return false;
  return first === second
    || textureSurfaceKind(first) === textureSurfaceKind(second);
}

/**
 * Build the exact attachment-space surface supplied by a native *_F.MT5.
 */
export function faceSurfaceCoverage({
  faceRoot,
  faceLoader,
  faceAttachmentNode,
}) {
  return detailedSurfaceCoverage({
    detailedRoot: faceRoot,
    detailedLoader: faceLoader,
    detailedAttachmentNode: faceAttachmentNode,
  });
}

/**
 * A signed-parent FACE shell replaces matching surfaces only on the body FACE
 * node (-67) and its native -68 generic mouth patch. Other descendant nodes
 * under -67 (hair spikes, inner hair backing caps, braids, hats, helmets) are
 * separate authored attachments that remain untouched even when they share the
 * face/hair texture atlas or sit next to open scalp seams. Without signed
 * references, geometric ownership falls back to the mounted subtree.
 */
export function integrateBodyFaceSurface({
  bodyModelRoot,
  bodyFaceNode,
  bodyLoader,
  faceRoot,
  faceAttachmentNode,
  faceEyeNodes = [],
  faceLoader,
}) {
  const seamBindings = new Map();
  const boundExternalParentVertexCount = bindBodyAttachmentParentVertices({
    bodyModelRoot,
    bodyAttachmentNode: bodyFaceNode,
    bodyLoader,
    detailedAttachmentNode: faceAttachmentNode,
    detailedLoader: faceLoader,
    seamBindings,
  });
  const eyeNodeAddresses = new Set(
    faceEyeNodes.filter(Boolean).map(node => node.addr),
  );
  const bodyNodesByAddress = new Map(
    (bodyModelRoot?._mt5Nodes || []).map(node => [node.addr, node]),
  );
  const isReplacedFaceNodeMesh = mesh => {
    const node = bodyNodesByAddress.get(mesh._mt5NodeAddress);
    return node?.addr === bodyFaceNode.addr
      || (node && ((node.flag << 16) >> 16) === -0x44);
  };
  const integration = integrateDetailedSurface({
    bodyModelRoot,
    bodyAttachmentNode: bodyFaceNode,
    bodyLoader,
    detailedRoot: faceRoot,
    detailedAttachmentNode: faceAttachmentNode,
    detailedLoader: faceLoader,
    surfacesMatch: texturesDescribeSameSurface,
    // Signed references bind the replacement shell to the body's actual
    // parent seam. Only the coarse FACE node (-67) and its -68 generic mouth
    // destination are replaced; child hair/lining/accessory nodes (-1, 120,
    // 121, etc.) must remain intact instead of having bridge triangles or
    // inner backing layers stripped away by proximity.
    bodyMeshFilter: boundExternalParentVertexCount > 0
      ? isReplacedFaceNodeMesh
      : null,
    completeReplacementMeshFilter: boundExternalParentVertexCount > 0
      ? isReplacedFaceNodeMesh
      : null,
    // For surfaces without complete authored replacement, ordinary triangles
    // still need all three corners covered. Eye inserts have no neck seam:
    // any overlapping low-detail eye triangle transfers completely or the
    // two eye models depth-fight as the head turns.
    priorityDetailedMeshFilter: eyeNodeAddresses.size > 0
      ? mesh => eyeNodeAddresses.has(mesh._mt5NodeAddress)
      : null,
    // Signed parent references are explicit authored proof that this FACE
    // shell closes on the body attachment boundary. In that case complete
    // replacement is valid: the detailed shell now owns the borrowed seam
    // positions. Without those references, retain the generic safety guard.
    allowCompleteReplacement: boundExternalParentVertexCount > 0,
    maximumSeparation: MAX_SURFACE_SEPARATION,
    label: "native FACE resource",
  });
  return Object.freeze({
    ...integration,
    boundExternalParentVertexCount,
    seamBindings,
  });
}

export function restoreBodyFaceSurface(integration) {
  integration?.seamBindings.clear();
  return restoreDetailedSurface(integration);
}

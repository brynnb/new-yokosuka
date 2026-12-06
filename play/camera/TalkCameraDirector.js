import * as BABYLON from "../../src/rendering/babylonCore.js";
import { defaultCameraBlockerPredicate } from "../../src/ThirdPersonControllerRules.js";
import { createNativeAseqBabylonCamera } from "../events/NativeAseqBabylonPresentation.js";
import { resolveActorHeadPose } from "./ActorHeadPose.js";
import {
  browserFrameToNativePose,
  isStagedSceneTalkCameraEligible,
  nativePoseToBrowserFrame,
  planTalkCameraShot,
} from "./TalkCameraFraming.js";

function meshBelongsToRoots(mesh, excludedRoots) {
  if (!mesh || !excludedRoots || excludedRoots.size === 0) return false;
  for (let node = mesh; node; node = node.parent) {
    if (excludedRoots.has(node)) return true;
  }
  return false;
}

function createRoomPickRay(getRaycastTarget, excludedRoots) {
  const target = typeof getRaycastTarget === "function" ? getRaycastTarget() : null;
  if (!target || typeof target.pickWithRay !== "function") return null;
  return (origin, direction, maxDistance) => {
    const ray = new BABYLON.Ray(
      new BABYLON.Vector3(origin[0], origin[1], origin[2]),
      new BABYLON.Vector3(direction[0], direction[1], direction[2]),
      maxDistance,
    );
    const hit = target.pickWithRay(
      ray,
      mesh => defaultCameraBlockerPredicate(mesh) && !meshBelongsToRoots(mesh, excludedRoots),
    );
    if (!hit?.hit || !Number.isFinite(hit.distance)) return null;
    return hit.distance;
  };
}

// Unified speaker-aware conversation camera director covering:
//   1. Eligible static-camera authored scenes (via resolveStagedPose called by
//      AuthoredSceneStagingRuntime while the stage owns its camera adapter).
//   2. Unstaged Yarn dialogue runs (standalone ownership via NativeAseqBabylonCamera).
//   3. Native HUMANS.AFS free dialogues (standalone ownership, yielding to ECAM/AUTH).
export class TalkCameraDirector {
  constructor({
    camera = null,
    cameraAdapter = null,
    getRaycastTarget = () => null,
    getPlayerActor = () => null,
    getScheduledActor = () => null,
    getController = () => null,
    setPlayerModelVisible = null,
    isExternalCameraActive = () => false,
    isStagedSceneActive = () => false,
    enabled = true,
  } = {}) {
    this.cameraAdapter = cameraAdapter || (camera ? createNativeAseqBabylonCamera(camera) : null);
    this.getRaycastTarget = getRaycastTarget;
    this.getPlayerActor = getPlayerActor;
    this.getScheduledActor = getScheduledActor;
    this.getController = getController;
    this.setPlayerModelVisible = setPlayerModelVisible;
    this.isExternalCameraActive = isExternalCameraActive;
    this.isStagedSceneActive = isStagedSceneActive;
    this.enabled = Boolean(enabled);

    // Current dialogue line context (shared across staged and standalone).
    this.dialogueLine = null;
    // Cached staged shot (invalidated when scene, lineIndex, or speaker changes).
    this.stagedCache = null;
    // Active standalone session (unstaged Yarn or native HUMANS.AFS free talk).
    this.standalone = null;
  }

  get ownsPlayerCamera() {
    return Boolean(this.standalone?.cameraBegun);
  }

  get activeShot() {
    return this.standalone?.shot || this.stagedCache?.shot || null;
  }

  // Called whenever a Yarn or review dialogue line starts displaying.
  onScriptLine({
    speakerCode = "",
    lineIndex = 0,
    previousSpeakerCode = null,
    sceneKey = null,
    actorCodes = [],
    actorInstanceId = null,
  } = {}) {
    const normalizedSpeaker = String(speakerCode || "").toUpperCase();
    const normalizedPrev = previousSpeakerCode
      ? String(previousSpeakerCode).toUpperCase()
      : null;
    this.dialogueLine = {
      source: "script",
      speakerCode: normalizedSpeaker,
      lineIndex: Number.isInteger(lineIndex) && lineIndex >= 0 ? lineIndex : 0,
      previousSpeakerCode: normalizedPrev,
      sceneKey: sceneKey || null,
      actorCodes: [...new Set((actorCodes || []).map(code => String(code || "").toUpperCase()).filter(Boolean))],
      actorInstanceId: actorInstanceId || null,
    };
    this.stagedCache = null;

    // If an authored staged scene is active, AuthoredSceneStagingRuntime calls
    // resolveStagedPose() on its own update tick using the stage's camera.
    if (this.isStagedSceneActive()) {
      this.endStandalone();
      return;
    }

    if (!this.enabled || this.isExternalCameraActive()) {
      this.endStandalone();
      return;
    }

    this.#presentStandaloneLine({
      mode: "yarn",
      sceneKey: this.dialogueLine.sceneKey || `yarn:${normalizedSpeaker}`,
      lineIndex: this.dialogueLine.lineIndex,
      speakerCode: normalizedSpeaker,
      previousSpeakerCode: normalizedPrev,
      participantCodes: this.#collectParticipantCodes(
        this.dialogueLine.actorCodes,
        normalizedSpeaker,
        normalizedPrev,
      ),
      preferredInstanceId: this.dialogueLine.actorInstanceId,
    });
  }

  onScriptDialogueEnd() {
    if (this.dialogueLine?.source === "script") {
      this.dialogueLine = null;
      this.stagedCache = null;
    }
    if (this.standalone?.mode === "yarn") {
      this.endStandalone();
    }
  }

  // Called by NativeDialogueAssembly on free HUMANS.AFS conversation lifecycle.
  onNativeDialogueStart({ actorCode = "", instanceId = null } = {}) {
    if (!this.enabled) return;
    const code = String(actorCode || "").toUpperCase();
    this.nativeSession = {
      actorCode: code,
      instanceId: instanceId || null,
      lineIndex: 0,
      previousSpeakerCode: null,
    };
  }

  onNativeDialogueMessage(message) {
    if (!this.enabled || !this.nativeSession) return;
    if (this.isExternalCameraActive() || this.isStagedSceneActive()) {
      this.endStandalone();
      return;
    }
    const rawSpeaker = (
      message?.speakerId
      || message?.speakerCode
      || message?.nativeParticipantCode
      || ""
    );
    const speakerCode = String(rawSpeaker || "").toUpperCase()
      || this.nativeSession.actorCode;
    const lineIndex = this.nativeSession.lineIndex;
    const previousSpeakerCode = this.nativeSession.previousSpeakerCode;
    this.nativeSession.lineIndex += 1;
    this.nativeSession.previousSpeakerCode = speakerCode;

    this.#presentStandaloneLine({
      mode: "free",
      sceneKey: `free:${this.nativeSession.actorCode || speakerCode}`,
      lineIndex,
      speakerCode,
      previousSpeakerCode,
      participantCodes: this.#collectParticipantCodes(
        [this.nativeSession.actorCode],
        speakerCode,
        previousSpeakerCode,
      ),
      preferredInstanceId: this.nativeSession.instanceId,
    });
  }

  onNativeDialogueEnd() {
    this.nativeSession = null;
    if (this.standalone?.mode === "free") {
      this.endStandalone();
    }
  }

  // Called by AuthoredSceneStagingRuntime on release/cancel so stale line caches
  // never bleed into a subsequent staged scene.
  clearStagedCache() {
    this.stagedCache = null;
  }

  // Called by AuthoredSceneStagingRuntime.update() after actor poses have been
  // applied for the current frame. Returns a Shenmue native pose object when
  // the talk camera overrides the static base camera, or null to keep basePose.
  resolveStagedPose(owner, basePose) {
    if (!this.enabled || !owner?.scene || !basePose) return null;
    const scene = owner.scene;
    if (!isStagedSceneTalkCameraEligible(scene)) return null;

    const line = this.dialogueLine;
    if (!line) return null;
    const lineKey = `${scene.id}:${line.lineIndex}:${line.speakerCode}:${line.previousSpeakerCode || ""}`;

    if (this.stagedCache?.owner === owner && this.stagedCache.key === lineKey) {
      return this.stagedCache.nativePose;
    }

    const actors = [];
    const excludedRoots = new Set();
    for (const sceneActor of scene.actors) {
      const active = owner.actors?.activeActor?.(sceneActor.tag);
      if (!active) continue;
      if (active.root) excludedRoots.add(active.root);
      if (active.model?.renderRoot) excludedRoots.add(active.model.renderRoot);
      const pose = resolveActorHeadPose({
        tag: sceneActor.tag,
        root: active.root,
        model: active.model,
        presented: sceneActor.presented,
      });
      if (pose?.visible) actors.push(pose);
    }

    if (!isStagedSceneTalkCameraEligible(scene, actors)) {
      return null;
    }

    const baseFrame = nativePoseToBrowserFrame(basePose);
    const pickRay = createRoomPickRay(this.getRaycastTarget, excludedRoots);
    const shot = planTalkCameraShot({
      sceneKey: scene.id,
      mode: "staged",
      lineIndex: line?.lineIndex ?? 0,
      speakerCode: line?.speakerCode || "",
      previousSpeakerCode: line?.previousSpeakerCode || null,
      actors,
      baseFrame,
      pickRay,
    });
    const nativePose = browserFrameToNativePose(shot);
    if (!nativePose) return null;

    this.stagedCache = {
      owner,
      key: lineKey,
      shot,
      nativePose,
    };
    return nativePose;
  }

  // Reapplies standalone shot cleanly and yields immediately if an external
  // camera owner (ECAM, AUTH, staged scene) activates mid-conversation.
  update() {
    if (!this.standalone) return false;
    if (!this.enabled || this.isExternalCameraActive() || this.isStagedSceneActive()) {
      this.endStandalone();
      return false;
    }
    if (this.standalone.cameraBegun && this.standalone.nativePose) {
      this.cameraAdapter.apply(this.standalone.ownerToken, this.standalone.nativePose);
    }
    return true;
  }

  endStandalone() {
    const active = this.standalone;
    if (!active) return false;
    this.standalone = null;
    if (active.cameraBegun) {
      try {
        this.cameraAdapter?.end(active.ownerToken);
      } catch (error) {
        console.warn("Talk camera cleanup failed:", error);
      }
    }
    if (active.revealedFirstPersonAvatar) {
      this.setPlayerModelVisible?.(false);
    }
    return true;
  }

  dispose() {
    this.endStandalone();
    this.dialogueLine = null;
    this.stagedCache = null;
    this.nativeSession = null;
  }

  #collectParticipantCodes(baseCodes, speakerCode, previousSpeakerCode) {
    const set = new Set(["AKIR"]);
    for (const code of baseCodes || []) {
      if (code) set.add(code);
    }
    if (speakerCode) set.add(speakerCode);
    if (previousSpeakerCode) set.add(previousSpeakerCode);
    return [...set];
  }

  #presentStandaloneLine({
    mode,
    sceneKey,
    lineIndex,
    speakerCode,
    previousSpeakerCode,
    participantCodes,
    preferredInstanceId,
  }) {
    if (!this.cameraAdapter) return false;

    const controller = this.getController?.();
    const wasFirstPerson = Boolean(controller?.firstPerson);

    const actors = [];
    const excludedRoots = new Set();
    for (const code of participantCodes) {
      const resolved = code === "AKIR"
        ? this.getPlayerActor?.()
        : this.getScheduledActor?.(code, preferredInstanceId);
      if (!resolved) continue;
      if (resolved.root) excludedRoots.add(resolved.root);
      if (resolved.model?.renderRoot) excludedRoots.add(resolved.model.renderRoot);
      const pose = resolveActorHeadPose({
        tag: code,
        root: resolved.root,
        model: resolved.model,
        headPose: resolved.headPose,
        // In first person the player avatar is temporarily hidden until the
        // talk camera acquires ownership; treat AKIR as eligible to be revealed.
        visible: code === "AKIR" && wasFirstPerson ? true : undefined,
      });
      if (pose?.visible) actors.push(pose);
    }

    // Require at least 2 visible participants (e.g. Ryo + NPC) so solo object
    // inspections (like MS8S desks/documents) never hijack the gameplay camera
    // or toggle first-person avatar visibility.
    if (actors.length < 2) {
      this.endStandalone();
      return false;
    }

    let revealedFirstPersonAvatar = this.standalone?.revealedFirstPersonAvatar || false;
    if (wasFirstPerson && !revealedFirstPersonAvatar && typeof this.setPlayerModelVisible === "function") {
      this.setPlayerModelVisible(true);
      revealedFirstPersonAvatar = true;
    }

    let session = this.standalone;
    if (!session) {
      const ownerToken = { kind: "talk-camera", mode };
      // Snapshot entry camera BEFORE beginning so baseFrame uses the live gameplay view.
      const baseFrame = nativePoseToBrowserFrame(this.cameraAdapter.currentPose());
      try {
        this.cameraAdapter.begin(ownerToken);
      } catch {
        // Another camera owner already holds the adapter; do not steal ownership.
        if (revealedFirstPersonAvatar) this.setPlayerModelVisible?.(false);
        return false;
      }
      session = {
        mode,
        ownerToken,
        cameraBegun: true,
        baseFrame,
        revealedFirstPersonAvatar,
        shot: null,
        nativePose: null,
      };
      this.standalone = session;
    } else {
      session.revealedFirstPersonAvatar = revealedFirstPersonAvatar;
    }

    const pickRay = createRoomPickRay(this.getRaycastTarget, excludedRoots);
    const shot = planTalkCameraShot({
      sceneKey,
      mode,
      lineIndex,
      speakerCode,
      previousSpeakerCode,
      actors,
      baseFrame: session.baseFrame,
      pickRay,
    });
    const nativePose = browserFrameToNativePose(shot);
    if (!nativePose) return false;
    session.shot = shot;
    session.nativePose = nativePose;
    return this.cameraAdapter.apply(session.ownerToken, nativePose);
  }
}

export function createTalkCameraDirector(options) {
  return new TalkCameraDirector(options);
}

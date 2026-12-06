import * as BABYLON from "../../src/rendering/babylonCore.js";
import {
  mt5BrowserRotation,
  rotationWithAxis,
  setSourceOrderRotation,
} from "../../src/Mt5InteractionRotation.js";
import { evaluateD000TkoSpin } from "../../src/RuntimeObjectAnimation.js";
import {
  createKoiSwimSchool,
  evaluateKoiRigPose,
  JHD0_KOI_POND_SPEC,
  KOI_RENDER_NODE_KEYS,
  stepKoiSwimSchool,
} from "../../src/KoiPondAnimation.js";

const KOI_RIG_NODE_KEY_LIST = Object.freeze(Object.values(KOI_RENDER_NODE_KEYS));

export class InspectableInteractions {
  constructor({
    dom,
    signedRenderKey,
    runtimeEmotes,
    fallbackEmotes,
    playEmote,
    setMetadata,
    showNotice = null,
    clearNotice = null,
    resolvePose = () => null,
    approach = null,
    setMovementLocked = () => {},
    purchase = null,
    inspection = null,
    itemInspection = null,
  }) {
    this.dom = dom;
    this.signedRenderKey = signedRenderKey;
    this.runtimeEmotes = runtimeEmotes;
    this.fallbackEmotes = fallbackEmotes;
    this.playEmote = playEmote;
    this.setMetadata = setMetadata;
    this.showNotice = showNotice;
    this.clearNotice = clearNotice;
    this.resolvePose = resolvePose;
    this.approach = approach;
    this.setMovementLocked = setMovementLocked;
    this.purchase = purchase;
    this.inspection = inspection;
    this.itemInspection = itemInspection;
    this.active = null;
    this.entries = [];
    this.ambientAnimations = [];
    this.koiSchools = new Map();
    this.hintTimeout = null;
  }

  register(root, placement, label, interactionEmoteId = null) {
    const inspectable = {
      root,
      label,
      objectTag: placement.runtime?.objectTag || null,
      parentObjectTag: placement.runtime?.parentObjectTag || null,
      interactionEmoteId,
    };
    this.setMetadata(root, "interactiveInspectable", inspectable);
    this.entries.push(inspectable);
    return inspectable;
  }

  registerAmbient(root, behavior) {
    const animation = behavior.ambientAnimation;
    if (!animation || animation.autoPlay === false) return null;
    if (animation.kind === "jhd0-koi-pond-swim") {
      return this.#registerKoiAmbient(root, animation);
    }
    const node = (root._mt5Nodes || []).find(
      (candidate) => (
        this.signedRenderKey(candidate) === animation.renderNodeKey
      ),
    )?.mesh;
    if (!node) {
      throw new Error(
        `${root._filename} is missing ambient render node `
        + `${animation.renderNodeKey}.`,
      );
    }
    const runtimeAnimation = {
      kind: animation.kind,
      node,
      bindRotation: mt5BrowserRotation(node),
      elapsed: 0,
    };
    this.ambientAnimations.push(runtimeAnimation);
    return runtimeAnimation;
  }

  #registerKoiAmbient(root, animation) {
    const pondId = animation.pondId || "jhd0";
    let group = this.koiSchools.get(pondId);
    if (!group) {
      group = {
        pond: JHD0_KOI_POND_SPEC,
        entries: [],
        school: null,
      };
      this.koiSchools.set(pondId, group);
    }
    const rigNodes = new Map();
    for (const candidate of root._mt5Nodes || []) {
      const key = this.signedRenderKey(candidate);
      if (KOI_RIG_NODE_KEY_LIST.includes(key) && candidate.mesh && !rigNodes.has(key)) {
        rigNodes.set(key, {
          mesh: candidate.mesh,
          bindRotation: mt5BrowserRotation(candidate.mesh),
        });
      }
    }
    const placementRotY = root._runtimePlacementRecord?.rotationDegrees?.[1];
    const initialYaw = Number.isFinite(placementRotY)
      ? BABYLON.Tools.ToRadians(placementRotY)
      : (root.rotationQuaternion?.toEulerAngles?.().y ?? root.rotation?.y ?? 0);
    const entry = {
      root,
      tag: root.metadata?.runtimeObject?.objectTag || `KOI${group.entries.length}`,
      rigNodes,
      initial: {
        tag: root.metadata?.runtimeObject?.objectTag || `KOI${group.entries.length}`,
        x: root.position?.x ?? group.pond.center[0],
        y: root.position?.y ?? -0.4,
        z: root.position?.z ?? group.pond.center[1],
        yaw: initialYaw,
        scale: root.scaling?.x || 2,
      },
    };
    group.entries.push(entry);
    group.school = createKoiSwimSchool(
      group.entries.map((item) => item.initial),
      group.pond,
    );
    return entry;
  }

  update(deltaSeconds) {
    this.inspection?.update(deltaSeconds);
    this.itemInspection?.update(deltaSeconds);
    for (const animation of this.ambientAnimations) {
      animation.elapsed += deltaSeconds;
      if (animation.kind === "d000-tko-node-spin") {
        setSourceOrderRotation(
          animation.node,
          rotationWithAxis(
            animation.bindRotation,
            1,
            animation.bindRotation[1]
              + evaluateD000TkoSpin(animation.elapsed),
          ),
        );
      }
    }
    for (const group of this.koiSchools.values()) {
      const { school, entries } = group;
      if (!school || entries.length === 0) continue;
      for (let i = 0; i < entries.length; i += 1) {
        const root = entries[i].root;
        school.fishes[i].active = Boolean(
          root
          && !root.isDisposed?.()
          && root.isEnabled?.() !== false
          && !root.metadata?.nativeAseqSceneObject,
        );
      }
      stepKoiSwimSchool(school, deltaSeconds);
      for (let i = 0; i < entries.length; i += 1) {
        const fish = school.fishes[i];
        if (!fish.active) continue;
        const { root, rigNodes } = entries[i];
        const pose = evaluateKoiRigPose(fish);
        root.position.set(fish.x, fish.y, fish.z);
        root.rotation.setAll(0);
        root.rotationQuaternion ||= BABYLON.Quaternion.Identity();
        BABYLON.Quaternion.RotationYawPitchRollToRef(
          fish.yaw + pose.headYawOffset,
          fish.pitch,
          fish.roll,
          root.rotationQuaternion,
        );
        for (const [key, offsets] of Object.entries(pose.nodes)) {
          const rigNode = rigNodes.get(Number(key));
          if (!rigNode) continue;
          const [bx, by, bz] = rigNode.bindRotation;
          setSourceOrderRotation(rigNode.mesh, [
            bx + offsets[0],
            by + offsets[1],
            bz + offsets[2],
          ]);
        }
      }
    }
  }

  showHint(text) {
    if (this.showNotice) {
      this.showNotice(text, 1800);
      return;
    }
    this.dom.inspectHint.textContent = text;
    this.dom.inspectHint.hidden = false;
    if (this.hintTimeout !== null) window.clearTimeout(this.hintTimeout);
    this.hintTimeout = window.setTimeout(() => {
      this.dom.inspectHint.hidden = true;
      this.hintTimeout = null;
    }, 1800);
  }

  get busy() {
    return this.active !== null || Boolean(this.itemInspection?.active);
  }

  get ownsPlayerCamera() {
    return Boolean(this.itemInspection?.ownsPlayerCamera);
  }

  async inspect(inspectable) {
    if (!inspectable || this.busy) return false;
    const pose = this.resolvePose(inspectable);
    if (!pose && this.itemInspection?.canInspect(inspectable)) {
      return this.itemInspection.open(inspectable);
    }
    this.showHint(
      inspectable.label === "Examine" && inspectable.objectTag
        ? `Examine · ${inspectable.objectTag}`
        : inspectable.label,
    );
    const emote = this.runtimeEmotes.find(
      (candidate) => candidate.id === inspectable.interactionEmoteId,
    ) || this.fallbackEmotes.find((candidate) => candidate.id === "thinking");
    if (!emote) return false;
    let interaction = null;
    try {
      if (!pose) return this.playEmote(emote, null, { inspectable });
      if (emote.id !== inspectable.interactionEmoteId) {
        throw new Error("This interaction's animation is unavailable.");
      }
      interaction = { emote, abort: new AbortController(), phase: "approaching" };
      this.active = interaction;
      this.setMovementLocked(true);
      this.inspection?.begin(interaction.abort.signal, inspectable);
      await this.approach(pose, interaction.abort.signal);
      // A world change can dispose this interaction while its approach is
      // awaiting cancellation. It must not start a clip or unlock a new owner.
      if (this.active !== interaction) return false;
      if (this.purchase) {
        interaction.phase = 'purchasing';
        interaction.purchase = await this.purchase(inspectable);
        if (this.active !== interaction) return false;
        if (interaction.purchase) this.inspection?.prepare(interaction.purchase);
      }
      interaction.phase = "animating";
      if (!this.playEmote(emote, null, { inspectable })) {
        throw new Error("This interaction's animation is unavailable.");
      }
      return true;
    } catch (error) {
      if (interaction && this.active !== interaction) return false;
      if (interaction) this.release();
      this.showHint(error.message || "Could not start this interaction.");
      return false;
    }
  }

  finishAnimation(emote) {
    if (this.active?.phase === "animating" && this.active.emote.id === emote?.id) {
      const purchase = this.active.purchase;
      if (purchase && this.inspection) {
        const interaction = this.active;
        interaction.phase = 'inspecting';
        void this.inspection.show(purchase).catch(error => {
          if (this.active === interaction && !interaction.abort.signal.aborted) {
            this.showHint(`Collected: ${purchase.itemName}. Could not show the toy: ${error.message}`);
          }
        }).finally(() => {
          if (this.active === interaction) this.release();
        });
        return;
      }
      this.release();
      if (purchase?.itemName) this.showHint(`Collected: ${purchase.itemName} — see Collection`);
    }
  }

  release() {
    this.itemInspection?.close({ immediate: true });
    const interaction = this.active;
    if (!interaction) return;
    this.active = null;
    interaction.abort.abort();
    this.inspection?.close();
    this.setMovementLocked(false);
  }

  clear() {
    this.release();
    this.entries.length = 0;
    this.ambientAnimations.length = 0;
    this.koiSchools.clear();
    if (this.hintTimeout !== null) {
      window.clearTimeout(this.hintTimeout);
      this.hintTimeout = null;
    }
    this.dom.inspectHint.hidden = true;
    this.clearNotice?.();
  }
}

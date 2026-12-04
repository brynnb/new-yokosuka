import { runtimeAssetGroup } from "../../src/RuntimeAssets.js";
import { AuthMovementRuntime } from "./AuthMovementRuntime.js";
import { CinemaSeatInteractions } from "./CinemaSeatInteractions.js";
import { ClockInteractions } from "./ClockInteractions.js";
import { DobuitaInteractionProps } from "./DobuitaInteractionProps.js";
import { DoorInteractions } from "./DoorInteractions.js";
import { DrawerInteractions } from "./DrawerInteractions.js";
import { InspectableInteractions } from "./InspectableInteractions.js";
import { CapsuleToyInspection } from './CapsuleToyInspection.js';
import { WorldItemInspection } from "./WorldItemInspection.js";
import { InteractionManager } from "./InteractionManager.js";
import { KittenCareInteractions } from "./KittenCareInteractions.js";
import { ScriptedInteractionRuntime } from "./ScriptedInteractionRuntime.js";
import { TelephoneInteractions } from "./TelephoneInteractions.js";
import { VendingDrinkProp } from "./VendingDrinkProp.js";
import { VendingInteractions, vendingInteractionPose } from "./VendingInteractions.js";
import { WorldInteractionDispatcher } from "./WorldInteractionDispatcher.js";
import { createTelephoneReceiverBabylonAdapter } from "../scripts/TelephoneReceiverBabylonAdapter.js";
import { applyNativeDoorCollisionStates } from "../world/NativeWorldCollision.js";
import { PlacementRuntime } from "../world/PlacementRuntime.js";
import { gachaMachineTagForInspectable } from '../../src/DobuitaGachaInteraction.js';

const bundledModels = runtimeAssetGroup("play/assets/dobuita/*.CHRM");
const bundledTextures = runtimeAssetGroup("play/assets/dobuita/*_textures.bin");
const bundledAuth = runtimeAssetGroup("play/assets/dobuita/*.AUTH");

export class PlayInteractionAssembly {
  constructor({
    scene,
    sceneState,
    modelOffset,
    dom,
    fetchArrayBuffer,
    signedRenderKey,
    getActorRoot,
    getCharacterRoot,
    getCharacterPoseAt,
    getCharacterRuntime,
    dialogueAudio,
    getBinding,
    getController,
    getCamera = () => null,
    worldSounds,
    getMultiplayerClient,
    getAccountSession = () => null,
    publishPresence,
    playEmote,
    runtimeEmotes,
    fallbackEmotes,
    getAnimation,
    getRetargetMatrices,
    getNativeSceneState,
    arcadeCoordinator,
    getPoolRuntime,
    transientNotice,
    onVendingPurchaseComplete = null,
    onTelephoneActiveChanged = () => {},
    onItemInspectionActiveChanged = () => {},
    setPlayerModelVisible = () => {},
    localDebug,
  }) {
    this.clock = new ClockInteractions({ signedRenderKey });
    this.drawer = new DrawerInteractions({
      signedRenderKey,
      onAudioCue: cue => worldSounds.handleInteractionCue(cue),
    });
    this.door = new DoorInteractions({
      signedRenderKey,
      getActorPosition: () => getActorRoot().getAbsolutePosition(),
      setMetadata: (...args) => this.setMetadata(...args),
      onAudioCue: cue => worldSounds.handleInteractionCue(cue),
      onCollisionStatesChanged: doors => {
        applyNativeDoorCollisionStates(sceneState.currentMeshes, doors);
      },
    });
    this.itemInspection = new WorldItemInspection({
      scene,
      dom,
      getController,
      getCamera,
      getActorRoot,
      setPlayerModelVisible,
      getBinding,
      onActiveChanged: onItemInspectionActiveChanged,
    });
    this.inspectable = new InspectableInteractions({
      dom,
      signedRenderKey,
      runtimeEmotes,
      fallbackEmotes,
      playEmote,
      setMetadata: (...args) => this.setMetadata(...args),
      showNotice: (text, duration) => transientNotice.show(text, duration),
      clearNotice: () => transientNotice.hide(),
      resolvePose: inspectable => this.dobuitaProps.interactionPose(inspectable),
      purchase: inspectable => {
        const tag = gachaMachineTagForInspectable(inspectable);
        if (!tag) return null;
        const client = getMultiplayerClient();
        if (!client) throw new Error('The server is not connected.');
        publishPresence(true);
        return client.purchaseCapsule(`dobuita-${tag.toLowerCase()}`);
      },
      inspection: new CapsuleToyInspection({scene, dom, getController, getCharacterRoot,
        getCharacterRuntime, getAnimation, audioSettings: dialogueAudio, getBinding}),
      itemInspection: this.itemInspection,
      approach: (pose, signal) => {
        getAnimation().clearEmote();
        return getController().approachTo(pose.position, pose.yaw, { signal });
      },
      setMovementLocked: locked => getController()?.setMovementLocked(locked),
    });
    this.authMovement = new AuthMovementRuntime({
      assetUrls: bundledAuth,
      fetchArrayBuffer,
      setMetadata: (...args) => this.setMetadata(...args),
      setInteractionHint: text => this.inspectable.showHint(text),
    });
    this.vendingProp = new VendingDrinkProp({
      scene,
      state: sceneState,
      modelOffset,
      fetchArrayBuffer,
      getCharacterRoot,
      getCharacterPoseAt,
    });
    this.vending = new VendingInteractions({
      dom,
      setMetadata: (...args) => this.setMetadata(...args),
      setMovementLocked: locked => getController()?.setMovementLocked(locked),
      showHint: text => this.inspectable.showHint(text),
      purchase: (machineId, drinkKey) => {
        const client = getMultiplayerClient();
        if (!client) return Promise.reject(new Error("The server is not connected."));
        publishPresence(true);
        return client.purchaseVending(machineId, drinkKey);
      },
      playEmote,
      runtimeEmotes,
      drinkProp: this.vendingProp,
      onPurchaseComplete: onVendingPurchaseComplete,
      approach: (entry, signal) => {
        getAnimation().clearEmote();
        const {position, yaw} = vendingInteractionPose(entry.root);
        return getController().approachTo(position, yaw, {signal});
      },
    });
    const resolveTelephoneRoot = objectTag => {
      const matches = (sceneState.currentMeshes || []).filter(root => (
        root?._runtimePlacement === true
        && root._runtimePlacementRecord?.runtime?.objectTag === objectTag
        && !root.isDisposed?.()
      ));
      return matches.length === 1 ? matches[0] : null;
    };
    const telephoneReceiver = createTelephoneReceiverBabylonAdapter({
      resolveObjectRoot: resolveTelephoneRoot,
      resolveActorControl: ({ actorCode, renderKey }) => {
        const anim = getAnimation?.();
        const charRuntime = getCharacterRuntime?.();
        if (
          actorCode !== "AKIR"
          || !anim?.ready
          || !charRuntime?.renderMatrixByKey?.has(renderKey)
        ) return null;
        const matrix = charRuntime.retarget(
          anim.currentRoutes(anim.accumulator).routedMatrices,
        ).get(renderKey);
        return matrix ? { root: modelOffset, matrix } : null;
      },
    });
    this.telephone = new TelephoneInteractions({
      getController,
      getCamera,
      getActorRoot,
      resolveTelephoneRoot,
      receiverAdapter: telephoneReceiver,
      playEmote,
      clearEmote: () => getAnimation?.()?.clearEmote(),
      runtimeEmotes,
      playSound: cue => {
        if (!cue?.commandHex) return false;
        worldSounds.playCommand(cue.commandHex, {
          bank: cue.bank,
          extension: cue.extension,
        });
        return true;
      },
      showHint: text => this.inspectable.showHint(text),
      approach: (pose, signal) => {
        getAnimation().clearEmote();
        return getController().approachTo(pose.position, pose.yaw, { signal });
      },
      onActiveChanged: onTelephoneActiveChanged,
    });
    this.manager = new InteractionManager({
      drawers: this.drawer,
      doors: this.door,
      clocks: this.clock,
      inspectables: this.inspectable,
      vending: this.vending,
      authMovement: this.authMovement,
      telephone: this.telephone,
      getActorPosition: () => getActorRoot().getAbsolutePosition(),
      autoCloseDistance: 5,
    });
    this.dobuitaProps = new DobuitaInteractionProps({
      scene,
      state: sceneState,
      modelOffset,
      bundledModels,
      fetchArrayBuffer,
      getActiveEmote: () => getAnimation().activeEmote,
      getAnimationState: () => getAnimation().state,
      getRetargetMatrices,
      getCharacterRoot,
      getCharacterPoseAt,
      getNativeSceneState,
    });
    this.placement = new PlacementRuntime({
      scene,
      state: sceneState,
      bundledModels,
      bundledTextures,
      fetchArrayBuffer,
      setMetadata: (...args) => this.setMetadata(...args),
      drawerInteractions: this.drawer,
      doorInteractions: this.door,
      clockInteractions: this.clock,
      inspectableInteractions: this.inspectable,
      vendingInteractions: this.vending,
      authMovementRuntime: this.authMovement,
      preparePlacedRoots: async placedRoots => {
        this.vending.bindBins(placedRoots);
        await this.dobuitaProps.prepare(placedRoots);
        arcadeCoordinator.bind(placedRoots);
        getPoolRuntime()?.bind(placedRoots);
      },
      localDebug,
    });
    this.cinemaSeat = null;
    this.kittenCare = new KittenCareInteractions({
      sendMessage: payload => {
        const client = getMultiplayerClient();
        if (!client) return false;
        publishPresence(true);
        return client.send(payload);
      },
      getCharacter: () => getAccountSession()?.character || null,
      getInventory: () => getAccountSession()?.inventory || [],
      showHint: text => this.inspectable.showHint(text),
      onStateUpdated: result => getAccountSession()?.applyKittenCare?.(result),
    });
    this.scripted = null;
    this.dispatcher = null;
  }

  setMetadata(root, property, value) {
    for (const node of [root, ...root.getDescendants(false)]) {
      node.metadata = { ...(node.metadata || {}), [property]: value };
    }
  }

  createCinemaSeat(options) {
    this.cinemaSeat = new CinemaSeatInteractions({
      ...options,
      setMetadata: (...args) => this.setMetadata(...args),
    });
    return this.cinemaSeat;
  }

  createDispatcher({ scripted, dispatcher }) {
    this.scripted = new ScriptedInteractionRuntime(scripted);
    this.dispatcher = new WorldInteractionDispatcher({
      ...dispatcher,
      interactions: {
        authMovement: this.authMovement,
        cinemaSeat: this.cinemaSeat,
        clock: this.clock,
        door: this.door,
        drawer: this.drawer,
        inspectable: this.inspectable,
        kittenCare: this.kittenCare,
        telephone: this.telephone,
        vending: this.vending,
      },
      scriptedInteractions: this.scripted,
    });
    this.dispatcher.start();
    return this.dispatcher;
  }
}

import { SELECTABLE_CHARACTERS } from "../play/config/characters.js";
import { nativeLocomotionSelection } from "../play/characters/PlayableLocomotionRuntime.js";
import { npcControllerFamilyForModel } from "../play/characters/NpcControllerFamilies.js";
import { assetLabel, nestedBrowserSection } from "./AssetBrowser.js";
import { fetchAssetBuffer } from "./AssetCache.js";
import { runtimeAssetUrl } from "./RuntimeAssets.js";
import { runSceneLoad } from "./rendering/SceneAssets.js";

const categories = {
  main: "Main cast",
  women: "Women",
  men: "Men",
  kids: "Children",
  animals: "Animals",
};

const idleBankUrls = {
  free: runtimeAssetUrl("play/assets/scheduled-actors/M_FREE.BIN"),
  mobj: runtimeAssetUrl("play/assets/scheduled-actors/M_MOBJ.BIN"),
};
// Original neutral standing clips from M_FREE. The routed evaluator adapts
// the family-0 stand to Chai's family 2: the shared banks have no neutral
// standing loop authored for his family.
const humanoidIdle = new Map([
  [0, "AKI_TATI_LP_ASIA"], [2, "AKI_TATI_LP_ASIA"], [3, "DEB_TATI_LP_F"], [4, "GAK_TATI_LP_F"],
  [7, "JIJ_TATI_LP_F"], [8, "KOD_TATI_LP_F"], [10, "OTH_TATI_LP_F"],
  [12, "SYP_TATI_LP_F"], [13, "YKI_TATI_LP_F"], [15, "SIN_TATI_LP_F"], [19, "PNW_TATI_LP_F"],
]);
const idleBanks = new Map();

export function playableCharacterGroups(roster = SELECTABLE_CHARACTERS) {
  const grouped = new Map();
  for (const character of roster) {
    const key = character.category || "main";
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(character);
  }
  const names = Object.keys(categories);
  return [...names, ...[...grouped.keys()].filter(key => !names.includes(key))].flatMap(key => {
    const characters = grouped.get(key);
    if (!characters?.length) return [];
    return [{ key, label: categories[key] || key, characters: characters.sort(
      (a, b) => a.label.localeCompare(b.label, "en") || a.id.localeCompare(b.id, "en"),
    ) }];
  });
}

export function appendViewerPlayableCharacters(modelList, selectCharacter) {
  const characters = nestedBrowserSection(modelList, "characters", "Characters");
  const playable = nestedBrowserSection(characters, "playable", "Playable characters");
  for (const { key, label, characters: avatars } of playableCharacterGroups()) {
    const group = nestedBrowserSection(playable, key, `${label} (${avatars.length})`);
    const list = document.createElement("ul");
    list.className = "group-items";
    for (const avatar of avatars) {
      const item = document.createElement("li");
      item.className = "model-item";
      item.dataset.playableCharacterId = avatar.id;
      assetLabel(item, avatar.label, avatar.model);
      item.addEventListener("click", () => selectCharacter(avatar, item));
      list.append(item);
    }
    group.append(list);
  }
}

export function loadViewerPlayableCharacter(state, character) {
  return runSceneLoad(state, {}, async cancelled => {
    const [
      { CharacterRuntime }, { RYO_YK_RENDER_MATRIX_ROUTES },
      { ScheduledActorMotionRuntime }, { PlayerMotionBank },
    ] = await Promise.all([
      import("../play/characters/CharacterRuntime.js"),
      import("./RuntimeMatrixRecording.js"),
      import("../play/characters/ScheduledActorMotionRuntime.js"),
      import("../play/characters/PlayerMotionLibrary.js"),
    ]);
    if (cancelled()) return false;
    const renderMatrixByKey = new Map(RYO_YK_RENDER_MATRIX_ROUTES);
    const runtime = new CharacterRuntime({
      scene: state.scene,
      renderMatrixByKey,
      fetchArrayBuffer: fetchAssetBuffer,
    });
    const { root, presentationModel } = await runtime.createModel(character, { staticPose: true });
    if (cancelled()) {
      root.dispose(false, true);
      return false;
    }
    // Bake the native controller's dimensions and idle pose into the vertices
    // for every export. Bind-based gameplay's scale correction is not needed.
    try {
      const family = character.controllerFamily ?? root._mt5ControllerFamilyIndex
        ?? npcControllerFamilyForModel(presentationModel.modelCode)?.index;
      const { bank, name } = nativeLocomotionSelection(family, "idle", 0)
        ?? { bank: "free", name: humanoidIdle.get(family) };
      if (!name) throw new Error(`No idle clip mapped for ${character.label}'s controller family (${family})`);
      if (!idleBanks.has(bank)) idleBanks.set(bank, new PlayerMotionBank(idleBankUrls[bank]));
      const idleBank = idleBanks.get(bank);
      await idleBank.ensureLoaded();
      if (cancelled()) {
        root.dispose(false, true);
        return false;
      }
      const motion = new ScheduledActorMotionRuntime({
        renderMatrixByKey, characterRuntime: runtime, fetchArrayBuffer: fetchAssetBuffer, bankUrls: {},
      });
      if (!motion.applyActivitySequence(presentationModel, { sequence: idleBank.getSequence(name), frame: 0 })) {
        throw new Error(`No compatible idle pose for ${character.label} (${name})`);
      }
    } catch (error) {
      root.dispose(false, true);
      throw error;
    }
    root.name = character.label;
    root._filename = character.model;
    root.metadata = { ...root.metadata, viewerCharacterName: character.label };
    runtime.setOutdoorFootwear(root, character.id === "ryo");
    state.singleModelMode = true;
    state.currentZone = null;
    state.currentScenePrefix = null;
    state.currentSceneComposition = null;
    state.currentVariantProfile = null;
    state.currentMeshes.push(root);
    return true;
  });
}

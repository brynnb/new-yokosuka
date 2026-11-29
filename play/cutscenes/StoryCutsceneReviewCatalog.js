import storyMaster from "../../tools/data/shenmue1-story-event-master.json" with { type: "json" };
import storyInvestigation from "../../tools/scripting/story-investigation.json" with { type: "json" };
import previewRoutes from "../../tools/data/native-activity-preview-routes.json" with { type: "json" };
import { CUTSCENES } from "../config/cutscenes.js";
import { WORLDS } from "../config/worlds.js";
import { createScriptEventPresentationCatalog } from "../scripts/ScriptEventPresentationCatalog.js";
import routeBindings from "./story-cutscene-review-routes.generated.json" with { type: "json" };
import { NEW_CHARACTER_OPENING } from "./NewCharacterOpening.js";

const routes = new Map(storyInvestigation.routes.map(route => [route.id, route]));
const previews = new Map(CUTSCENES.map(cutscene => [cutscene.id, cutscene]));
const routeByPreview = new Map(previewRoutes.routes.map(route => [route.cutsceneId, route]));

// The review order follows a representative Story path. Ordinary NPC prompts,
// player-controlled fights and QTE inputs do not get synthetic cutscene entries.
// Branch films sit beside their parent even though one run won't see all of them.
const EARLY_STORY = [
  // Representative review light, not trigger gating: a new Story hands off at
  // 08:55 in Ryo's room; the dojo and shrine are subsequent walking visits.
  ["native", "s1.jomo.first-allowance.scene", "Ine-san gives Ryo his allowance", { gameHour: 9 }],
  ["native", "s1.jhd0.first-dojo.scene", "First dojo conversation with Fuku-san", { gameHour: 9 }],
  ["native", "s1.ju00.first-kitten.introduction", "Meet Megumi and the kitten", { gameHour: 10 }],
  ["native", "s1.ju00.first-kitten.fish", "Feed the kitten — dried fish", { gameHour: 10 }],
  ["native", "s1.ju00.first-kitten.tofu", "Feed the kitten — tofu", { gameHour: 10 }],
  // Optional late-morning Dobuita interruption. The voice order mirrors the
  // three separate staging blocks in tools/scripting/story-enoki-street.yarn.
  ["authored", "s1.d000.enoki-street-intro", "Enoki in Dobuita — confrontation (optional)", {
    voiceIds: ["E1064B019", "E1064B020", "E1064C016", "E1064B021", "E1064A009", "E1064B022"], gameHour: 12,
  }],
  ["authored", "s1.d000.enoki-street-win", "Enoki in Dobuita — success", {
    voiceIds: ["E1064B023", "E1064A010", "E1064C019", "E1064A011", "E1064C020", "E1064B024"], gameHour: 12,
  }],
  ["authored", "s1.d000.enoki-street-miss", "Enoki in Dobuita — miss", {
    voiceIds: ["E1064C008", "E1064B007", "E1064B008", "E1064C022"], gameHour: 12,
  }],
  ["native", "s1.heartbeats.alley.introduction", "Heartbeats alley — confrontation", { gameHour: 20 }],
  ["native", "s1.heartbeats.alley.beer", "Heartbeats alley — beer challenge film", { gameHour: 20 }],
  ["authored", "s1.heartbeats.bar.staging", "Heartbeats bar — confrontation", {
    voiceIds: routes.get("heartbeats-bar").leadInVoiceIds, gameHour: 20,
  }],
  ["authored", "s1.heartbeats.bar.staging", "Heartbeats bar — Charlie lead", {
    idSuffix: "aftermath", voiceIds: routes.get("heartbeats-bar").voiceIds, gameHour: 20,
  }],
  ["native", "s1.d000.ambush.introduction", "Parking lot ambush — introduction", { gameHour: 20 }],
  ["native", "s1.d000.ambush.trap", "Parking lot ambush — trap", { gameHour: 20 }],
  ["authored", "s1.d000.ambush.interrogation", "Parking lot ambush — question Tony", {
    voiceIds: [
      ...routes.get("parking-lot-ambush").victoryChoices.find(choice => choice.label === "Ask about Charlie").voiceIds,
      ...routes.get("parking-lot-ambush").voiceIds,
    ],
    gameHour: 20,
  }],
  ["authored", "s1.tatq.first-visit", "First visit to the tattoo parlor", {
    voiceIds: routes.get("first-tattoo-visit").voiceIds, gameHour: 14,
  }],
  ["native", "s1.tatq.charlie-introduction.scene", "Tattoo parlor — confront Charlie"],
  ["native", "s1.tatq.charlie-aftermath.scene", "Tattoo parlor — Charlie's appointment"],
  ["native", "s1.d000.nozomi-after-parlor.scene", "Nozomi outside the tattoo parlor"],
  ["native", "s1.jhd0.fuku-resolve.scene", "Fuku-san — Ryo's resolve"],
  ["native", "s1.jhd0.ine-letter-invitation.scene", "Ine-san — invitation to read the letter"],
  ["native", "s1.jomo.chinese-letter.scene", "Ine-san hands Ryo the Chinese letter"],
  ["native", "s1.jhd0.fuku-letter-gate.scene", "Fuku-san — the Chinese letter at the gate"],
  ["authored", "s1.jd00.gao-introduction", "Gao Wen — Charlie's ambush", {
    voiceIds: routes.get("gao-rescue").leadInVoiceIds,
  }],
  ["authored", "s1.jd00.gao-hostage", "Gao Wen — Charlie takes a hostage", {
    voiceIds: routes.get("gao-rescue").postCombatChallenge.voiceIds,
  }],
  ["authored", "s1.jd00.gao-kick", "Gao Wen — the rescue kick"],
  ["authored", "s1.jd00.gao-aftermath", "Gao Wen — rescue aftermath", {
    voiceIds: routes.get("gao-rescue").voiceIds,
  }],
  ["native", "s1.drsa.xia-letter-translation.scene", "Xia Xiu Yu translates the Chinese letter"],
];

function readableKey(key) {
  return key.replace(/^story-(?:s1-)?/, "").split("-").map(word =>
    word.charAt(0).toUpperCase() + word.slice(1),
  ).join(" ");
}

function regionLabel(worldId, area) {
  return WORLDS[worldId]?.label || area;
}

function activityKey({ packageId, worldId }, activity) {
  const binding = activity?.binding;
  if (!binding) return null;
  const resource = binding.activityId || (binding.primaryPointer && binding.secondaryPointer
    ? `${binding.primaryPointer}:${binding.secondaryPointer}` : null);
  // An ordinal alone is not authoritative for unbound multipart resources.
  return resource ? `${worldId}/${packageId}/${activity.slot}/${resource}` : null;
}

function chapterRoutes() {
  const listed = new Set(storyMaster.chapters.flatMap(chapter => chapter.routes));
  for (const event of storyMaster.events) if (event.route) listed.add(event.route);
  const aliases = Map.groupBy(Object.entries(storyMaster.routeAliases), ([, id]) => id);
  return [...new Set([...listed].flatMap(id => [id, ...(aliases.get(id) ?? []).map(([alias]) => alias)]))]
    .map(id => routes.get(id)).filter(Boolean);
}

export function createStoryCutsceneReviewCatalog() {
  const presentation = createScriptEventPresentationCatalog();
  const nativeActivities = new Map(presentation.nativeActivityEntries());
  const entries = [];
  const included = new Set();
  const includedStages = new Set();
  const includedPrograms = new Set();
  const includedActivities = new Set();
  let sectionLabel = "Early story";

  function addPreview(id) {
    const cutscene = previews.get(id);
    if (!cutscene || included.has(id)) return;
    included.add(id);
    if (cutscene.program?.programId) includedPrograms.add(cutscene.program.programId);
    entries.push({ ...cutscene, sectionLabel });
  }

  function addNative(activityId, label, { gameHour } = {}) {
    const activity = nativeActivities.get(activityId);
    if (activity?.kind !== "native-cutscene") return;
    const { cutscene, area } = activity;
    if (included.has(cutscene.id)) return;
    included.add(cutscene.id);
    if (cutscene.program?.programId) includedPrograms.add(cutscene.program.programId);
    const bindingKey = activityKey(cutscene, cutscene.activity);
    if (bindingKey) includedActivities.add(bindingKey);
    const entryLabel = label || readableKey(cutscene.id);
    const description = "Original film or reconstructed cinematic used by Story mode.";
    // A standalone review cannot transfer actor/camera ownership to the
    // animated choice that normally follows the kitten introduction.
    const { handoffSequence: _handoff, ...isolatedCutscene } = cutscene;
    const definition = { ...isolatedCutscene, label: entryLabel, description, areaLabel: regionLabel(cutscene.worldId, area) };
    entries.push({ ...definition, sectionLabel, review: { kind: "native", cutscene: definition, ...(gameHour != null ? { gameHour } : {}) } });
  }

  function addAuthored(stageId, label, { idSuffix, voiceIds, gameHour } = {}) {
    const id = `review:${stageId}${idSuffix ? `:${idSuffix}` : ""}`;
    if (included.has(id) || (!idSuffix && includedStages.has(stageId))) return;
    const sequenceId = `${stageId}.start`;
    const stage = presentation.sequence(sequenceId);
    if (stage?.kind !== "scene-staging-start" || !stage.executable) return;
    const { area, scene } = stage;
    // Only independent visual scenes can be played safely as menu previews.
    // Leave interactive/continuation-only scenes to the live Story runner.
    if (!scene.worldId || !(scene.camera || scene.cameraCuts?.length || scene.cameraTrack)
        || scene.waitForChallenge || scene.continuesPrevious) return;
    included.add(id);
    includedStages.add(stageId);
    entries.push({
      id, label: label || readableKey(stageId.split(".").at(-1)),
      areaLabel: regionLabel(scene.worldId, area), description: "Story staging preview. No gameplay inputs or progress are applied.",
      worldId: scene.worldId, sectionLabel,
      review: { kind: "authored", area, sequenceIds: [sequenceId], ...(voiceIds?.length ? { voiceIds } : {}),
        ...(gameHour != null ? { gameHour } : {}) },
    });
  }

  NEW_CHARACTER_OPENING.forEach(addPreview);
  for (const [kind, id, label, options] of EARLY_STORY) {
    if (kind === "native") addNative(id, label, options);
    else addAuthored(id, label, options);
  }

  sectionLabel = "Later story";
  for (const route of chapterRoutes()) {
    // The generated order comes from literal presentation calls in the official
    // compiled route. It describes branch films; it never runs the route.
    const clips = routeBindings[route.id] || [];
    for (const { kind, id } of clips) {
      const clipName = readableKey(nativeActivities.get(id)?.cutscene?.id || id.split(".").at(-1));
      const label = clips.length > 1 ? `${route.title} — ${clipName}` : route.title;
      if (kind === "activity") addNative(id, label);
      if (kind === "staging") addAuthored(id, label, {
        // Branching templates can interleave several stages and voice groups.
        // Only a direct, unbranched conversation owns the full route voice list.
        voiceIds: id === route.staging && !route.yarnTemplate && !route.challenge && !route.combat
          ? route.voiceIds : null,
      });
    }
  }

  // Remaining presentation bindings are deliberately listed as individual
  // clips. An activity shared by several routes is not a complete event.
  sectionLabel = "Additional story clips";
  for (const id of nativeActivities.keys()) addNative(id);
  sectionLabel = "Standalone previews";
  for (const { id, program } of CUTSCENES) {
    if (includedPrograms.has(program?.programId)) continue;
    const route = routeByPreview.get(id);
    const activities = route?.activities || (route?.activity ? [route.activity] : []);
    // Only hide a lab preview when every clip has the same source binding and
    // world in Story. Keep the separate YQ14 render map, for example.
    if (activities.length && activities.every(activity => includedActivities.has(activityKey(route, activity)))) continue;
    addPreview(id);
  }
  // Number before the menu filters so a scene keeps its catalog number in
  // search results and during playback. Saved feedback still uses the scene ID.
  return entries.map((entry, index) => ({ ...entry, reviewNumber: index + 1 }));
}

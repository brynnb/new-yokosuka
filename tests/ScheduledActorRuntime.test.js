import assert from "node:assert/strict";
import test from "node:test";
import * as BABYLON from "@babylonjs/core";
import {runtimeAssetUrl} from "../src/RuntimeAssets.js";
import {scheduledActorStoryVisible} from "../src/ScheduledActorPresentation.js";
import {storyPersonalActors} from "../play/data/story-personal-actors.js";
import { clearWorldSceneAssets } from "../src/rendering/SceneResources.js";
import {
  createScheduledActorOcclusionProxy,
  applyScheduledActorAnimatedScale,
  pickScheduledActorDebugIdentity,
  pickScheduledActorSelection,
  ScheduledActorRuntime,
  scheduledActorDebugIdentity,
  scheduledActorSelection,
  scheduledActorGroundOffset,
  scheduledActorPoseUsesNativeFloorBaseline,
  scheduledActorFacingYaw,
  scheduledActorInterpolatedYaw,
  scheduledActorLocalObjectModel,
  scheduledActorLocalObjectModelRequirements,
  scheduledActorModelIsOccluded,
  scheduledActorModelIsInFrustum,
  scheduledActorModelShouldAnimate,
  scheduledActorPresentationStep,
  scheduledActorModelBlocksCamera,
  scheduledActorModelScaleCorrection,
  scheduledActorSecondaryObjectCode,
  scheduledActorSecondaryObjectDefinition,
  scheduledForkliftDriverHorizontalOffset,
  scheduledActorTurnIsContinuous,
  setScheduledActorCameraFade,
  setScheduledActorOcclusionCulled,
  updateScheduledActorDebugSelectionProxy,
} from "../play/characters/ScheduledActorRuntime.js";

test("personal Story residents follow each player's flags and calendar",()=>{
  const megumi=storyPersonalActors.yamanose[0];
  const time=hour=>new Date(Date.UTC(1986,11,5,hour));
  const story=flags=>({playMode:"story",storyFlags:flags});
  assert.equal(scheduledActorStoryVisible(megumi,story({}),time(12)),false);
  assert.equal(scheduledActorStoryVisible(megumi,story({"story.s1.first-kitten.completed":true}),time(12)),true);
  assert.equal(scheduledActorStoryVisible(megumi,story({"story.s1.first-kitten.completed":true,"story.s1.kitten-adopted.completed":true}),time(12)),false);
  assert.equal(scheduledActorStoryVisible(megumi,{playMode:"free_roam",storyFlags:{"story.s1.first-kitten.completed":true}},time(12)),false);
  assert.equal(scheduledActorStoryVisible(megumi,story({"story.s1.first-kitten.completed":true}),time(20)),false);
  assert.equal(scheduledActorStoryVisible(megumi,story({"story.s1.first-kitten.completed":true}),null),false);
});

test("a personal Story placement replaces only that viewer's scheduled actor",()=>{
  const personal=storyPersonalActors.sakuragaoka.find(actor=>actor.actorCode==="KAME"),regular={actorCode:"KAME"};
  const story=flags=>({playMode:"story",storyFlags:flags}),request="story.s1.yamamoto-request.completed",done="story.s1.yamamoto-escort.completed";
  for(const [character,visible] of [[story({}),"regular"],[story({[request]:true}),"personal"],[story({[request]:true,[done]:true}),"regular"],[{playMode:"free_roam",storyFlags:{[request]:true}},"regular"]]){
    assert.equal(scheduledActorStoryVisible(regular,character),visible==="regular");
    assert.equal(scheduledActorStoryVisible(personal,character),visible==="personal");
    const runtime=Object.create(ScheduledActorRuntime.prototype);
    runtime.entries=[{definition:regular,root:{position:{x:1,y:2,z:3}},defaultModel:{root:{isEnabled:()=>true}}},
      {definition:personal,root:{position:{x:4,y:5,z:6}},defaultModel:{root:{isEnabled:()=>true}}}];runtime.getGameDate=()=>null;
    runtime.isActorPresent=definition=>scheduledActorStoryVisible(definition,character);
    assert.equal(runtime.activityEntries(["KAME"])[0].definition,visible==="regular"?regular:personal);
    assert.deepEqual(runtime.dialogueActor("KAME").position,visible==="regular"?[1,2,3]:[4,5,6]);
    assert.equal(runtime.dialogueActorModel("KAME"),runtime.activityEntries(["KAME"])[0].defaultModel);
  }
  const ambiguous=Object.create(ScheduledActorRuntime.prototype);
  ambiguous.entries=[{definition:regular},{definition:personal}];ambiguous.isActorPresent=()=>true;
  assert.throws(()=>ambiguous.activityEntries(["KAME"]),/not unique/);
});

test("archive-owned actor prefetch and assembly use the same registered model/texture pair",async()=>{
  const runtime=Object.create(ScheduledActorRuntime.prototype),requests=[];
  runtime.bundledCharacterAsset=()=>{throw Error("unexpected global character lookup");};
  runtime.fetchArrayBuffer=async(url,options)=>{requests.push([url,options]);return new ArrayBuffer(0);};
  const definition={actorCode:"DEB1",modelCode:"BTH_L",assetPath:"play/assets/harbor/mark-after-work-intro/BTH_L.CHRM",textureAssetPath:"play/assets/harbor/mark-after-work-intro/character-textures.bin"};
  const expected={modelUrl:runtimeAssetUrl(definition.assetPath),texturePackUrl:runtimeAssetUrl(definition.textureAssetPath)};
  // The default assembly record is deliberately compact; its source remains
  // on the authoritative actor definition rather than getting guessed again.
  assert.deepEqual(runtime.modelAssetUrls(definition,{modelCode:"BTH_L",isDefault:true}),expected);
  const signal=new AbortController().signal;await runtime.prefetchModel(definition,"BTH_L",signal,1);
  assert.deepEqual(requests,Object.values(expected).map(url=>[url,{signal,priority:1}]));
  assert.throws(()=>runtime.modelAssetUrls({...definition,textureAssetPath:undefined},{modelCode:"BTH_L"}),/Incomplete actor/);
  assert.throws(()=>runtime.modelAssetUrls({...definition,assetPath:"play/assets/not-registered.CHRM"},{modelCode:"BTH_L"}),/Unregistered runtime asset/);
  runtime.bundledCharacterAsset=(_assets,name,directory="characters")=>`${directory}/${name}`;
  assert.deepEqual(runtime.modelAssetUrls(definition,{modelCode:"OTHER_M",textureFile:"other.bin"}),{modelUrl:"characters/OTHER_M.CHRM",texturePackUrl:"characters/other.bin"});
});

async function activityStreamingHarness(t, { network = new Map(), beforeBuild = null } = {}) {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const built = [];
  const runtime = new ScheduledActorRuntime({
    scene, state: { currentMeshes: [] }, getActiveWorldId: () => "dobuita",
    networkState: { configure() {}, stateFor: id => network.get(id) },
  });
  t.after(() => { runtime.clear(); scene.dispose(); engine.dispose(); });
  t.mock.method(runtime, "prefetchModel", async () => {});
  t.mock.method(runtime, "loadModel", async (_definition, model) => {
    await beforeBuild?.(model);
    const root = new BABYLON.TransformNode(model.modelCode, scene);
    root.metadata = { scheduledActorGroundOffset: 0 };
    root.setEnabled(false);
    runtime.state.currentMeshes.push(root);
    const renderRoot = new BABYLON.TransformNode(`${model.modelCode}_body`, scene);
    renderRoot.parent = root;
    const result = { ...model, root, renderRoot, standingRenderPosition: renderRoot.position.clone() };
    built.push(result);
    return result;
  });
  await runtime.load([
    { actorCode: "ONE", modelCode: "ONE_M", authoritative: true, modelOverrides: [{ modelCode: "ONE_L" }] },
    { actorCode: "TWO", modelCode: "TWO_M", authoritative: true },
  ], null, "dobuita");
  return { runtime, built };
}

test("script preparation loads only its absent resident and preserves world visibility", async t => {
  const { runtime, built } = await activityStreamingHarness(t);
  assert.equal(built.length, 0);
  assert.throws(() => runtime.beginActivityActors({}, ["ONE"]), /loaded=0, enabled=0/);
  await runtime.prepareActivityActors(["ONE"]);
  assert.deepEqual(built.map(model => model.modelCode), ["ONE_M"]);
  assert.equal(built[0].root.isEnabled(), false);
  assert.equal(runtime.activityActorOwners.size, 0);
  const owner = {};
  assert.equal(runtime.beginActivityActors(owner, ["ONE"])[0].model, built[0]);
  assert.equal(built[0].root.isEnabled(), true);
  runtime.endActivityActors(owner);
  assert.equal(built[0].root.isEnabled(), false);
  await runtime.prepareActivityActors(["ONE"]);
  assert.equal(built.length, 1, "replays reuse the resident cache");
});

test("cinematic replacements suppress every ambient variant until the lease releases",async t=>{
  const {runtime}=await activityStreamingHarness(t);
  await runtime.prepareActivityActors(["ONE","TWO"]);
  const entry=runtime.entries.find(e=>e.definition.actorCode==="ONE"),other=runtime.entries.find(e=>e.definition.actorCode==="TWO");
  entry.root.setEnabled(true);other.root.setEnabled(true);
  for(const reason of ["complete","cancelled","world-clear"]){
    const owner={},release=runtime.acquireActivityActorSuppression(owner,["ONE","ABSENT"]);
    assert.equal(entry.root.isEnabled(),false);assert.equal(other.root.isEnabled(),true);
    runtime.updateEntry(entry,0);assert.equal(entry.root.isEnabled(),false);
    assert.throws(()=>runtime.beginActivityActors({},["ONE"]),/replaced/);
    assert.throws(()=>runtime.acquireActivityActorSuppression({},["ONE"]),/conflicts/);
    if(reason==="world-clear")runtime.clear();else assert.equal(release(),true);
    assert.equal(release(),false);assert.equal(entry.root.isEnabled(),true);assert.equal(runtime.activityActorSuppressions.size,0);
  }
});

test("isolated stages retain their cast and suppress residents across model loads and replay", async t => {
  const network = new Map(["ONE", "TWO"].map(id => [id, { worldId: "dobuita", x: 0, y: 0, z: 0, yaw: 0 }]));
  const { runtime } = await activityStreamingHarness(t, { network });
  await runtime.prepareActivityActors(["ONE"]);
  const one = runtime.entries.find(e => e.definition.actorCode === "ONE");
  const two = runtime.entries.find(e => e.definition.actorCode === "TWO");
  const cast = {};
  runtime.beginActivityActors(cast, ["ONE"]);
  let heldProp;
  for (let replay = 0; replay < 2; replay++) {
    const release = runtime.acquireActivityActorIsolation({}, ["one", "ABSENT"]);
    await runtime.prepareActivityActors(["TWO"]);
    heldProp ||= new BABYLON.TransformNode("held-work-prop", runtime.scene);
    heldProp.parent = two.root; // The ordinary local-object attachment contract.
    runtime.updateEntry(one, 0); runtime.updateEntry(two, 0);
    assert.equal(one.root.isEnabled(), true);
    assert.equal(two.root.isEnabled(), false);
    assert.equal(heldProp.isEnabled(), false);
    assert.equal(release(), true); assert.equal(release(), false);
    runtime.updateEntry(two, 0);
    assert.equal(two.root.isEnabled(), true);
    assert.equal(heldProp.isEnabled(), true);
  }
  runtime.endActivityActors(cast);
  const replacement = runtime.acquireActivityActorSuppression({}, ["ONE"]);
  const isolation = runtime.acquireActivityActorIsolation({}, ["ONE"]);
  assert.equal(runtime.activityActorSuppressions.size, 2);
  isolation();
  assert.equal(one.root.isEnabled(), false, "stage release must not release the cinematic replacement");
  replacement();
  assert.equal(runtime.activityActorSuppressions.size, 0);
});

test("saved personal actor absence is reversible, per viewer, and does not hide another NPC or an owned film",async t=>{
  const a={playMode:"story",storyFlags:{"story.s1.tom-farewell.completed":true}},b={playMode:"story",storyFlags:{}};
  assert.equal(scheduledActorStoryVisible({actorCode:"TOM_"},a),false);
  for(const [definition,character] of [[{actorCode:"TOM_"},b],[{actorCode:"TOMH"},a],[{actorCode:"TOM_",activityOnly:true},a],[{actorCode:"TOM_"},{...a,playMode:"free_roam"}]])assert.equal(scheduledActorStoryVisible(definition,character),true);
  const network=new Map([["ONE",{worldId:"dobuita",x:0,y:0,z:0,yaw:0}]]),{runtime}=await activityStreamingHarness(t,{network});
  await runtime.prepareActivityActors(["ONE"]);const entry=runtime.entries.find(e=>e.definition.actorCode==="ONE");
  entry.definition={...entry.definition,actorCode:"TOM_",instanceId:"ONE"};
  let viewer=a;runtime.isActorPresent=definition=>scheduledActorStoryVisible(definition,viewer);
  runtime.updateEntry(entry,0);assert.equal(entry.root.isEnabled(),false);
  viewer=b;runtime.updateEntry(entry,0);assert.equal(entry.root.isEnabled(),true);
  viewer=a;const owner={};runtime.beginActivityActors(owner,["TOM_"]);runtime.updateEntry(entry,0);
  assert.equal(entry.root.isEnabled(),true);runtime.endActivityActors(owner);runtime.updateEntry(entry,0);
  assert.equal(entry.root.isEnabled(),false);
});

test("script preparation preserves the resident's active authored variant", async t => {
  const network = new Map([["ONE", {
    worldId: "dobuita", x: 0, y: 0, z: 0, yaw: 0, modelOverrideCode: "ONE_L",
  }]]);
  const { runtime, built } = await activityStreamingHarness(t, { network });
  await runtime.prepareActivityActors(["ONE"]);
  assert.deepEqual(built.map(model => model.modelCode), ["ONE_L"]);
  const owner = {};
  assert.equal(runtime.beginActivityActors(owner, ["ONE"])[0].model, built[0]);
  runtime.endActivityActors(owner);
  assert.equal(built[0].root.isEnabled(), true);
});

test("cancelled preparation does not poison a shared model request or its retry", async t => {
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const { runtime, built } = await activityStreamingHarness(t, { beforeBuild: async () => {
    started.resolve();
    await gate.promise;
  } });
  const controller = new AbortController();
  const cancelled = runtime.prepareActivityActors(["ONE"], { signal: controller.signal });
  await started.promise;
  const concurrent = runtime.prepareActivityActors(["ONE"]);
  controller.abort();
  gate.resolve();
  await assert.rejects(cancelled, { name: "AbortError" });
  assert.equal(await concurrent, true);
  assert.equal(built.length, 1);
  assert.equal(built[0].root.isEnabled(), false);
  assert.equal(runtime.activityActorOwners.size, 0);
  assert.equal(await runtime.prepareActivityActors(["ONE"]), true);
});

test("changing worlds disposes a late script-prepared body", async t => {
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const { runtime, built } = await activityStreamingHarness(t, { beforeBuild: async () => {
    started.resolve();
    await gate.promise;
  } });
  const pending = runtime.prepareActivityActors(["ONE"]);
  await started.promise;
  runtime.clear();
  gate.resolve();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(built[0].root.isDisposed(), true);
  assert.deepEqual(runtime.entries, []);
  assert.equal(runtime.activityActorOwners.size, 0);
});

test("script model failures and invalid selections remain explicit and retryable", async t => {
  let fail = true;
  const { runtime, built } = await activityStreamingHarness(t, { beforeBuild: () => {
    if (fail) throw new Error("test model failed");
  } });
  await assert.rejects(runtime.prepareActivityActors(["ONE"]), /test model failed/);
  assert.equal(runtime.entries[0].pendingModels.size, 0);
  assert.equal(runtime.activityActorOwners.size, 0);
  fail = false;
  await runtime.prepareActivityActors(["ONE"]);
  assert.equal(built.length, 1);
  await assert.rejects(runtime.prepareActivityActors(["MISSING"]), /not unique/);
  await assert.rejects(runtime.prepareActivityActors(["ONE", "one"]), /unique list/);
});

test("scheduled model streaming follows current presence and never shows the wrong variant", async t => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const network = new Map();
  const built = [];
  const runtime = new ScheduledActorRuntime({
    scene, state: {currentMeshes: []}, getActiveWorldId: () => "dobuita",
    networkState: {configure() {}, stateFor: id => network.get(id)},
  });
  t.mock.method(runtime, "prefetchModel", async () => {});
  t.mock.method(runtime, "loadModel", async (definition, model) => {
    built.push(model.modelCode);
    const root = new BABYLON.TransformNode(model.modelCode, scene);
    root.metadata = {scheduledActorGroundOffset: 0};
    root.setEnabled(false);
    runtime.state.currentMeshes.push(root);
    const renderRoot = new BABYLON.TransformNode(`${model.modelCode}_body`, scene);
    renderRoot.parent = root;
    return {...model, root, renderRoot, standingRenderPosition: renderRoot.position.clone()};
  });
  const resident = {actorCode: "ONE", authoritative: true, position: [8, 0, 9],
    modelCode: "ONE_M", modelOverrides: [{modelCode: "ONE_L"}]};
  const scripted = {actorCode: "TWO", activityOnly: true, modelCode: "TWO_M"};
  try {
    await runtime.load([resident, scripted], null, "dobuita");
    assert.deepEqual(built, ["TWO_M"], "absent residents must not load even if they carry a source position");
    const entry = runtime.entries.find(row => row.definition === resident);
    network.set("ONE", {worldId: "dobuita", x: 1, y: 0, z: 2, yaw: 0, modelOverrideCode: "ONE_L"});
    runtime.update(0);
    const loading = entry.pendingModels.get("ONE_L");
    assert.ok(loading);
    runtime.update(0);
    assert.equal(entry.pendingModels.get("ONE_L"), loading);
    await loading; runtime.update(0);
    assert.deepEqual(built, ["TWO_M", "ONE_L"]);
    assert.equal(entry.root.isEnabled(), true);
    assert.equal(entry.root.position.x, 1);
    network.get("ONE").modelOverrideCode = null;
    runtime.update(0);
    assert.equal(entry.models.get("ONE_L").root.isEnabled(), false);
    await entry.pendingModels.get("ONE_M"); runtime.update(0);
    assert.equal(entry.root, entry.models.get("ONE_M").root);
    assert.equal(entry.root.isEnabled(), true);
    network.get("ONE").worldId = "yamanose";
    runtime.update(0);
    assert.equal(entry.root.isEnabled(), false);
  } finally { runtime.clear(); scene.dispose(); engine.dispose(); }
});

test("clearing a world disposes a late actor instead of attaching it to the next scene", async t => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const runtime = new ScheduledActorRuntime({scene, state: {currentMeshes: []},
    getActiveWorldId: () => "dobuita"});
  const prefetched = [];
  t.mock.method(runtime, "prefetchModel", async (_definition, code) => { prefetched.push(code); });
  let finish;
  let started;
  const loadingStarted = new Promise(resolve => { started = resolve; });
  let lateRoot;
  t.mock.method(runtime, "loadModel", async (_definition, model) => {
    started();
    await new Promise(resolve => { finish = resolve; });
    lateRoot = new BABYLON.TransformNode("late", scene);
    runtime.state.currentMeshes.push(lateRoot);
    return {...model, root: lateRoot};
  });
  try {
    const loading = runtime.load([
      {actorCode: "ONE", modelCode: "ONE_M", activityOnly: true},
      {actorCode: "TWO", modelCode: "TWO_M", activityOnly: true},
    ], null, "dobuita");
    await loadingStarted;
    assert.deepEqual(prefetched, ["ONE_M", "TWO_M"], "downloads must start before the previous model finishes assembly");
    runtime.clear(); finish();
    await assert.rejects(loading, {name: "AbortError"});
    assert.equal(lateRoot.isDisposed(), true);
    assert.equal(runtime.state.currentMeshes.includes(lateRoot), false);
    assert.deepEqual(runtime.entries, []);
  } finally { scene.dispose(); engine.dispose(); }
});

test("scheduled FACE yaw points the model's local -Z toward the browser target", () => {
  assert.equal(
    scheduledActorFacingYaw([1, 0, 2], [1, 1.5, 6]),
    Math.PI,
  );
  assert.equal(
    scheduledActorFacingYaw([1, 0, 2], [4, 1.5, 2]),
    3 * Math.PI / 2,
  );
  assert.equal(
    scheduledActorFacingYaw([1, 0, 2], [1, 1.5, 2]),
    null,
  );
  for (const target of [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]]) {
    const yaw = scheduledActorFacingYaw([0, 0, 0], target);
    const forward = BABYLON.Vector3.TransformNormal(new BABYLON.Vector3(0, 0, -1), BABYLON.Matrix.RotationY(yaw));
    assert.ok(BABYLON.Vector3.Dot(forward, BABYLON.Vector3.FromArray(target)) > 0.999);
  }
});

test("scheduled actor objects resolve from the active world's source registry", () => {
  assert.equal(scheduledActorLocalObjectModel(
    {
      locationCode: "SO01",
      resolvedModel: "STALE_CAPTURE_MODEL.MT5",
    },
    "dobuita",
  ), "S3_D000_HOUS501G.MT5");
  assert.equal(scheduledActorLocalObjectModel(
    {
      locationCode: "ZZ99",
      resolvedModel: "DIRECT_EVIDENCE_MODEL.MT5",
    },
    "dobuita",
  ), "DIRECT_EVIDENCE_MODEL.MT5");
  assert.equal(scheduledActorLocalObjectModel(
    { locationCode: "ZZ99" },
    "dobuita",
  ), null);
  assert.equal(scheduledActorLocalObjectModel(
    {
      objectCode: "ITEM",
      locationCode: "ET00",
      placementMode: 1,
    },
    "mfsy",
  ), "S3_MA00_BAMA000G.MT5");
});

test("compact manifests provide local-object assets directly", () => {
  const definitions = [];
  Object.defineProperty(definitions, "localObjectModels", {
    value: Object.freeze([
      "S3_D000_HOUS501G.MT5",
      "S3_D000_KAIM400G.MT5",
    ]),
  });
  assert.deepEqual(
    scheduledActorLocalObjectModelRequirements(definitions, "dobuita"),
    [
      "S3_D000_HOUS501G.MT5",
      "S3_D000_KAIM400G.MT5",
    ],
  );
});

test("scheduled actor object requirements cover every authored attachment", () => {
  const definitions = [
    {
      actorCode: "ONE",
      journeys: [{
        operations: [
          {
            operation: 0x10,
            localTransform: {
              objectCode: "ITEM",
              locationCode: "SO01",
            },
          },
          {
            operation: 0x10,
            localTransform: {
              objectCode: "BAG1",
              locationCode: "BA04",
            },
          },
        ],
      }],
    },
    {
      actorCode: "TWO",
      journeys: [{
        operations: [{
          operation: 0x10,
          localTransform: {
            objectCode: "ITEM",
            locationCode: "SO01",
          },
        }],
      }],
    },
  ];
  assert.deepEqual(
    scheduledActorLocalObjectModelRequirements(
      definitions,
      "dobuita",
    ),
    [
      "S3_D000_HOUS501G.MT5",
      "S3_D000_KAIM400G.MT5",
    ],
  );
});

test("SHA_L correction applies only to its oversized bind pose", () => {
  assert.equal(scheduledActorModelScaleCorrection("SHA_L"), 0.1);
  assert.equal(
    scheduledActorModelScaleCorrection("SHA_L", { animated: true }),
    1,
  );
  assert.equal(scheduledActorModelScaleCorrection("FLI_L"), 1);
  assert.equal(
    scheduledActorModelScaleCorrection("FLI_L", { animated: true }),
    1,
  );
  assert.equal(scheduledActorModelScaleCorrection("FLM_L"), 1);
  assert.equal(scheduledActorModelScaleCorrection("RYO_M"), 1);
});

test("an installed SHA_L animation removes the bind-only correction", () => {
  let worldMatrixRefreshes = 0;
  const scaling = {
    x: 0.1,
    setAll(value) {
      this.x = value;
    },
  };
  const model = {
    modelCode: "SHA_L",
    root: {
      scaling,
      computeWorldMatrix(force) {
        assert.equal(force, true);
        worldMatrixRefreshes += 1;
      },
    },
  };
  assert.equal(applyScheduledActorAnimatedScale(model), true);
  assert.equal(scaling.x, 1);
  assert.equal(worldMatrixRefreshes, 1);
  assert.equal(applyScheduledActorAnimatedScale(model), false);
  assert.equal(worldMatrixRefreshes, 1);
});

test("scheduled actor debug identity uses its stable instance ID", () => {
  const root = {
    parent: null,
    metadata: {
      scheduledActor: "KISY",
      scheduledActorLabel: "Keiko Sato",
      scheduledActorInstanceId: "KISY:5bff6f360a6a",
    },
  };
  const mesh = { parent: root, metadata: {} };

  assert.deepEqual(scheduledActorDebugIdentity(mesh), {
    name: "Keiko Sato",
    id: "KISY:5bff6f360a6a",
  });
  assert.deepEqual(scheduledActorSelection(mesh), {
    name: "Keiko Sato",
    id: "KISY:5bff6f360a6a",
    actorCode: "KISY",
    root,
  });
  assert.equal(scheduledActorDebugIdentity({ parent: null }), null);
});

test("scheduled actor debug picking retries past an unrelated direct hit", () => {
  const actorRoot = {
    parent: null,
    metadata: {
      scheduledActorLabel: "Keiko Sato",
      scheduledActorInstanceId: "KISY:5bff6f360a6a",
    },
  };
  const actorMesh = {
    parent: actorRoot,
    metadata: { scheduledActorDebugSelectionProxy: true },
    isEnabled: () => true,
  };
  let predicateAcceptedActor = false;
  const scene = {
    multiPick(x, y, predicate, camera) {
      assert.equal(x, 320);
      assert.equal(y, 180);
      assert.equal(camera, "camera");
      predicateAcceptedActor = predicate(actorMesh);
      return [{ pickedMesh: actorMesh, distance: 1 }];
    },
  };

  assert.deepEqual(
    pickScheduledActorDebugIdentity(
      scene,
      "camera",
      320,
      180,
      { pickedMesh: { parent: null, metadata: {} } },
    ),
    {
      name: "Keiko Sato",
      id: "KISY:5bff6f360a6a",
    },
  );
  assert.equal(predicateAcceptedActor, true);
});

test("scheduled actor selection exposes its actor root for interaction", () => {
  const actorRoot = {
    parent: null,
    metadata: {
      scheduledActor: "HATO",
      scheduledActorLabel: "Yoshifumi Hato",
      scheduledActorInstanceId: "HATO:example",
    },
  };
  const actorMesh = {
    parent: actorRoot,
    metadata: { scheduledActorDebugSelectionProxy: true },
  };
  const selection = pickScheduledActorSelection(
    {
      multiPick() {
        return [{ pickedMesh: actorMesh, distance: 1 }];
      },
    },
    "camera",
    10,
    20,
  );

  assert.equal(selection.actorCode, "HATO");
  assert.equal(selection.root, actorRoot);
});

test("NPC proxy fallback cannot steal a direct world interaction",()=>{
  for(const key of ["interactiveInspectable","interactiveDrawer","interactiveVendingMachine","interactiveMapTransition"]){
    let repicks=0;const root={metadata:{[key]:{}},parent:null};
    const result=pickScheduledActorSelection({pick(){repicks++;throw Error("proxy stole the object");}},null,10,20,{hit:true,pickedMesh:{parent:root}});
    assert.equal(result,null);assert.equal(repicks,0);
  }
});

test("an opaque foreground surface blocks an NPC proxy without blocking transparent cutouts",()=>{
  const actorRoot={metadata:{scheduledActor:"ITOI",scheduledActorInstanceId:"ITOI:example"},parent:null};
  const proxy={parent:actorRoot,metadata:{scheduledActorDebugSelectionProxy:true},isEnabled:()=>true};
  const scene={multiPick:()=>[{pickedMesh:proxy,distance:1.1}]};
  const material={alpha:1,needAlphaTesting:()=>false,needAlphaBlending:()=>false};
  const wall={parent:null,metadata:{},isVisible:true,visibility:1,isEnabled:()=>true,material};
  const pick={hit:true,distance:.6,pickedMesh:wall};
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick),null);
  assert.equal(pickScheduledActorSelection(scene,null,10,20,{...pick,distance:2}).actorCode,"ITOI");
  material.needAlphaTesting=()=>true;
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick).actorCode,"ITOI");
  material.needAlphaTesting=()=>false;material.needAlphaBlending=()=>true;
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick).actorCode,"ITOI");
  material.needAlphaBlending=()=>false;wall.isVisible=false;
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick).actorCode,"ITOI");
  wall.isVisible=true;material.alpha=.5;
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick).actorCode,"ITOI");
});

test("retained cutout textures block only when both possible sampled neighborhoods are opaque",()=>{
  const root={metadata:{scheduledActor:"ITOI",scheduledActorInstanceId:"ITOI:example"},parent:null};
  const proxy={parent:root,metadata:{scheduledActorDebugSelectionProxy:true},isEnabled:()=>true};
  const scene={multiPick:()=>[{pickedMesh:proxy,distance:2}]};
  const pixels=new Uint8Array(8*8*4).fill(255);
  const texture={hasAlpha:true,coordinatesIndex:0,level:1,uOffset:0,vOffset:0,uScale:1,vScale:1,uAng:0,vAng:0,wAng:0,
    getSize:()=>({width:8,height:8}),getInternalTexture:()=>({_bufferView:pixels})};
  const material={alpha:1,diffuseTexture:texture,getClassName:()=>"StandardMaterial",needAlphaTesting:()=>false,needAlphaBlending:()=>true};
  const wall={parent:null,metadata:{},isVisible:true,visibility:1,isEnabled:()=>true,material};
  const pick={hit:true,distance:1,pickedMesh:wall,getTextureCoordinates:()=>({x:.5,y:.5})};
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick),null);
  pixels[(4*8+4)*4+3]=0;
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick).actorCode,"ITOI");
  pixels[(4*8+4)*4+3]=255;texture.uOffset=.1;
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick).actorCode,"ITOI");
  texture.uOffset=0;pick.getTextureCoordinates=()=>({x:0,y:.5});
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick).actorCode,"ITOI");
  pick.getTextureCoordinates=()=>({x:.5,y:.5});pick.faceId=0;
  const colors=new Float32Array([1,1,1,1,1,1,1,1,1,1,1,1]);
  wall.hasVertexAlpha=true;wall.useVertexColors=true;wall.getTotalVertices=()=>3;
  wall.getIndices=()=>[0,1,2];wall.getVerticesData=()=>colors;
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick),null);
  colors[7]=.5;
  assert.equal(pickScheduledActorSelection(scene,null,10,20,pick).actorCode,"ITOI");
});

test("overlapping NPC boxes resolve against the rendered skeletal pose without rewriting geometry", () => {
  const engine = new BABYLON.NullEngine({renderWidth:512,renderHeight:512});
  const scene = new BABYLON.Scene(engine);
  const camera = new BABYLON.FreeCamera("camera",new BABYLON.Vector3(0,0,-10),scene);
  camera.setTarget(BABYLON.Vector3.Zero());
  const actor = (code,z) => {
    const root = new BABYLON.TransformNode(code,scene);
    root.position.z=z;root.metadata={scheduledActor:code,scheduledActorInstanceId:code};
    const proxy=BABYLON.MeshBuilder.CreateBox(`${code}-proxy`,{width:8,height:3,depth:1},scene);
    proxy.parent=root;proxy.isVisible=false;proxy.isPickable=false;
    proxy.metadata={...root.metadata,scheduledActorDebugSelectionProxy:true};
    const body=BABYLON.MeshBuilder.CreateBox(`${code}-body`,{size:1},scene);
    body.parent=root;body.isPickable=false;
    return {root,body,proxy};
  };
  try {
    const front=actor("RNKT",0),back=actor("UNO_",2);
    front.body.position.x=3; // Her generous box overlaps Tao, her body does not.
    const positions=Array.from(back.body.getVerticesData("position"));
    for(let i=1;i<positions.length;i+=3)positions[i]+=4; // Bind pose is not on the ray.
    back.body.setVerticesData("position",positions);
    const skeleton=new BABYLON.Skeleton("test","test",scene);
    const bone=new BABYLON.Bone("root",skeleton,null,BABYLON.Matrix.Identity());
    back.body.skeleton=skeleton;back.body.numBoneInfluencers=1;
    const weights=new Float32Array(back.body.getTotalVertices()*4);
    for(let i=0;i<weights.length;i+=4)weights[i]=1;
    back.body.setVerticesData("matricesIndices",new Float32Array(weights.length));
    back.body.setVerticesData("matricesWeights",weights);
    bone.setPosition(new BABYLON.Vector3(0,-4,0));
    scene.render();
    assert.ok(scheduledActorSelection(front.proxy).root === front.root,"copied identity on a proxy must retain the real actor root");
    assert.equal(pickScheduledActorSelection(scene,camera,256,256)?.actorCode,"UNO_");
    assert.equal(pickScheduledActorSelection(scene,camera,256,256,{pickedMesh:front.proxy})?.actorCode,"UNO_","a direct helper-box hit must not bypass pose resolution");
    assert.deepEqual(Array.from(back.body.getVerticesData("position")),positions,"picking must not bake or rewrite the GPU bind vertices");
    front.body.position.x=0;front.body.computeWorldMatrix(true);
    assert.equal(pickScheduledActorSelection(scene,camera,256,256)?.actorCode,"RNKT","nearest actual body wins");
    bone.setPosition(new BABYLON.Vector3(0,-4,-5));skeleton.prepare(true);
    assert.equal(pickScheduledActorSelection(scene,camera,256,256)?.actorCode,"UNO_","later bone poses must replace the previous picking pose");
    bone.setPosition(new BABYLON.Vector3(0,-4,0));skeleton.prepare(true);
    front.root.setEnabled(false);
    assert.equal(pickScheduledActorSelection(scene,camera,256,256)?.actorCode,"UNO_","disabled actors cannot intercept clicks");
  } finally {scene.dispose();engine.dispose();}
});

test("scheduled actor debug boxes follow animated rig bounds", () => {
  const proxy = {
    position: BABYLON.Vector3.Zero(),
    scaling: BABYLON.Vector3.One(),
  };
  assert.equal(updateScheduledActorDebugSelectionProxy(
    proxy,
    {
      minimum: [-0.3, 1.1, -0.2],
      maximum: [0.3, 2.9, 0.2],
    },
    1,
  ), true);
  assert.deepEqual(proxy.position.asArray(), [0, 2, 0]);
  assert.ok(Math.abs(proxy.scaling.x - 0.6) < 1e-9);
  assert.ok(Math.abs(proxy.scaling.y - 1.8) < 1e-9);
  assert.ok(Math.abs(proxy.scaling.z - 0.45) < 1e-9);
});

test("scheduled actor grounding places visible geometry above authored ground", () => {
  const visibleMesh = {
    isEnabled: () => true,
    getTotalVertices: () => 12,
    computeWorldMatrix() {},
    refreshBoundingInfo() {},
    getBoundingInfo: () => ({
      boundingBox: { minimumWorld: { y: -1.06 } },
    }),
  };
  const hiddenMesh = {
    ...visibleMesh,
    isEnabled: () => false,
    getBoundingInfo: () => ({
      boundingBox: { minimumWorld: { y: -100 } },
    }),
  };
  const root = {
    isEnabled: () => true,
    getTotalVertices: () => 0,
    getDescendants: () => [visibleMesh, hiddenMesh],
  };

  assert.ok(
    Math.abs(scheduledActorGroundOffset(root) - 1.063) < 1e-9,
  );
});

test("scheduled actor turns interpolate along the shortest angular path", () => {
  const current = BABYLON.Tools.ToRadians(179);
  const target = BABYLON.Tools.ToRadians(-179);
  const result = scheduledActorInterpolatedYaw(current, target, 1 / 60);

  assert.ok(result > current);
  assert.ok(result - current < BABYLON.Tools.ToRadians(2));
  assert.equal(scheduledActorInterpolatedYaw(current, target, 0), current);
});

test("scheduled actor turn continuity rejects schedule teleports", () => {
  assert.equal(
    scheduledActorTurnIsContinuous([1, 0, 1], [1.1, 0, 1.2], 1 / 60),
    true,
  );
  assert.equal(
    scheduledActorTurnIsContinuous([1, 0, 1], [20, 0, 20], 1 / 60),
    false,
  );
});

test("scheduled actor secondary objects come from authored route codes", () => {
  assert.deepEqual(scheduledActorSecondaryObjectDefinition({
    secondaryObject: {
      objectCode: "BIKE",
      kind: "static-attachment",
      model: "S3_D000_BIK02BKG.MT5",
    },
  }), {
    objectCode: "BIKE",
    kind: "static-attachment",
    model: "S3_D000_BIK02BKG.MT5",
  });
  assert.equal(scheduledActorSecondaryObjectCode({
    journeys: [{
      operations: [{
        operation: 0x1c,
        secondaryObjectCode: "FK02",
      }],
    }],
  }), "FK02");
  assert.equal(scheduledActorSecondaryObjectCode({
    journeys: [{
      operations: [{
        operation: 1,
        secondaryObjectCode: "FK02",
      }],
    }],
  }), null);
  assert.deepEqual(scheduledActorSecondaryObjectDefinition({
    journeys: [{
      operations: [{
        operation: 0x24,
        secondaryObjectCode: "BIKE",
        enabled: true,
      }],
    }],
  }), {
    objectCode: "BIKE",
    kind: "static-attachment",
    model: "S3_D000_BIK02BKG.MT5",
  });
});

test("scheduled forklift seat offset follows its unrotated model frame", () => {
  const offset = scheduledForkliftDriverHorizontalOffset();
  assert.ok(Math.abs(offset.x) < 1e-12);
  assert.ok(Math.abs(offset.y) < 1e-12);
  assert.equal(offset.z, 0.45);
});

test("scheduled actor animation skips offscreen and occluded models", () => {
  const mesh = {
    isEnabled: () => true,
    isVisible: true,
    visibility: 1,
    isInFrustum: () => false,
  };
  const model = {
    renderMeshes: [mesh],
    occlusionMesh: { isOccluded: false },
  };
  assert.equal(scheduledActorModelShouldAnimate(model, [{}]), false);

  mesh.isInFrustum = () => true;
  assert.equal(scheduledActorModelShouldAnimate(model, [{}]), true);

  model.occlusionMesh.isOccluded = true;
  assert.equal(scheduledActorModelShouldAnimate(model, [{}]), false);
});

test("NPC pose cadence keeps visible elapsed time and immediately recovers from ownership and visibility changes", () => {
  const model = {}, entry = {};
  const frame = {model, motionKey: "walk", visible: true, distanceSquared: 40 ** 2, deltaSeconds: 1 / 60};
  const step = options => scheduledActorPresentationStep(entry, {...frame, ...options});
  assert.equal(step(), 1 / 60, "first far pose is immediate");
  assert.equal(step(), null);
  assert.equal(step(), null);
  assert.equal(step(), null);
  assert.ok(Math.abs(step() - 4 / 60) < 1e-9, "secondary motion receives accumulated time");
  assert.equal(step({visible: false, deltaSeconds: 10}), null);
  assert.equal(step(), 1 / 60, "no hidden-time catch-up");
  assert.equal(step({motionKey: "idle"}), 1 / 60);
  assert.equal(step({model: {}}), 1 / 60, "a new body is immediately posed");
  assert.equal(step(), 1 / 60);
  assert.equal(step(), null);
  assert.equal(step({fullRate: true}), 2 / 60, "dialogue consumes the short pending interval immediately");
  assert.equal(step({fullRate: true}), 1 / 60);
  assert.equal(step({distanceSquared: 3 ** 2}), 1 / 60, "approaching actors regain full cadence");
});

test("NPC distance cadence does not drift at uneven frame rates or discard visible secondary time", () => {
  for (const distanceSquared of [4 ** 2, 20 ** 2, 40 ** 2]) {
    const entry = {}, model = {};
    let elapsed = 0, sampled = 0, count = 0;
    for (let i = 0; i < 120; i++) {
      const deltaSeconds = i % 2 ? 1 / 100 : 1 / 50;
      elapsed += deltaSeconds;
      const seconds = scheduledActorPresentationStep(entry, {
        model, motionKey: "walk", visible: true, deltaSeconds, distanceSquared,
      });
      if (seconds !== null) { sampled += seconds; count++; }
    }
    assert.ok(Math.abs(sampled + entry.presentationClock.sincePose - elapsed) < 1e-9);
    const expected = distanceSquared < 12 ** 2 ? 120 : distanceSquared < 28 ** 2 ? 54 : 27;
    assert.ok(Math.abs(count - expected) <= 1, `unexpected sample count ${count} at ${distanceSquared}`);
  }
});

test("distant NPCs keep current network movement and animation time between pose samples", t => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  t.after(() => { scene.dispose(); engine.dispose(); });
  const root = new BABYLON.TransformNode("actor", scene);
  root.metadata = {scheduledActorGroundOffset: 0};
  const renderRoot = new BABYLON.TransformNode("body", scene);
  renderRoot.parent = root;
  const model = {root, renderRoot, standingRenderPosition: renderRoot.position.clone()};
  let snapshot = {worldId: "dobuita", x: 40, y: 0, z: 0, yaw: 0, mode: "idle"};
  const samples = [];
  const runtime = new ScheduledActorRuntime({
    scene, state: {currentMeshes: [root]}, getActiveWorldId: () => "dobuita",
    networkState: {stateFor: () => snapshot},
    motionRuntime: {apply: (_model, route, elapsed) => { samples.push({x: route.position[0], elapsed}); return false; }},
  });
  const entry = {
    definition: {actorCode: "ONE", authoritative: true}, root, defaultModel: model,
    models: new Map([[null, model]]), modelRoots: new Map([[null, root]]),
  };
  runtime.entries = [entry];
  const frame = () => runtime.updateEntry(entry, 1 / 60, null, BABYLON.Vector3.Zero());
  for (let i = 0; i < 5; i++) {
    snapshot.x = 40 + i;
    frame();
    assert.equal(root.position.x, snapshot.x, "placement updates even without a pose sample");
  }
  assert.equal(samples.length, 2);
  assert.deepEqual(samples.map(s => s.x), [40, 44]);
  assert.ok(Math.abs(samples[1].elapsed - 4 / 60) < 1e-9);
  runtime.setDialogueFacingTarget("ONE", [44, 0, 10], {activate: true});
  frame(); frame();
  assert.equal(samples.length, 4, "dialogue actors remain full rate at any distance");
  runtime.clearDialogueFacingTarget("ONE");
  snapshot.worldId = "elsewhere";
  frame();
  assert.equal(root.isEnabled(), false);
  snapshot.worldId = "dobuita";
  frame();
  assert.equal(samples.length, 5, "returning resident is immediately posed");
  entry.activityPresentation = {};
  frame();
  assert.equal(samples.length, 5, "cutscene owner is not updated by gameplay");
  entry.activityPresentation = null;
  frame();
  assert.equal(samples.length, 6, "return from a cutscene immediately refreshes the gameplay pose");
});

test("authored dialogue owns the source idle and releases work props without changing the schedule", t => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  t.after(() => { scene.dispose(); engine.dispose(); });
  const root = new BABYLON.TransformNode("actor", scene);
  root.metadata = { scheduledActorGroundOffset: 0 };
  const renderRoot = new BABYLON.TransformNode("body", scene);
  renderRoot.parent = root;
  const model = { root, renderRoot, standingRenderPosition: renderRoot.position.clone() };
  const snapshot = { worldId: "dtky", x: 2, y: 0, z: 3, yaw: 0, mode: "idle",
    operation: 0x1a, motionStateId: 33080, visual: { actionControllerId: 33080 } };
  const samples = [], props = [];
  const runtime = new ScheduledActorRuntime({
    scene, state: { currentMeshes: [root] }, getActiveWorldId: () => "dtky",
    networkState: { stateFor: () => snapshot },
    motionRuntime: { apply: (_model, state) => { samples.push(state); return false; } },
  });
  const entry = {
    definition: { actorCode: "MADA", authoritative: true, nativeDefaultMotionStateId: 33091 },
    root, defaultModel: model, models: new Map([[null, model]]), modelRoots: new Map([[null, root]]),
  };
  runtime.entries = [entry];
  runtime.updateLocalObjects = () => props.push("schedule");
  runtime.releaseLocalObjects = () => props.push("release");
  const frame = () => runtime.updateEntry(entry, 1 / 60);
  runtime.setDialogueFacingTarget("MADA", [4, 0, 5], { activate: true });
  const originalFacing = runtime.dialogueFacingState("MADA");
  frame();
  assert.equal(samples.at(-1).motionStateId, 33080, "native FACE alone retains work motion");
  assert.equal(props.at(-1), "schedule");
  runtime.setDialogueFacingTarget("MADA", [4, 0, 5], { activate: true, useDefaultIdle: true });
  frame();
  assert.equal(samples.at(-1).motionStateId, 33091);
  assert.equal(samples.at(-1).actionControllerId, 0, "a retained work layer must not override the idle");
  assert.equal(props.at(-1), "release");
  assert.deepEqual(root.position.asArray(), [2, 0, 3]);
  assert.equal(snapshot.motionStateId, 33080);
  assert.equal(snapshot.visual.actionControllerId, 33080);
  snapshot.mode = "walking";
  snapshot.operation = 1;
  frame();
  assert.equal(samples.at(-1).moving, true, "standing dialogue must not make a moving resident slide");
  assert.equal(samples.at(-1).actionControllerId, 33080);
  assert.equal(props.at(-1), "schedule");
  snapshot.mode = "idle";
  snapshot.operation = 0x1a;
  runtime.restoreDialogueFacingState("MADA", originalFacing);
  frame();
  assert.equal(samples.at(-1).motionStateId, 33080);
  assert.equal(props.at(-1), "schedule");
  runtime.clearDialogueFacingTarget("MADA");
  frame();
  assert.equal(samples.at(-1).motionStateId, 33080);
  entry.definition.nativeDefaultMotionStateId = 0;
  assert.throws(() => runtime.setDialogueFacingTarget("MADA", [4, 0, 5],
    { activate: true, useDefaultIdle: true }), /No original default idle/);
  assert.equal(runtime.dialogueFacingState("MADA"), null);
});

test("NPC root translation stays with the retained pose between animation samples", t => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  t.after(() => { scene.dispose(); engine.dispose(); });
  const root = new BABYLON.TransformNode("actor", scene);
  root.metadata = {scheduledActorGroundOffset: 0};
  const renderRoot = new BABYLON.TransformNode("body", scene);
  renderRoot.parent = root;
  const model = {
    root, renderRoot, standingRenderPosition: renderRoot.position.clone(),
    characterAssetFormat: "MT7", animatedScale: 1,
  };
  let lastPose;
  let poseCount = 0;
  const snapshot = {worldId: "s2we00", x: 0, y: 0, z: 0, yaw: 0, mode: "idle"};
  const runtime = new ScheduledActorRuntime({
    scene, state: {currentMeshes: [root]}, getActiveWorldId: () => "s2we00",
    networkState: {stateFor: () => snapshot},
    motionRuntime: {apply: (_model, _route, elapsed) => {
      // S2's native motion owns render-root translation as well as bone poses.
      lastPose = new BABYLON.Vector3(0.1, -0.08 + elapsed * 0.01, 0.2);
      renderRoot.position.copyFrom(lastPose);
      poseCount++;
      return true;
    }},
  });
  const entry = {
    definition: {actorCode: "ONE", authoritative: true}, root, defaultModel: model,
    models: new Map([[null, model]]), modelRoots: new Map([[null, root]]),
  };
  runtime.entries = [entry];
  for (const [distance, expectedPoses] of [[1, 9], [20, 5], [40, 3]]) {
    entry.presentationClock = null;
    poseCount = 0;
    const camera = new BABYLON.Vector3(distance, 0, 0);
    for (let frame = 0; frame < 9; frame++) {
      snapshot.z += 0.01;
      runtime.updateEntry(entry, 1 / 60, null, camera);
      assert.deepEqual(renderRoot.position.asArray(), lastPose.asArray(),
        `distance ${distance}, frame ${frame}: keep the whole pose, including its root`);
      assert.equal(root.position.z, snapshot.z, "route movement still advances every frame");
    }
    assert.equal(poseCount, expectedPoses);
  }
});

test("scheduled actor visibility shares the actor-level frustum proxy", () => {
  const model = {
    renderMeshes: [{
      isEnabled: () => true,
      isVisible: true,
      visibility: 1,
      isInFrustum: () => true,
    }],
    occlusionMesh: {
      isEnabled: () => true,
      isInFrustum: () => false,
    },
  };
  assert.equal(scheduledActorModelIsInFrustum(model, [{}]), false);
  model.occlusionMesh.isInFrustum = () => true;
  assert.equal(scheduledActorModelIsInFrustum(model, [{}]), true);
});

test("scheduled actor animation uses its one actor-level culling proxy", () => {
  let bodyChecks = 0;
  const model = {
    renderMeshes: [{
      isEnabled: () => true,
      isVisible: true,
      visibility: 1,
      isInFrustum: () => {
        bodyChecks += 1;
        return true;
      },
    }],
    occlusionMesh: {
      isEnabled: () => true,
      isInFrustum: () => false,
      isOccluded: false,
    },
  };
  assert.equal(scheduledActorModelShouldAnimate(model, [{}]), false);
  assert.equal(bodyChecks, 0);
  model.occlusionMesh.isInFrustum = () => true;
  assert.equal(scheduledActorModelShouldAnimate(model, [{}]), true);
  assert.equal(bodyChecks, 0);
});

test("scheduled actor occlusion disables only the character render root", () => {
  const enabledStates = [];
  const renderRoot = {
    setEnabled(enabled) {
      enabledStates.push(enabled);
    },
  };
  const occlusionMesh = {
    isEnabled: () => true,
    isOccluded: false,
  };
  const model = { renderRoot, occlusionMesh };

  assert.equal(scheduledActorModelIsOccluded(model), false);
  assert.equal(setScheduledActorOcclusionCulled(model, false), false);

  occlusionMesh.isOccluded = true;
  assert.equal(scheduledActorModelIsOccluded(model), true);
  assert.equal(setScheduledActorOcclusionCulled(model, true), true);
  assert.deepEqual(enabledStates, [false]);

  // Stable query results must not dirty the render hierarchy every frame.
  assert.equal(setScheduledActorOcclusionCulled(model, true), false);
  assert.deepEqual(enabledStates, [false]);

  occlusionMesh.isOccluded = false;
  assert.equal(setScheduledActorOcclusionCulled(model, false), true);
  assert.deepEqual(enabledStates, [false, true]);
  assert.equal(occlusionMesh.isEnabled(), true);
});

test("inactive occlusion proxies cannot hide scheduled actor models", () => {
  const model = {
    occlusionMesh: {
      isEnabled: () => false,
      // Babylon can retain the previous query result after the actor's
      // placement root is disabled.
      isOccluded: true,
    },
  };
  assert.equal(scheduledActorModelIsOccluded(model), false);
});

test("NPC visibility materials survive partial cancellation and renew after repeated travel", t => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  t.after(() => { scene.dispose(); engine.dispose(); });
  const actor = name => {
    const root = new BABYLON.TransformNode(name, scene);
    const body = BABYLON.MeshBuilder.CreateBox(`${name}_body`, {}, scene);
    body.parent = root;
    const proxy = createScheduledActorOcclusionProxy(scene, root, body, 1);
    return { root, proxy };
  };
  let previousMaterial;
  for (let visit = 0; visit < 3; visit++) {
    const resident = actor(`resident_${visit}`);
    const cancelled = actor(`cancelled_${visit}`);
    const material = resident.proxy.material;
    assert.equal(cancelled.proxy.material, material, "live actors share query state");
    assert.notEqual(material, previousMaterial, "travel must not reuse a disposed query material");
    assert.ok(scene.materials.includes(material));
    assert.equal(material.disableColorWrite, true);
    assert.equal(material.disableDepthWrite, true);
    assert.equal(material.backFaceCulling, false);

    resident.root.setEnabled(false);
    clearWorldSceneAssets({ currentMeshes: [cancelled.root] });
    assert.ok(scene.materials.includes(material), "partial cancellation preserves even hidden residents");
    assert.equal(resident.proxy.material, material);
    const newcomer = actor(`newcomer_${visit}`);
    assert.equal(newcomer.proxy.material, material);

    clearWorldSceneAssets({ currentMeshes: [resident.root, newcomer.root] });
    assert.equal(scene.materials.includes(material), false);
    assert.equal(scene.meshes.length, 0);
    previousMaterial = material;
  }
});

test("scheduled actors fade while between the player and camera", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  const proxy = BABYLON.MeshBuilder.CreateBox("npc_occlusion", {
    width: 0.75,
    height: 2,
    depth: 0.5,
  }, scene);
  proxy.position.set(0, 0, 2);
  proxy.computeWorldMatrix(true);
  const opaqueMaterial = new BABYLON.StandardMaterial("opaque", scene);
  const cutoutMaterial = new BABYLON.StandardMaterial("cutout", scene);
  cutoutMaterial.transparencyMode =
    BABYLON.StandardMaterial.MATERIAL_ALPHATEST;
  const opaqueMesh = BABYLON.MeshBuilder.CreateBox("opaque_piece", {}, scene);
  const cutoutMesh = BABYLON.MeshBuilder.CreateBox("cutout_piece", {}, scene);
  opaqueMesh.material = opaqueMaterial;
  cutoutMesh.material = cutoutMaterial;
  cutoutMesh._mt5AlphaToCoverage = true;
  const renderMeshes = [opaqueMesh, cutoutMesh];
  const model = { occlusionMesh: proxy, renderMeshes };

  assert.equal(scheduledActorModelBlocksCamera(
    model,
    BABYLON.Vector3.Zero(),
    new BABYLON.Vector3(0, 0, 5),
  ), false);
  assert.equal(scheduledActorModelBlocksCamera(
    model,
    BABYLON.Vector3.Zero(),
    new BABYLON.Vector3(0, 0, 4),
  ), true);
  assert.equal(scheduledActorModelBlocksCamera(
    model,
    BABYLON.Vector3.Zero(),
    new BABYLON.Vector3(4, 0, 0),
  ), false);

  setScheduledActorCameraFade(model, true);
  assert.notEqual(opaqueMesh.material, opaqueMaterial);
  assert.equal(opaqueMesh.material.alpha, 0.5);
  assert.equal(
    opaqueMesh.material.transparencyMode,
    BABYLON.StandardMaterial.MATERIAL_ALPHABLEND,
  );
  assert.equal(
    cutoutMesh.material.transparencyMode,
    BABYLON.StandardMaterial.MATERIAL_ALPHATESTANDBLEND,
  );
  assert.equal(cutoutMesh._mt5DisableAlphaToCoverage, true);
  setScheduledActorCameraFade(model, false);
  assert.equal(opaqueMesh.material, opaqueMaterial);
  assert.equal(cutoutMesh.material, cutoutMaterial);
  assert.equal(cutoutMesh._mt5DisableAlphaToCoverage, undefined);

  scene.dispose();
  engine.dispose();
});

test("scheduled actors restore materials for cutscenes and resume camera fading afterward", () => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  try {
    const camera = new BABYLON.FreeCamera(
      "cutscene_camera",
      new BABYLON.Vector3(0, 0, 4),
      scene,
    );
    scene.activeCamera = camera;
    const material = new BABYLON.StandardMaterial("actor", scene);
    const mesh = BABYLON.MeshBuilder.CreateBox("actor_mesh", {}, scene);
    mesh.material = material;
    const proxy = BABYLON.MeshBuilder.CreateBox("occlusion", {
      width: 0.75, height: 2, depth: 0.5,
    }, scene);
    proxy.position.z = 2;
    proxy.computeWorldMatrix(true);
    const model = { renderMeshes: [mesh], occlusionMesh: proxy };
    let cutsceneActive = false;

    const runtime = new ScheduledActorRuntime({
      scene,
      state: { currentMeshes: [] },
      fetchArrayBuffer: async () => null,
      bundledCharacterAsset() {},
      bundledCharacterModels: {},
      bundledCharacterTextures: {},
      suppressDetachedCharacterVariants() {},
      getActiveWorldId: () => "yamanose",
      getCameraOcclusionTarget: () => BABYLON.Vector3.Zero(),
      getCameraFadeEnabled: () => !cutsceneActive,
    });
    runtime.entries = [{ defaultModel: model, models: new Map() }];
    runtime.updateEntry = () => {};
    camera.computeWorldMatrix(true);
    runtime.update(0);
    assert.notEqual(mesh.material, material);
    assert.equal(mesh.material.alpha, 0.5);
    cutsceneActive = true;
    runtime.update(0);

    assert.equal(mesh.material, material);
    assert.equal(model.cameraFadeState, null);
    cutsceneActive = false;
    runtime.update(0);
    assert.notEqual(mesh.material, material);
    assert.equal(mesh.material.alpha, 0.5);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test("scheduled forklift keeps the authored actor root and faces its route", () => {
  const runtime = new ScheduledActorRuntime({
    scene: null,
    state: { currentMeshes: [] },
    fetchArrayBuffer: async () => null,
    bundledCharacterAsset() {},
    bundledCharacterModels: {},
    bundledCharacterTextures: {},
    suppressDetachedCharacterVariants() {},
    getGameDate: () => new Date("1986-06-09T16:20:00Z"),
    getServerWorldState: () => null,
    getActiveWorldId: () => "mfsy",
  });
  const standingPosition = new BABYLON.Vector3(4, 5, 6);
  const renderRoot = {
    position: standingPosition.clone(),
  };
  const secondaryRoot = {
    parent: null,
    position: BABYLON.Vector3.Zero(),
    rotation: BABYLON.Vector3.Zero(),
    rotationQuaternion: null,
    enabled: false,
    setEnabled(enabled) {
      this.enabled = enabled;
    },
  };
  const secondary = {
    kind: "forklift",
    root: secondaryRoot,
    state: {
      wheelRoll: 0,
      steeringAngle: 0,
    },
    rig: { apply() {} },
    previousPosition: null,
    previousYaw: null,
  };
  const actorRoot = { metadata: {} };
  const model = {
    renderRoot,
    standingRenderPosition: standingPosition,
  };
  const active = runtime.updateSecondaryObject(
    {
      secondaryObject: secondary,
      models: new Map([["SGF_L", model]]),
    },
    actorRoot,
    model,
    {
      secondaryObjectCode: "FK02",
      position: [1, 0, 2],
      rootYaw: 0.5,
    },
  );

  assert.equal(active, true);
  assert.equal(secondaryRoot.enabled, true);
  assert.equal(secondaryRoot.parent, actorRoot);
  assert.deepEqual(secondaryRoot.rotation.asArray(), [0, 0, 0]);
  assert.deepEqual(renderRoot.position.asArray(), [4, 5, 6.45]);

  const otherModel = {
    renderRoot: {position: new BABYLON.Vector3(7, 8, 9)},
    standingRenderPosition: new BABYLON.Vector3(7, 8, 9),
  };
  const entry = {
    secondaryObject: secondary,
    models: new Map([["SGF_L", model], ["SGO_L", otherModel]]),
  };
  const route = {secondaryObjectCode: "FK02", position: [1, 0, 2], rootYaw: 0.5};
  runtime.updateSecondaryObject(entry, actorRoot, model, route);
  assert.deepEqual(renderRoot.position.asArray(), [4, 5, 6.45], "seat offset does not accumulate");
  runtime.updateSecondaryObject(entry, actorRoot, otherModel, route);
  assert.deepEqual(renderRoot.position.asArray(), [4, 5, 6], "model switch releases the former driver");
  assert.deepEqual(otherModel.renderRoot.position.asArray(), [7, 8, 9.45]);
  runtime.updateSecondaryObject(entry, actorRoot, otherModel, {});
  assert.deepEqual(otherModel.renderRoot.position.asArray(), [7, 8, 9], "dismount releases the seat translation");
  assert.equal(actorRoot.metadata.scheduledActorSecondaryObjectActive, false);
  otherModel.renderRoot.position.y = 8.25;
  runtime.updateSecondaryObject(entry, actorRoot, otherModel, {});
  assert.equal(otherModel.renderRoot.position.y, 8.25, "later pedestrian animation owns the root again");
});

test("scheduled bikes remain at their authored attachment transform", () => {
  const runtime = new ScheduledActorRuntime({
    scene: null,
    state: { currentMeshes: [] },
    fetchArrayBuffer: async () => null,
    bundledCharacterAsset() {},
    bundledCharacterModels: {},
    bundledCharacterTextures: {},
    suppressDetachedCharacterVariants() {},
    getGameDate: () => new Date("1986-06-09T16:20:00Z"),
    getServerWorldState: () => null,
    getActiveWorldId: () => "dobuita",
  });
  const secondaryRoot = {
    parent: {},
    position: BABYLON.Vector3.Zero(),
    rotation: BABYLON.Vector3.Zero(),
    rotationQuaternion: null,
    enabled: false,
    setEnabled(enabled) {
      this.enabled = enabled;
    },
  };
  const standingPosition = new BABYLON.Vector3(4, 5, 6);
  const model = {
    renderRoot: { position: standingPosition.clone() },
    standingRenderPosition: standingPosition,
  };
  const actorRoot = { metadata: {} };
  const active = runtime.updateSecondaryObject(
    {
      definition: {
        defaultArea: "D000",
        areaWorlds: { D000: "dobuita" },
      },
      secondaryObject: {
        kind: "static-attachment",
        objectCode: "BIKE",
        root: secondaryRoot,
        previousPosition: null,
        previousYaw: null,
      },
      models: new Map([["SBY_L", model]]),
    },
    actorRoot,
    model,
    {
      area: "SHOP",
      secondaryAttachments: [{
        objectCode: "BIKE",
        area: "D000",
        position: [-19.12, 0, 51.1],
        rootYaw: -Math.PI,
      }],
    },
  );

  assert.equal(active, false);
  assert.equal(secondaryRoot.enabled, true);
  assert.equal(secondaryRoot.parent, null);
  assert.deepEqual(
    secondaryRoot.position.asArray(),
    [-19.12, 0, 51.1],
  );
  assert.deepEqual(
    secondaryRoot.rotation.asArray(),
    [0, -Math.PI, 0],
  );
  assert.equal(
    actorRoot.metadata.scheduledActorSecondaryObjectActive,
    false,
  );
  assert.deepEqual(model.renderRoot.position.asArray(), [4, 5, 6]);
});

test("destination world owns scheduled props before it becomes globally active", async () => {
  const runtime = new ScheduledActorRuntime({
    scene: null,
    state: { currentMeshes: [] },
    fetchArrayBuffer: async () => null,
    bundledCharacterAsset() {},
    bundledCharacterModels: {},
    bundledCharacterTextures: {},
    suppressDetachedCharacterVariants() {},
    getGameDate: () => new Date("1986-06-09T16:20:00Z"),
    getServerWorldState: () => null,
    // This is intentionally the world being left. WorldLoader does not
    // publish the destination globally until its geometry and actors load.
    getActiveWorldId: () => "dobuita",
  });

  await runtime.load([], null, "mfsy");

  assert.equal(runtime.runtimeWorldId(), "mfsy");
});

test("static scheduled actors retain their authored transform", () => {
  const root = {
    position: BABYLON.Vector3.Zero(),
    rotation: BABYLON.Vector3.Zero(),
    metadata: { scheduledActorGroundOffset: 1.25 },
    enabled: false,
    setEnabled(enabled) {
      this.enabled = enabled;
    },
    computeWorldMatrix() {},
  };
  const runtime = new ScheduledActorRuntime({
    scene: null,
    state: { currentMeshes: [] },
    fetchArrayBuffer: async () => null,
    bundledCharacterAsset() {},
    bundledCharacterModels: {},
    bundledCharacterTextures: {},
    suppressDetachedCharacterVariants() {},
    getGameDate: () => new Date("1986-06-09T16:20:00Z"),
    getServerWorldState: () => null,
    getActiveWorldId: () => "arcade",
  });
  runtime.entries = [{
    definition: {
      actorCode: "TEST",
      position: [1, 2, 3],
      rotationDegrees: [0, 90, 0],
    },
    root,
    modelRoots: new Map(),
    secondaryRouteController: null,
    secondaryRouteTickAccumulator: 0,
  }];

  runtime.update(0);

  assert.equal(root.enabled, true);
  assert.deepEqual(root.position.asArray(), [1, 3.25, 3]);
  assert.ok(Math.abs(root.rotation.y - Math.PI / 2) < 1e-9);
  runtime.clear();
  assert.equal(runtime.entries.length, 0);
});

test("scheduled actors apply only activated dialogue FACE targets", () => {
  const root = {
    position: BABYLON.Vector3.Zero(),
    rotation: BABYLON.Vector3.Zero(),
    metadata: { scheduledActorGroundOffset: 0 },
    enabled: false,
    setEnabled(enabled) {
      this.enabled = enabled;
    },
    computeWorldMatrix() {},
  };
  const runtime = new ScheduledActorRuntime({
    scene: null,
    state: { currentMeshes: [] },
    fetchArrayBuffer: async () => null,
    bundledCharacterAsset() {},
    bundledCharacterModels: {},
    bundledCharacterTextures: {},
    suppressDetachedCharacterVariants() {},
    getActiveWorldId: () => "dobuita",
  });
  runtime.entries = [{
    definition: {
      instanceId: "AKSK:example",
      actorCode: "AKSK",
      position: [1, 0, 2],
      rotationDegrees: [0, 90, 0],
    },
    root,
    modelRoots: new Map(),
  }];

  assert.equal(runtime.setDialogueFacingTarget(
    "AKSK:example",
    [1, 1.5, 6],
  ), true);
  runtime.update(0);
  assert.ok(Math.abs(root.rotation.y - Math.PI / 2) < 1e-9);

  assert.equal(runtime.setDialogueFacingTarget(
    "AKSK:example",
    [1, 1.5, 6],
    { activate: true },
  ), true);
  runtime.update(0);
  assert.equal(root.rotation.y, Math.PI);

  assert.equal(runtime.clearDialogueFacingTarget("AKSK:example"), true);
  runtime.update(0);
  assert.ok(Math.abs(root.rotation.y - Math.PI / 2) < 1e-9);

  assert.equal(runtime.setDialogueFacingOffset(
    "AKSK:example",
    [0.001, 0, 0],
    { activate: true },
  ), true);
  runtime.update(0);
  assert.equal(root.rotation.y, 3 * Math.PI / 2);
});

test("seated and kneeling poses preserve native MOTN floor baseline while upright poses calibrate from exact non-cloth vertices", t => {
  const engine = new BABYLON.NullEngine();
  const scene = new BABYLON.Scene(engine);
  t.after(() => { scene.dispose(); engine.dispose(); });

  const root = new BABYLON.TransformNode("actor_fuku", scene);
  root.metadata = { scheduledActorGroundOffset: 1.196 };
  const renderRoot = new BABYLON.TransformNode("body_fuku", scene);
  renderRoot.parent = root;
  renderRoot._mt5CharacterGpuRig = {
    bounds: { minimum: [-0.4, -0.1943, -0.5], maximum: [0.4, 1.16, 0.2] },
  };
  let activePoseMinY = -0.0379;
  let activePelvisY = 0.4961;
  const controllerFamily = { nodes: [{ defaultPosition: [0, 1.18, 0] }] };
  const model = {
    root,
    renderRoot,
    modelCode: "FUK_M",
    standingRenderPosition: renderRoot.position.clone(),
    loader: {
      characterRigPoseMinimumY: (_root, { includeCloth = false } = {}) => (
        includeCloth ? -0.5 : activePoseMinY
      ),
      characterRigWorldMatrices: () => new Map(),
    },
    latestControllerFamily: controllerFamily,
    latestControllerMatrices: [[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, activePelvisY, 0, 1]],
  };

  // Start in OTH_SEIZA_LP_F (state 33110) on the JHD0 dojo floor at Y = 0.9594.
  const snapshot = {
    worldId: "exterior",
    x: 6.85,
    y: 0.9594,
    z: -20.44,
    yaw: 0,
    mode: "idle",
    operation: 2,
    motionStateId: 33110,
  };
  const runtime = new ScheduledActorRuntime({
    scene,
    state: { currentMeshes: [root] },
    getActiveWorldId: () => "exterior",
    networkState: { stateFor: () => snapshot },
    motionRuntime: {
      apply: () => {
        model.latestControllerMatrices[0][13] = activePelvisY;
        return true;
      },
    },
  });
  const entry = {
    definition: { actorCode: "FUKU", modelCode: "FUK_M", authoritative: true },
    root,
    defaultModel: model,
    models: new Map([[null, model]]),
    modelRoots: new Map([[null, root]]),
  };
  runtime.entries = [entry];

  assert.equal(scheduledActorPoseUsesNativeFloorBaseline(model), true);
  runtime.updateEntry(entry, 1 / 60);
  assert.equal(root.metadata.scheduledActorGroundOffset, 0);
  assert.ok(Math.abs(root.position.y - 0.9594) < 1e-6);

  // Switch to an upright standing pose (state 33091, OTH_TATI_2_LP_F) where
  // the conservative AABB/cloth minimum would be -0.1943, while exact
  // non-cloth soles sit at +0.0336 (as on INE_M in an OTH motion).
  activePelvisY = 1.1719;
  activePoseMinY = 0.0336;
  snapshot.motionStateId = 33091;
  runtime.updateEntry(entry, 1 / 60);
  assert.equal(scheduledActorPoseUsesNativeFloorBaseline(model), false);
  assert.ok(Math.abs(root.metadata.scheduledActorGroundOffset - (-0.0306)) < 1e-6);
  assert.ok(Math.abs(root.position.y - (0.9594 - 0.0306)) < 1e-6);

  // Returning to seiza cleanly restores the native zero baseline.
  activePelvisY = 0.4961;
  activePoseMinY = -0.0379;
  snapshot.motionStateId = 33110;
  runtime.updateEntry(entry, 1 / 60);
  assert.equal(root.metadata.scheduledActorGroundOffset, 0);
  assert.ok(Math.abs(root.position.y - 0.9594) < 1e-6);
});

import test from "node:test";
import assert from "node:assert/strict";
import {NullEngine,Scene,MeshBuilder} from "@babylonjs/core";
import {StoryForkliftChallengeRuntime} from "../play/scripts/StoryForkliftChallengeRuntime.js";
import {createScriptEventController} from "../play/scripts/ScriptEventController.js";

function harness({loaded=true,floor=true,now}={}){
  const engine=new NullEngine(),scene=new Scene(engine),calls=[];
  if(floor){const mesh=MeshBuilder.CreateGround("floor",{width:50,height:50},scene);mesh.metadata={terrain:true};mesh.computeWorldMatrix(true);}
  const assembly={fleet:new Map(loaded?[["forklift-test",{}]]:[]),cargo:{physics:{entries:new Map(loaded?[["cargo-test",{}]]:[])}},
    mode:{race:{setObservedRace(view){calls.push(["race",view]);},clearObservedRace(){calls.push("race-clear");}},driving:false,activeId:null,enter(){this.driving=true;this.activeId="forklift-test";calls.push("enter");return true;},exit(){this.driving=false;this.activeId=null;calls.push("exit");return true;}}};
  const transaction={releaseMovementLock:()=>calls.push("release")},snapshot={saved:true};
  const runtime=new StoryForkliftChallengeRuntime({scene,now,getForklifts:()=>assembly,getController:()=>({setFirstPerson(){},updateCamera(){}}),capturePlayerState:()=>snapshot,
    restorePlayerState:value=>{assert.equal(value,snapshot);calls.push("restore");},acquireMovementLock:()=>{calls.push("acquire");return()=>calls.push("release-new");},onIntent:(action,token)=>{calls.push([action,token]);return true;}});
  const prompt={id:"test",token:"0123456789abcdef0123456789abcdef",ready:false,delivery:{worldId:"mfsy",dropMin:[-2,-.2,-2],dropMax:[2,2,2],vehicleId:"forklift-test",cargoId:"cargo-test"}};
  return{engine,scene,calls,assembly,runtime,transaction,prompt};
}

test("delivery borrows existing driving and restores only its own camera/control lease",async()=>{
  const h=harness();try{
    await h.runtime.show(h.prompt,h.transaction);assert.equal(h.assembly.mode.driving,false);
    await h.runtime.show({...h.prompt,ready:true},h.transaction);
    await h.runtime.show({...h.prompt,ready:true},h.transaction);
    assert.equal(h.calls.filter(c=>c==="enter").length,1);assert.equal(h.calls.filter(c=>c==="release").length,1);
    h.runtime.update(h.transaction,.21);assert.deepEqual(h.calls.at(-1),["challenge_poll",h.prompt.token]);
    assert.equal(h.runtime.finish({}),false);assert.equal(h.assembly.mode.driving,true);
    assert.equal(h.runtime.finish(h.transaction),true);assert.equal(h.assembly.mode.driving,false);
    assert.equal(h.calls.filter(c=>c==="restore").length,1);assert.equal(h.calls.filter(c=>c==="acquire").length,1);
    assert.equal(h.runtime.finish(h.transaction),false);
  }finally{h.engine.dispose();}
});

test("Story races reuse driving without inventing cargo or a delivery marker",async()=>{
  const h=harness({floor:false});try{
    const prompt={id:"race",token:h.prompt.token,ready:true,race:{vehicleId:"forklift-test",worldId:"ma00race",lap:1,laps:3,checkpoint:0,countdownMs:3000}};
    await h.runtime.show(prompt,h.transaction);
    assert.equal(h.assembly.mode.driving,true);assert.equal(h.runtime.active.marker,undefined);
    await h.runtime.show({...prompt,race:{...prompt.race,checkpoint:2,countdownMs:0}},h.transaction);
    assert.equal(h.calls.filter(c=>c==="enter").length,1);
    assert.equal(h.calls.filter(c=>Array.isArray(c)&&c[0]==="race").at(-1)[1].checkpoint,2);
    h.runtime.finish(h.transaction);
    assert.equal(h.calls.includes("race-clear"),true);assert.equal(h.assembly.mode.driving,false);
  }finally{h.engine.dispose();}
});

test("consecutive controller challenges release and reacquire the real forklift lease",async()=>{
  const h=harness();let request=0;
  const presentation={begin:()=>true,execute:()=>true,showForkliftChallenge:prompt=>h.runtime.show(prompt,h.transaction),
    endForkliftChallenge:()=>h.runtime.finish(h.transaction),rollback:()=>h.runtime.finish(h.transaction)};
  const dialogue={show:()=>{},showOptions:()=>{},showDelivery:()=>{},hide:()=>{}};
  const controller=createScriptEventController({presentation,dialogue,createRequestId:()=>`request-${++request}`,
    client:{startScriptEvent:()=>true,advanceScriptEvent:()=>true}});
  const yieldChallenge=(requestId,prompt)=>controller.handleYield({requestId,runId:41,event:{type:"challenge"},challenge:prompt});
  try{
    const started=controller.start({kind:"activity",activity:"delivery"});
    await yieldChallenge("request-1",{...h.prompt,ready:true});await started;
    assert.equal(h.assembly.mode.driving,true);
    assert.equal(controller.challengeResponse("challenge_poll",h.prompt.token),true);
    const next={...h.prompt,token:"ffffffffffffffffffffffffffffffff",ready:true};
    await yieldChallenge("request-2",next);
    assert.equal(h.runtime.active.token,next.token);
    assert.equal(h.assembly.mode.driving,true);
    assert.deepEqual(h.calls.filter(c=>["enter","exit","restore","acquire"].includes(c)),["enter","exit","restore","acquire","enter"]);
    controller.reset();assert.equal(h.assembly.mode.driving,false);
  }finally{h.engine.dispose();}
});

test("cancelled delivery loading cannot mount a late vehicle or leak a movement lock",async()=>{
  const h=harness({loaded:false});try{
    const loading=h.runtime.show({...h.prompt,ready:true},h.transaction);
    h.runtime.finish(h.transaction);
    await assert.rejects(loading,error=>error.name==="AbortError");
    assert.equal(h.runtime.active,null);assert.equal(h.assembly.mode.driving,false);
    assert.equal(h.calls.includes("enter"),false);assert.equal(h.calls.includes("acquire"),false);
    assert.equal(h.calls.filter(c=>c==="restore").length,1);
  }finally{h.engine.dispose();}
});

test("a delivery destination without terrain fails and cleans up instead of inventing a floor",async()=>{
  const h=harness({floor:false});try{
    await assert.rejects(h.runtime.show(h.prompt,h.transaction),/no walkable terrain/);
    assert.equal(h.runtime.active,null);assert.equal(h.calls.includes("acquire"),false);
    assert.equal(h.calls.filter(c=>c==="restore").length,1);
  }finally{h.engine.dispose();}
});

test("delivery loading timeout restores the player without mounting or releasing an unowned lock",async()=>{
  let elapsed=0;const h=harness({loaded:false,now:()=>elapsed+=31_000});try{
    await assert.rejects(h.runtime.show({...h.prompt,ready:true},h.transaction),/did not load within 30 seconds/);
    assert.equal(h.runtime.active,null);assert.equal(h.calls.includes("enter"),false);assert.equal(h.calls.includes("acquire"),false);
    assert.equal(h.calls.filter(c=>c==="restore").length,1);
  }finally{h.engine.dispose();}
});

test("a cancelled loading callback cannot end a newer delivery attempt",async()=>{
  const h=harness({loaded:false});try{
    const old=h.runtime.show({...h.prompt,ready:true},h.transaction);
    h.runtime.finish(h.transaction);
    h.assembly.fleet.set("forklift-test",{});h.assembly.cargo.physics.entries.set("cargo-test",{});
    const next={releaseMovementLock:()=>{}};
    await h.runtime.show({...h.prompt,token:"ffffffffffffffffffffffffffffffff",ready:true},next);
    await assert.rejects(old,error=>error.name==="AbortError");
    assert.equal(h.runtime.active.transaction,next);assert.equal(h.assembly.mode.driving,true);
    h.runtime.finish(next);assert.equal(h.assembly.mode.driving,false);
  }finally{h.engine.dispose();}
});


test("multi-leg deliveries dynamically move drop/pickup zones, highlight settling, and drive the harbor route map", async () => {
  const mapEvents = [];
  const fakeMap = {
    mount() { mapEvents.push(["mount"]); },
    updateDelivery(v) { mapEvents.push(["delivery", v.dropLabel, v.crateStyle, v.crateInZone]); },
    updatePositions(p) { mapEvents.push(["pos", p.vehicle?.x, p.cargo?.x]); },
    dispose() { mapEvents.push(["dispose"]); },
  };
  const engine = new NullEngine(), scene = new Scene(engine);
  const floor = MeshBuilder.CreateGround("floor", { width: 100, height: 100 }, scene);
  floor.metadata = { terrain: true };
  floor.computeWorldMatrix(true);
  const assembly = {
    fleet: new Map([["forklift-test", { root: { position: { x: 4, z: 6 }, rotation: { y: 0.5 } } }]]),
    cargo: { physics: { entries: new Map([["cargo-0", { visualRoot: { position: { x: 5, z: 7 } } }], ["cargo-1", { visualRoot: { position: { x: -4, z: 10 } } }]]) } },
    mode: {
      race: { setObservedRace() {}, clearObservedRace() {} },
      driving: false, activeId: null,
      enter() { this.driving = true; this.activeId = "forklift-test"; return true; },
      exit() { this.driving = false; this.activeId = null; return true; },
    },
  };
  const transaction = { releaseMovementLock() {} };
  const runtime = new StoryForkliftChallengeRuntime({
    scene,
    getForklifts: () => assembly,
    getController: () => ({ setFirstPerson() {}, updateCamera() {} }),
    capturePlayerState: () => ({}),
    restorePlayerState: () => {},
    acquireMovementLock: () => () => {},
    onIntent: () => true,
    createRouteMap: () => fakeMap,
  });
  try {
    const leg0 = {
      id: "day5", token: "0123456789abcdef0123456789abcdef", ready: true,
      delivery: {
        worldId: "mfsy", vehicleId: "forklift-test", cargoId: "cargo-0",
        pickup: [-6, 0.6, 0], pickupLabel: "Cargo Yard",
        dropMin: [0, -0.2, 8], dropMax: [4, 2, 12], dropLabel: "Warehouse No. 8",
        crateStyle: "standard", crateInZone: false, crateCarrying: false,
      },
    };
    await runtime.show(leg0, transaction);
    assert.equal(runtime.active.marker.position.x, 2);
    assert.equal(runtime.active.pickupMarker.position.x, -6);

    // Feed a frame tick so routeMap receives live vehicle/cargo coordinates
    runtime.update(transaction, 0.1);
    assert.ok(mapEvents.some(e => e[0] === "pos" && e[1] === 4 && e[2] === 5));

    // Switch to leg 1 (red-marked crate to Warehouse No. 18, settling in zone)
    const leg1 = {
      ...leg0,
      delivery: {
        ...leg0.delivery,
        cargoId: "cargo-1",
        pickup: [-4, 0.6, 10], pickupLabel: "Warehouse No. 8 (Red Crate)",
        dropMin: [14, -0.2, 4], dropMax: [18, 2, 8], dropLabel: "Warehouse No. 18",
        crateStyle: "red-marked", crateInZone: true, crateSettlingMs: 400,
      },
    };
    await runtime.show(leg1, transaction);
    assert.equal(runtime.active.marker.position.x, 16);
    assert.equal(runtime.active.pickupMarker.position.x, -4);
    assert.ok(runtime.active.material.alpha > 0.75);
    assert.ok(mapEvents.some(e => e[0] === "delivery" && e[1] === "Warehouse No. 18" && e[2] === "red-marked" && e[3] === true));

    runtime.finish(transaction);
    assert.ok(mapEvents.some(e => e[0] === "dispose"));
  } finally {
    engine.dispose();
  }
});

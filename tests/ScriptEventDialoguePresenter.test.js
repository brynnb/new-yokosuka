import assert from "node:assert/strict";
import test from "node:test";
import { createScriptEventController } from "../play/scripts/ScriptEventController.js";

import {
  createScriptEventDialoguePresenter,
  expandYarnSubstitutions,
  resolveScriptEventSpeaker,
  scriptEventLinePresentation,
} from "../play/scripts/ScriptEventDialoguePresenter.js";

test("dialogue resolves a temporary staged cast without accepting unrelated speakers", () => {
  const scene={actorDefinitions:[{actorCode:"BIKA",label:"Takashi Watanabe"}]};
  const line=scriptEventLinePresentation({text:"BIKA: Back off.",metadata:["speaker:BIKA"]},code=>resolveScriptEventSpeaker(code,scene));
  assert.equal(line.speakerLabel,"Takashi Watanabe");
  assert.equal(resolveScriptEventSpeaker("BIKA"),null);
  assert.equal(resolveScriptEventSpeaker("UNKNOWN",scene),null);
});

function element() {
  return {
    hidden: false,
    textContent: "",
    attributes: new Map(),
    setAttribute(name, value) { this.attributes.set(name, value); },
  };
}

function optionsElement() {
  const children = [];
  const document = {
    addEventListener(){},removeEventListener(){},
    createElement: () => ({
      dataset:{},
      listeners: {},
      addEventListener(type, listener) { this.listeners[type] = listener; },
      focus() { this.focused = true; },
    }),
  };
  return {
    hidden: false,
    ownerDocument: document,
    children,
    append(child) { children.push(child); },
    replaceChildren() { children.length = 0; },
    querySelector() { return children.find(child => !child.disabled) || null; },
  };
}

test("the ending card accepts the return choice and clears before the next prompt", () => {
  const selected = [];
  const root = element(), speaker = element(), options = optionsElement();
  const presenter = createScriptEventDialoguePresenter({
    root, speaker, sourceText: element(), japaneseText: element(), options, onSelect: id => selected.push(id),
  });
  presenter.showOptions([{id: 8, isAvailable: true, line: {text: "Return to bedroom", metadata: ["presentation:game-over"]}}]);
  assert.equal(root.attributes.get("data-presentation"), "game-over");
  assert.equal(speaker.textContent, "Game Over");
  options.children[0].listeners.click();
  assert.deepEqual(selected, [8]);
  presenter.hide();
  assert.equal(root.attributes.get("data-presentation"), "dialogue");
  presenter.showOptions([{id: 9, isAvailable: true, line: {text: "Sleep"}}]);
  assert.equal(root.attributes.get("data-presentation"), "options");
  assert.equal(speaker.textContent, "Your response");
});

test("challenge prompts own their tokens, touch buttons and timeout lifetime", async () => {
  const calls=[];
  const presenter=createScriptEventDialoguePresenter({root:element(),speaker:element(),sourceText:element(),japaneseText:element(),options:optionsElement(),
    onChallengeResponse:(...args)=>calls.push(args)});
  const token="a".repeat(32);
  presenter.showChallenge({id:"s1.heartbeats.bar",label:"Defend yourself",token,ready:false});
  assert.equal(presenter.dom.root.attributes.get("data-presentation"),"qte");
  assert.equal(presenter.dom.options.hidden,true);
  await Promise.resolve();assert.deepEqual(calls,[["challenge_ready",token]]);
  presenter.showChallenge({id:"s1.heartbeats.bar",label:"Defend yourself",token,ready:true});
  const visible=()=>presenter.dom.options.children.filter(b=>!b.hidden).map(b=>b.dataset.challengeButton);
  assert.deepEqual(visible(),["B"]);
  const stale=presenter.dom.options.children[0].listeners.click;
  presenter.dom.options.children.find(b=>b.dataset.challengeButton==="B").listeners.click({detail:0});
  assert.deepEqual(visible(),["A"]);
  assert.equal(calls.length,1); // No per-button network traffic.
  presenter.dom.options.children.find(b=>b.dataset.challengeButton==="A").listeners.click({detail:0});
  assert.equal(calls.length,1);
  for(const key of ["B","A"])presenter.dom.options.children.find(b=>b.dataset.challengeButton===key).listeners.click({detail:0});
  assert.deepEqual(calls.at(-1),["challenge_result",token,"success"]);
  presenter.hide();stale();assert.equal(calls.length,2);
  assert.equal(presenter.qte,null);
  assert.equal(presenter.dom.root.attributes.get("data-presentation"),"dialogue");
});

test("combat controls retain focus between snapshots and reject old-attempt clicks", () => {
  const calls=[];
  const root=element(),options=optionsElement();
  const presenter=createScriptEventDialoguePresenter({root,speaker:element(),sourceText:element(),japaneseText:element(),options,
    onCombatAction:action=>calls.push(action),onCombatGuard:guard=>calls.push(guard)});
  const view={label:"Fight",token:"a".repeat(32),ready:true,actors:[{tag:"AKIR",health:100,maxHealth:100},{tag:"TONY",health:28}]};
  presenter.showCombat(view);
  const [punch,,,chord,guard]=options.children;
  assert.equal(chord.textContent,"Punch + Kick");
  chord.listeners.click();assert.deepEqual(calls.pop(),["hand","plus","leg"]);
  presenter.showCombat({...view,sequence:2,practice:true,remainingMs:29500});
  assert.match(presenter.dom.sourceText.textContent,/Practice · 30 seconds remaining/);
  assert.doesNotMatch(presenter.dom.sourceText.textContent,/Opponents/);
  assert.equal(options.children[0],punch);
  punch.listeners.click();guard.listeners.pointerdown({pointerId:1});
  assert.deepEqual(calls.slice(-2),["hand",true]);
  presenter.hide();presenter.showCombat({...view,token:"b".repeat(32)});
  const count=calls.length;
  punch.listeners.click();guard.listeners.pointerup();
  assert.equal(calls.length,count);
  assert.equal(root.attributes.get("data-presentation"),"combat");
  presenter.hide();assert.equal(root.attributes.get("data-presentation"),"dialogue");
});

test("directional QTEs share keyboard/touch routing and duplicate snapshots do not restart timing",()=>{
  const calls=[],options=optionsElement();
  const presenter=createScriptEventDialoguePresenter({root:element(),speaker:element(),sourceText:element(),japaneseText:element(),options,
    onChallengeResponse:(...args)=>calls.push(args)});
  const prompt={id:"s1.tatq.charlie",label:"Defend yourself",token:"a".repeat(32),index:0,count:2,ready:true,button:"Left",deadlineMs:2000,serverTimeMs:0};
  presenter.showChallenge(prompt);
  assert.ok(options.children.some(b=>b.dataset.challengeButton==="Left"));
  presenter.challengeKeyHandler({key:"ArrowLeft",repeat:false,preventDefault(){},stopImmediatePropagation(){}});
  assert.equal(calls.length,0);assert.equal(presenter.dom.sourceText.textContent,"● ◉");
  assert.ok(options.children.some(b=>b.dataset.challengeButton==="A" && !b.hidden && b.textContent==="ENTER"));
  const deadline=presenter.qte.active.deadline;
  presenter.showChallenge(prompt);assert.equal(presenter.qte.active.index,1);assert.equal(presenter.qte.active.deadline,deadline);
  const old=presenter.challengeKeyHandler;presenter.hide();old({key:"ArrowLeft"});
  assert.equal(calls.length,0);
  assert.throws(()=>presenter.showChallenge({...prompt,id:"not-registered"}),/Invalid challenge prompt/);
  presenter.hide();
});

test("gamepad QTE inputs use the current attempt and stop when presentation ends",()=>{
  const calls=[],presenter=createScriptEventDialoguePresenter({root:element(),speaker:element(),sourceText:element(),japaneseText:element(),options:optionsElement(),
    onChallengeResponse:(...args)=>calls.push(args)});
  const token="d".repeat(32);
  assert.equal(presenter.storyQteActive,false);
  assert.equal(presenter.setStoryQteButton("Left",true),false);
  presenter.showChallenge({id:"s1.tatq.charlie",label:"Defend yourself",token,ready:true});
  assert.equal(presenter.storyQteActive,true);
  assert.equal(presenter.setStoryQteButton("Left",true),true);
  assert.equal(presenter.setStoryQteButton("Left",false),true);
  assert.equal(presenter.setStoryQteButton("A",true),true);
  assert.deepEqual(calls,[["challenge_result",token,"success"]]);
  presenter.hide();assert.equal(presenter.storyQteActive,false);
  assert.equal(presenter.setStoryQteButton("A",true),false);
  assert.equal(calls.length,1);
});

test("Story QTE button labels switch automatically between keyboard and gamepad", () => {
  let device = "gamepad";
  const root = element(), options = optionsElement();
  const presenter = createScriptEventDialoguePresenter({
    root,
    speaker: element(),
    sourceText: element(),
    japaneseText: element(),
    options,
    getInputDevice: () => device,
  });
  const labelFor = (code) => options.children.find(b => b.dataset.challengeButton === code)?.textContent;
  presenter.showChallenge({ id: "s1.heartbeats.bar", label: "Defend yourself", token: "e".repeat(32), ready: true });
  assert.equal(root.attributes.get("data-qte-input-device"), "gamepad");
  assert.equal(labelFor("A"), "A");
  assert.equal(labelFor("B"), "B");
  assert.equal(labelFor("X"), "X");
  assert.equal(labelFor("Left"), "←");

  // Switching to keyboard updates all QTE button labels live mid-challenge.
  presenter.setInputDevice("keyboard");
  assert.equal(root.attributes.get("data-qte-input-device"), "keyboard");
  assert.equal(labelFor("A"), "ENTER");
  assert.equal(labelFor("B"), "SHIFT");
  assert.equal(labelFor("X"), "J");

  // Pressing a gamepad QTE button switches labels right back to A/B/X.
  presenter.setStoryQteButton("B", true);
  assert.equal(root.attributes.get("data-qte-input-device"), "gamepad");
  assert.equal(labelFor("A"), "A");
  assert.equal(labelFor("B"), "B");
  presenter.hide();
});

test("move lessons cannot silently fall back to QTE input",()=>{
  const calls=[],options=optionsElement();
  const presenter=createScriptEventDialoguePresenter({root:element(),speaker:element(),sourceText:element(),japaneseText:element(),options,
    onChallengeResponse:(...args)=>calls.push(args)});
  const prompt={id:"s1.mend.swallow-flip",label:"Swallow Flip",token:"c".repeat(32),index:1,count:3,ready:true,button:"X",deadlineMs:2000,serverTimeMs:0};
  assert.throws(()=>presenter.showChallenge(prompt),/Invalid challenge prompt/);
  assert.equal(calls.length,0);
});

test("reinforcements show the authoritative defeat count, not ally health or model-pool size",()=>{
  const presenter=createScriptEventDialoguePresenter({root:element(),speaker:element(),sourceText:element(),japaneseText:element(),options:optionsElement()});
  const actors=[{tag:"AKIR",health:63,maxHealth:100},{tag:"KISY",team:"ally",health:1},{tag:"R001",health:18},{tag:"STSI",inactive:true,health:110}];
  const view={label:"Mad Angels",token:"a".repeat(32),ready:true,actors,totalOpponents:70,defeated:24,wave:4,waveCount:10,waveLabel:"Shingo Murasaki arrives",intro:true};
  presenter.showCombat(view);
  assert.match(presenter.dom.sourceText.textContent,/Defeated: 24\/70/);
  assert.match(presenter.dom.sourceText.textContent,/Group 4\/10 — Shingo Murasaki arrives \(arriving\)/);
  assert.doesNotMatch(presenter.dom.sourceText.textContent,/Opponents/);
  presenter.showCombat({...view,totalOpponents:undefined});
  assert.match(presenter.dom.sourceText.textContent,/Opponents: 1/);presenter.hide();
});

test("line presentation requires an explicit known speaker and permits optional voice", () => {
  assert.deepEqual(scriptEventLinePresentation({
    text: "Hato: Ain't got time.[br/]Get out.",
    metadata: ["voice:F1030B001", "speaker:HATO"],
  }), {
    speakerCode: "HATO",
    speakerLabel: "Yoshifumi Hato",
    speakerStyle: "other",
    voiceId: "F1030B001",
    lipSync: null,
    text: "Ain't got time.\nGet out.",
  });
  assert.throws(() => scriptEventLinePresentation({
    text: "Someone: Hello", metadata: ["voice:X", "speaker:UNKNOWN"],
  }), /unknown speaker/);
  assert.equal(scriptEventLinePresentation({
    text: "Ryo: A community-authored line.", metadata: ["speaker:AKIR"],
  }).voiceId, null);
  assert.throws(() => scriptEventLinePresentation({
    text: "Ryo: Hello", metadata: [],
  }), /no authored speaker ID/);
});

test("dialogue presenter advances only the currently owned voice", async () => {
  const root = element();
  const speaker = element();
  const sourceText = element();
  const japaneseText = element();
  const options = optionsElement();
  const listeners = [];
  let advances = 0;
  const presenter = createScriptEventDialoguePresenter({
    root, speaker, sourceText, japaneseText, options,
    voiceManifest: { urlFor: async id => `/voice/${id}.m4a` },
    audioFactory: () => ({
      addEventListener: (_type, listener) => listeners.push(listener),
      play: async () => {}, pause() {}, removeAttribute() {}, load() {},
    }),
    onAdvance: () => { advances += 1; },
  });
  await presenter.show({
    text: "Ryo: Hello?",
    metadata: ["voice:SA1093A001", "speaker:AKIR"],
  });
  assert.equal(root.hidden, false);
  assert.equal(speaker.textContent, "Ryo Hazuki");
  assert.equal(sourceText.textContent, "Hello?");
  listeners[0]();
  assert.equal(advances, 1);
  presenter.hide();
  listeners[0]();
  assert.equal(advances, 1);
});

test("script voice metadata reaches shared faces without blocking line changes or cleanup", async () => {
  const calls = [], ended = [];
  let finishFace;
  const preparing = new Promise(resolve => { finishFace = resolve; });
  const presenter = createScriptEventDialoguePresenter({
    root: element(), speaker: element(), sourceText: element(), japaneseText: element(), options: optionsElement(),
    voiceManifest: { urlFor: async id => `/voice/${id}.m4a` },
    audioFactory: () => ({
      addEventListener: (_type, handler) => ended.push(handler),
      play: async () => calls.push(["play"]), pause() {}, removeAttribute() {}, load() {},
    }),
    facialPresentation: {
      start: (detail, audio) => { calls.push(["start", detail, audio]); return preparing; },
      stop: () => calls.push(["stop"]), update: dt => calls.push(["update", dt]), clear: () => calls.push(["clear"]),
    },
    onAdvance: () => calls.push(["advance"]),
  });
  await presenter.show({ text: "Ryo: Hello", metadata: ["speaker:AKIR", "voice:F0001", "lip:srf1:BRIAAAQA"] });
  await Promise.resolve();
  const start = calls.find(([type]) => type === "start");
  assert.equal(start[1].lipSync, "srf1:BRIAAAQA");
  assert.equal(start[2], presenter.audio);
  assert.ok(calls.some(([type]) => type === "play"), "voice must not await FACE assets");
  presenter.update(0.1);
  assert.deepEqual(calls.at(-1), ["update", 0.1]);
  await presenter.show({ text: "Ryo: Another line", metadata: ["speaker:AKIR"] });
  const count = calls.length;
  ended[0]();
  assert.equal(calls.length, count, "stale audio must not stop or advance the new line");
  finishFace();
  presenter.reset();
  assert.equal(presenter.active, false);
  assert.equal(calls.at(-1)[0], "clear");
});

test("unvoiced authored dialogue stays open for manual advance", async () => {
  const root = element();
  let audioCreated = false;
  const presenter = createScriptEventDialoguePresenter({
    root,
    speaker: element(),
    sourceText: element(),
    japaneseText: element(),
    options: optionsElement(),
    audioFactory: () => { audioCreated = true; },
  });
  await presenter.show({
    text: "Ryo: We can add voice later.",
    metadata: ["speaker:AKIR"],
  });
  assert.equal(root.hidden, false);
  assert.equal(audioCreated, false);
});

for (const delayedStage of ["lookup", "play"]) {
  test(`Space finishes a server conversation without waiting for voice ${delayedStage}`, { timeout: 1000 }, async () => {
    const root = element();
    const locks = [];
    const audioCallbacks = [];
    let settleVoice;
    let created = 0;
    let nextRequest = 0;
    let requestId;
    let controller;
    const pendingVoice = new Promise(resolve => { settleVoice = resolve; });
    const presenter = createScriptEventDialoguePresenter({
      root, speaker: element(), sourceText: element(), japaneseText: element(), options: optionsElement(),
      voiceManifest: { urlFor: () => delayedStage === "lookup" ? pendingVoice : Promise.resolve("/voice.m4a") },
      audioFactory: () => {
        created++;
        return {
          addEventListener: (_type, listener) => audioCallbacks.push(listener),
          play: () => delayedStage === "play" ? pendingVoice : Promise.resolve(),
          pause() {}, removeAttribute() {}, load() {},
        };
      },
      onAdvance: () => controller.advanceLine(),
    });
    controller = createScriptEventController({
      client: {
        startScriptEvent: (_selector, id) => { requestId = id; return true; },
        advanceScriptEvent: (_run, action, options) => {
          assert.equal(action, "continue");
          requestId = options.requestId;
          return true;
        },
      },
      presentation: {
        begin: () => locks.push(true), execute() {},
        commit: () => locks.push(false), rollback() { assert.fail("must finish, not cancel"); },
      },
      dialogue: presenter,
      createRequestId: () => `request-${++nextRequest}`,
    });
    const started = controller.start({ kind: "talk", actor: "FUKU" });
    await controller.handleYield({ requestId, runId: 1, event: { type: "line" },
      line: { text: "Fuku-san: Ryo-san!", metadata: ["speaker:FUKU", "voice:FUKU_TEST"] } });
    await started;
    assert.equal(presenter.active, true);
    assert.equal(controller.advanceLine(), true);
    await controller.handleYield({ requestId, runId: 1, event: { type: "complete" } });
    assert.equal(controller.status, "idle");
    assert.equal(presenter.active, false);
    assert.equal(root.hidden, true);
    assert.deepEqual(locks, [true, false]);
    settleVoice("/late-voice.m4a");
    await new Promise(resolve => setImmediate(resolve));
    for (const callback of audioCallbacks) callback();
    assert.equal(created, delayedStage === "play" ? 1 : 0);
    assert.equal(controller.status, "idle");
    assert.equal(presenter.audio, null);
    assert.equal(nextRequest, 2, "late voice must not advance another line");
  });
}

test("presenter renders exact runtime options and selects an available option", () => {
  const options = optionsElement();
  const selections = [];
  const presenter = createScriptEventDialoguePresenter({
    root: element(), speaker: element(), sourceText: element(),
    japaneseText: element(), options,
    onSelect: optionId => selections.push(optionId),
  });
  presenter.showOptions([
    { id: 3, isAvailable: true, substitutions: ["Harbor"], line: { text: "Ask about {0}" } },
    { id: 4, isAvailable: false, line: { text: "Leave" } },
  ]);
  assert.equal(options.hidden, false);
  assert.equal(options.children[0].textContent, "Ask about Harbor");
  assert.equal(options.children[0].focused, true);
  assert.equal(options.children[1].disabled, true);
  options.children[0].listeners.click();
  assert.deepEqual(selections, [3]);
});

test("Yarn substitutions leave out-of-range markers intact", () => {
  assert.equal(expandYarnSubstitutions("Hello {0} {2}", ["Ryo"]), "Hello Ryo {2}");
});

test("the flashlight clock starts on ready and keeps accepting Right after a wrong direction",async()=>{
  let now=0,timeout;
  const clocks=[],responses=[];
  const presenter=createScriptEventDialoguePresenter({
    root:element(),speaker:element(),sourceText:element(),japaneseText:element(),options:optionsElement(),
    qteOptions:{now:()=>now,schedule:fn=>(timeout=fn),cancel:()=>{}},
    onChallengeStart:(id,elapsed)=>clocks.push({id,elapsed}),onChallengeResponse:(...args)=>responses.push(args),
  });
  const id="s1.mfsy.old-district-flashlight";
  const prompt={id,label:"Catch the flashlight quietly",token:"a".repeat(32),ready:false};
  presenter.showChallenge(prompt);
  await Promise.resolve();
  now=3500;
  assert.equal(clocks.length,0);
  presenter.showChallenge({...prompt,ready:true});
  assert.equal(clocks[0].id,id);assert.equal(clocks[0].elapsed(),0);
  presenter.showChallenge({...prompt,ready:true});
  assert.equal(clocks.length,1);
  now+=110;presenter.qte.press("Left");
  assert.deepEqual(responses,[["challenge_ready",prompt.token]]);
  assert.equal(presenter.dom.options.hidden,false);
  now+=889;assert.equal(clocks[0].elapsed(),.999);
  presenter.qte.press("Right");
  const oldTimer=timeout;
  assert.deepEqual(responses.at(-1),["challenge_result",prompt.token,"success"]);
  presenter.hide();
  now+=500;assert.equal(clocks[0].elapsed(),1.499);
  const retry={...prompt,ready:true,token:"b".repeat(32)};
  presenter.showChallenge(retry);
  assert.equal(clocks.length,2);assert.equal(clocks[1].elapsed(),0);
  oldTimer();presenter.qte.press("Left");
  assert.equal(responses.length,2);
  now+=1000;timeout();
  assert.deepEqual(responses.at(-1),["challenge_result",retry.token,"failure"]);
  presenter.hide();
});

test("a first-stage DEQB recovery retains its original challenge clock",()=>{
  const clocks=[];
  const presenter=createScriptEventDialoguePresenter({
    root:element(),speaker:element(),sourceText:element(),japaneseText:element(),options:optionsElement(),
    qteOptions:{now:()=>0,schedule:()=>1,cancel:()=>{}},
    onChallengeStart:id=>clocks.push(id),
  });
  const id="s1.d000.enoki-street";
  presenter.showChallenge({id,label:"Street encounter",token:"a".repeat(32),ready:true});
  presenter.qte.press("Right");
  assert.equal(presenter.qte.active.recovering,true);
  assert.deepEqual(clocks,[id]);
  presenter.hide();
});

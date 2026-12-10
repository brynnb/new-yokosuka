import { createGameAudio } from "../audio/MediaElementAudio.js";
import { isAudioPermissionError } from "../audio/BrowserAudioPlayback.js";
import { StoryQteRuntime } from "./StoryQteRuntime.js";
import storyChallenges from "../data/story-challenges.json" with { type: "json" };

// The original X is a punch, not our physical X-to-cancel shortcut. J matches
// ordinary combat's punch control. Keep keyboard and touch on the same code.
const CHALLENGE_KEYS = Object.freeze({A:"Enter",B:"Shift",X:"J",Left:"ArrowLeft",Right:"ArrowRight",Up:"ArrowUp",Down:"ArrowDown"});
const CHALLENGE_KEY_ALIASES = Object.freeze({
  enter: "A",
  shift: "B",
  j: "X",
  arrowleft: "Left",
  a: "Left",
  arrowright: "Right",
  d: "Right",
  arrowup: "Up",
  w: "Up",
  arrowdown: "Down",
  s: "Down",
});
const CHALLENGE_DISPLAY_LABELS = Object.freeze({
  A: "ENTER",
  B: "SHIFT",
  X: "J",
  Left: "←",
  Right: "→",
  Up: "↑",
  Down: "↓",
});
const CHALLENGE_GAMEPAD_LABELS = Object.freeze({
  A: "A",
  B: "B",
  X: "X",
  Left: "←",
  Right: "→",
  Up: "↑",
  Down: "↓",
});
const CHALLENGE_DIRECTION_CODES = new Set(["Left", "Right", "Up", "Down"]);
function challengeButtonLabel(buttonCode, inputDevice = "keyboard") {
  if (inputDevice === "gamepad") {
    return CHALLENGE_GAMEPAD_LABELS[buttonCode] || buttonCode;
  }
  return CHALLENGE_DISPLAY_LABELS[buttonCode] || CHALLENGE_KEYS[buttonCode];
}
if(storyChallenges.buttonCodes.some(code=>!CHALLENGE_KEYS[code]))throw new Error("Unmapped story challenge button");
import {
  createNativeDialogueVoiceManifest,
} from "../dialogue/NativeDialogueVoiceManifest.js";
import {
  NATIVE_DIALOGUE_SPEAKER_LABELS,
  isRyoDialogueSpeaker,
  nativeDialogueSpeakerLabel,
} from "../dialogue/NativeDialogueSpeaker.js";
import {
  nativeDialogueActorDescriptor,
} from "../dialogue/NativeDialogueActor.js";

function metadataValue(metadata, prefix) {
  const entry = (metadata || []).find(value => value.startsWith(prefix));
  return entry ? entry.slice(prefix.length) : "";
}

export function expandYarnSubstitutions(text, substitutions = []) {
  return String(text).replace(/\{(\d+)\}/g, (marker, rawIndex) => {
    const index = Number(rawIndex);
    return index < substitutions.length ? String(substitutions[index]) : marker;
  });
}

export function resolveScriptEventSpeaker(speakerCode, scene = null) {
  const descriptor = nativeDialogueActorDescriptor(speakerCode);
  const staged = scene?.actorDefinitions?.find(actor => actor.actorCode === speakerCode);
  if (!descriptor && !NATIVE_DIALOGUE_SPEAKER_LABELS[speakerCode] && !staged?.label) return null;
  return {
    label: staged?.label || nativeDialogueSpeakerLabel({
      speakerId: speakerCode,
      nativeParticipantCode: speakerCode,
    }),
    style: isRyoDialogueSpeaker(speakerCode) ? "ryo" : "other",
  };
}

function dialogueText(text) {
  if (typeof text !== "string") {
    throw new Error("script line has no compiled display text");
  }
  const separator = text.indexOf(":");
  if (separator < 1) {
    throw new Error("script line must use Yarn character dialogue syntax");
  }
  return text.slice(separator + 1).trimStart().replaceAll("[br/]", "\n");
}

export function scriptEventLinePresentation(
  line,
  resolveSpeaker = resolveScriptEventSpeaker,
  substitutions = [],
) {
  const speakerCode = metadataValue(line?.metadata, "speaker:").toUpperCase();
  if (!speakerCode) throw new Error("script line has no authored speaker ID");
  const speaker = resolveSpeaker(speakerCode);
  if (!speaker) {
    throw new Error(`script line has unknown speaker ${speakerCode}`);
  }
  const voiceId = metadataValue(line?.metadata, "voice:").toUpperCase();
  return {
    speakerCode,
    speakerLabel: speaker.label,
    speakerStyle: speaker.style,
    voiceId: voiceId || null,
    lipSync: metadataValue(line?.metadata, "lip:") || null,
    text: dialogueText(expandYarnSubstitutions(line.text, substitutions)),
  };
}

function optionPresentation(option) {
  if (!Number.isSafeInteger(option?.id)) {
    throw new Error("script option has an invalid runtime ID");
  }
  if (typeof option?.line?.text !== "string") {
    throw new Error(`script option ${option.id} has no compiled display text`);
  }
  return {
    id: option.id,
    isAvailable: option.isAvailable === true,
    text: expandYarnSubstitutions(
      option.line.text,
      option.substitutions,
    ).replaceAll("[br/]", "\n"),
  };
}

function defaultAudioFactory(url) {
  return createGameAudio(url, { recovery: "resume" });
}

export class ScriptEventDialoguePresenter {
  constructor({
    root,
    speaker,
    sourceText,
    japaneseText,
    options,
    voiceManifest = createNativeDialogueVoiceManifest(),
    resolveSpeaker = resolveScriptEventSpeaker,
    audioFactory = defaultAudioFactory,
    audioSettings = null,
    facialPresentation = null,
    onAdvance = () => {},
    onSelect = () => {},
    onChallengeStart = () => {},
    onChallengeResponse = () => {},
    qteSound = () => {},
    qteOptions = {},
    getInputDevice = () => "keyboard",
    onCombatAction = () => {},
    onCombatGuard = () => {},
    onNavigationUse=()=>{},onNavigationHide=()=>{},onNavigationDirection=()=>{},
    onDrivingControl=()=>{},
    onLineShow = () => {},
    onHide = () => {},
    onActiveChanged = () => {},
  } = {}) {
    this.dom = { root, speaker, sourceText, japaneseText, options };
    if (Object.values(this.dom).some(value => !value)) {
      throw new TypeError("script dialogue presenter requires dialogue DOM nodes");
    }
    this.voiceManifest = voiceManifest;
    this.resolveSpeaker = resolveSpeaker;
    this.audioFactory = audioFactory;
    this.audioSettings = audioSettings;
    this.facialPresentation = facialPresentation;
    this.onAdvance = onAdvance;
    this.onSelect = onSelect;
    this.onChallengeStart = onChallengeStart;
    this.onChallengeResponse = onChallengeResponse;
    this.qteSound = qteSound;
    this.qteOptions = qteOptions;
    this.getInputDevice = getInputDevice;
    this.inputDevice = null;
    this.qteButtons = null;
    this.onCombatAction=onCombatAction;this.onCombatGuard=onCombatGuard;
    Object.assign(this,{onNavigationUse,onNavigationHide,onNavigationDirection});
    this.onDrivingControl=onDrivingControl;
    this.onLineShow = onLineShow;
    this.onHide = onHide;
    this.onActiveChanged = onActiveChanged;
    this.audio = null;
    this.playbackPaused = false;
    this.active = false;
    this.requestId = 0;
    this.hide();
  }

  show(line, event = {}) {
    const detail = scriptEventLinePresentation(
      line,
      this.resolveSpeaker,
      event.substitutions,
    );
    this.releaseAudio();
    this.clearOptions();
    const requestId = ++this.requestId;
    this.active = true;
    this.dom.root.setAttribute("data-presentation", "dialogue");
    this.dom.speaker.textContent = detail.speakerLabel;
    this.dom.speaker.setAttribute("data-dialogue-speaker", detail.speakerStyle);
    this.dom.sourceText.textContent = detail.text;
    this.dom.japaneseText.textContent = "";
    this.dom.japaneseText.hidden = true;
    this.dom.root.hidden = false;
    this.dom.root.setAttribute("aria-hidden", "false");
    this.onActiveChanged(true);
    this.onLineShow(detail, event);
    // Subtitles are ready now. Optional voice loading must not hold the
    // controller's ordered reply queue: Space can finish the conversation
    // before a voice lookup or play() promise settles. requestId still guards
    // late audio against line changes, cancellation and world teardown.
    if (detail.voiceId) {
      void this.playVoice(detail, requestId, event.onAdvance, event.voiceStartSeconds).catch(error => {
        if (this.active && requestId === this.requestId) {
          console.warn(`Could not play script voice ${detail.voiceId}:`, error);
        }
      });
    }
    return true;
  }

  async playVoice(detail, requestId, advance = this.onAdvance, voiceStartSeconds = 0) {
    let url;
    try {
      url = await this.voiceManifest.urlFor(detail.voiceId);
    } catch (error) {
      if (this.active && requestId === this.requestId) {
        console.warn(`Could not resolve script voice ${detail.voiceId}:`, error);
      }
      return true;
    }
    if (!url || !this.active || requestId !== this.requestId) return true;
    const audio = this.audioFactory(url);
    this.audio = audio;
    this.audioSettings?.attach?.(audio);
    if (Number.isFinite(voiceStartSeconds) && voiceStartSeconds > 0) audio.currentTime = voiceStartSeconds;
    audio.addEventListener?.("ended", () => {
      if (this.active && this.audio === audio) {
        this.facialPresentation?.stop();
        advance();
      }
    }, { once: true });
    // Preparing a detailed face must not delay audio or the ordered script
    // reply queue. The voice-owned adapter rejects stale line/world arrivals.
    if (detail.lipSync) void this.facialPresentation?.start(detail, audio).catch(error => {
      if (this.active && this.audio === audio) console.warn(`Could not present script face ${detail.voiceId}:`, error);
    });
    try {
      if (!this.playbackPaused) await audio.play?.();
    } catch (error) {
      if (this.audio === audio && !isAudioPermissionError(error) && error.name !== "AbortError") {
        console.warn(`Could not play script voice ${detail.voiceId}:`, error);
      }
    }
    return true;
  }

  setPaused(paused) {
    this.playbackPaused = Boolean(paused);
    const audio = this.audio;
    if (!audio) return true;
    if (this.playbackPaused) audio.pause?.();
    else Promise.resolve(audio.play?.()).catch(error => {
      if (this.audio === audio && !isAudioPermissionError(error) && error.name !== "AbortError") {
        console.warn("Could not resume Story review voice:", error);
      }
    });
    return true;
  }
  showCombat(view) {
    this.releaseAudio();this.onHide();this.active=true;
    this.dom.root.setAttribute("data-presentation","combat");
    this.dom.speaker.textContent=view.label.toUpperCase();
    this.dom.root.hidden=false;this.dom.root.setAttribute("aria-hidden","false");
    this.dom.japaneseText.hidden=true;this.onActiveChanged(true);
    const player=view.actors.find(actor=>actor.tag==="AKIR");
    const remaining=view.actors.filter(actor=>actor.tag!=="AKIR"&&actor.team!=="ally"&&!actor.inactive&&actor.health>0).length;
    const battle=view.totalOpponents
      ? `Health: ${player.health}/${player.maxHealth} · Defeated: ${view.defeated||0}/${view.totalOpponents}\nGroup ${view.wave}/${view.waveCount} — ${view.waveLabel}${view.intro?" (arriving)":""}`
      : `Health: ${player.health}/${player.maxHealth} · Opponents: ${remaining}`;
    this.dom.sourceText.textContent=view.training && view.ready ? view.training : view.ready
      ? view.practice?`Practice · ${Math.ceil(view.remainingMs/1000)} seconds remaining`:battle
      : view.practice||view.training?"Preparing practice...":"Preparing the fight...";
    if(this.combatToken===view.token)return true;
    this.clearOptions();this.combatToken=view.token;
    const current=()=>this.active&&this.combatToken===view.token;
    for(const [label,action]of [...(view.training?[["Forward","up"],["Back","down"]]:[]),["Punch","hand"],["Kick","leg"],["Throw","throw"],["Punch + Kick",["hand","plus","leg"]]]) {
      const button=this.dom.options.ownerDocument.createElement("button");button.type="button";button.className="dialogue-option";button.textContent=label;
      button.addEventListener("click",()=>{
        if(!current())return;
        this.onCombatAction(action);this.dom.options.ownerDocument.querySelector?.("#renderCanvas")?.focus();
      });
      this.dom.options.append(button);
    }
    const guard=this.dom.options.ownerDocument.createElement("button");guard.type="button";guard.className="dialogue-option";guard.textContent="Guard (hold)";
    guard.addEventListener("pointerdown",event=>{if(current()){guard.setPointerCapture?.(event.pointerId);this.onCombatGuard(true);}});
    for(const name of ["pointerup","pointercancel","lostpointercapture"])guard.addEventListener(name,()=>{if(current())this.onCombatGuard(false);});
    this.dom.options.append(guard);this.dom.options.hidden=false;return true;
  }

  showNavigation(prompt){
    this.releaseAudio();this.onHide();this.active=true;this.dom.root.setAttribute("data-presentation","combat");
    this.dom.root.hidden=false;this.dom.root.setAttribute("aria-hidden","false");this.dom.speaker.textContent=prompt.label;
    const v=prompt.navigation;this.dom.sourceText.textContent=prompt.ready?`${Math.ceil(v.remainingMs/1000)}s · Alert ${Math.round(v.alert*100)}%\n${v.canUse?'Warehouse No.8 — use the door':v.canHide?'Cover nearby — hold Hide to crouch':'Avoid patrols; hide near walls and corners'}`:"Preparing patrols…";
    this.dom.japaneseText.hidden=true;this.onActiveChanged(true);
    if(this.navigationToken===prompt.token){this.navigationUseButton.disabled=!prompt.ready||!v.canUse;return true;}
    this.clearOptions();this.navigationToken=prompt.token;
    const current=()=>this.active&&this.navigationToken===prompt.token,document=this.dom.options.ownerDocument;
    const focusWorld=()=>document.querySelector?.("#renderCanvas")?.focus();
    const hold=(label,down,up)=>this.appendHeldOption(label,current,down,up);
    for(const [label,x,z]of [["↑",0,1],["←",-1,0],["↓",0,-1],["→",1,0]])hold(label,()=>this.onNavigationDirection(x,z),()=>this.onNavigationDirection(0,0));
    hold("Hide (hold)",()=>this.onNavigationHide(true),()=>this.onNavigationHide(false));
    const use=document.createElement("button");use.type="button";use.className="dialogue-option";use.textContent="Enter door";use.disabled=!prompt.ready||!v.canUse;use.addEventListener("click",()=>{if(current()){this.onNavigationUse();focusWorld();}});this.dom.options.append(use);this.navigationUseButton=use;this.dom.options.hidden=false;return true;
  }

  showDriving(prompt){
    this.releaseAudio();this.onHide();this.active=true;this.dom.root.setAttribute("data-presentation","combat");
    this.dom.root.hidden=false;this.dom.root.setAttribute("aria-hidden","false");this.dom.speaker.textContent=prompt.label;
    const v=prompt.driving;
    this.dom.sourceText.textContent=prompt.ready?`${Math.ceil(v.remainingMs/1000)}s · ${Math.round(v.speed*3.6)} km/h · ${v.checkpoint} / ${v.count} checkpoints\nAccelerate with W, brake with S, steer with A / D. X cancels.${v.scraping?' Keep clear of the road edge.':''}`:"Preparing the motorcycle…";
    this.dom.japaneseText.hidden=true;this.onActiveChanged(true);
    if(this.drivingToken===prompt.token)return true;
    this.clearOptions();this.drivingToken=prompt.token;
    const current=()=>this.active&&this.drivingToken===prompt.token;
    for(const [label,name]of [["Accelerate","throttle"],["Brake","brake"],["←","left"],["→","right"]])this.appendHeldOption(label,current,()=>this.onDrivingControl(name,true),()=>this.onDrivingControl(name,false));
    this.dom.options.hidden=false;return true;
  }

  appendHeldOption(label,current,down,up){
    const document=this.dom.options.ownerDocument,button=document.createElement("button");
    button.type="button";button.className="dialogue-option";button.textContent=label;
    button.addEventListener("pointerdown",event=>{if(current()){button.setPointerCapture?.(event.pointerId);down();}});
    for(const name of ["pointerup","pointercancel","lostpointercapture"])button.addEventListener(name,()=>{if(current()){up();document.querySelector?.("#renderCanvas")?.focus();}});
    this.dom.options.append(button);return button;
  }

  showDelivery(prompt){
    this.releaseAudio();this.onHide();this.active=true;this.clearOptions();
    this.dom.root.setAttribute("data-presentation","combat");this.dom.root.hidden=false;this.dom.root.setAttribute("aria-hidden","false");
    this.dom.speaker.textContent=prompt.label;
    const view=prompt.delivery;
    if(!prompt.ready){
      this.dom.sourceText.textContent="Preparing your forklift and crates…";
    }else{
      const isRed=view.crateStyle==="red-marked";
      const from=view.pickupLabel||"Cargo Yard";
      const to=view.dropLabel||"the green area";
      const routePrefix=view.dropLabel?` · ${isRed?"RED CRATE: ":""}${from} → ${to}`:"";
      let guidance;
      if(view.crateInZone&&(view.crateSettlingMs||0)>0){
        guidance="Crate in position — holding steady to confirm delivery…";
      }else if(view.crateInZone&&view.crateCarrying){
        guidance=`Inside ${to} — lower the forks and leave the crate upright.`;
      }else if(view.cargoId&&view.crateCarrying){
        guidance=`Deliver to ${to} (marked green on the harbor map). Press M to expand map.`;
      }else if(view.cargoId){
        guidance=isRed
          ?`Pick up the red-marked crate at ${from} and deliver it to ${to}. Press M to expand map.`
          :`Lift the crate at ${from}, carry it to ${to}, then lower the forks and leave it upright. Press M to expand map.`;
      }else{
        guidance=`Drive to ${from} for the next crate. Press M to expand map.`;
      }
      this.dom.sourceText.textContent=`${view.delivered} / ${view.required} crates delivered · ${Math.ceil(view.remainingMs/1000)}s${routePrefix}\n${guidance}`;
    }
    this.dom.japaneseText.hidden=true;this.dom.options.hidden=true;this.onActiveChanged(true);return true;
  }

  showRace(prompt){
    this.releaseAudio();this.onHide();this.active=true;this.clearOptions();
    this.dom.root.setAttribute("data-presentation","combat");this.dom.root.hidden=false;this.dom.root.setAttribute("aria-hidden","false");
    this.dom.speaker.textContent=prompt.label;
    const v=prompt.race;
    this.dom.sourceText.textContent=prompt.ready?`Lap ${v.lap} / ${v.laps} · ${v.passed} checkpoints\nFollow the yellow arrows. Drive with your normal forklift controls. X cancels without completing the race.`:"Preparing your forklift…";
    this.dom.japaneseText.hidden=true;this.dom.options.hidden=true;this.onActiveChanged(true);return true;
  }

  showOptions(options) {
    if (!Array.isArray(options) || options.length === 0) {
      throw new Error("script event has no presented options");
    }
    const gameOver = options.length === 1
      && options[0]?.line?.metadata?.includes("presentation:game-over");
    const presented = options.map(optionPresentation);
    if (!presented.some(option => option.isAvailable)) {
      throw new Error("script event has no available options");
    }
    if (new Set(presented.map(option => option.id)).size !== presented.length) {
      throw new Error("script event has duplicate option IDs");
    }
    this.releaseAudio();
    this.requestId += 1;
    this.clearOptions();
    this.active = true;
    this.dom.root.setAttribute("data-presentation", gameOver ? "game-over" : "options");
    this.dom.speaker.textContent = gameOver ? "Game Over" : "Your response";
    this.dom.speaker.setAttribute("data-dialogue-speaker", gameOver ? "system" : "ryo");
    this.dom.sourceText.textContent = "";
    this.dom.japaneseText.textContent = "";
    this.dom.japaneseText.hidden = true;
    const document = this.dom.options.ownerDocument;
    for (const option of presented) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "dialogue-option";
      button.textContent = option.text;
      button.disabled = !option.isAvailable;
      button.addEventListener("click", () => this.onSelect(option.id));
      this.dom.options.append(button);
    }
    this.dom.options.hidden = false;
    this.dom.root.hidden = false;
    this.dom.root.setAttribute("aria-hidden", "false");
    this.onActiveChanged(true);
    this.dom.options.querySelector("button:not(:disabled)")?.focus();
    return true;
  }

  showChallenge(prompt) {
    const definition=storyChallenges.challenges.find(challenge=>challenge.id===prompt.id);
    if(!definition || definition.kind || !/^[0-9a-f]{32}$/.test(prompt.token))throw new Error("Invalid challenge prompt");
    // Poll/ready acknowledgements must not restart the local clock or erase a
    // completed outcome while its result request is waiting for the network.
    if(this.qteToken===prompt.token) {
      if(prompt.id!==this.qteId)throw new Error("QTE attempt changed definition");
      if(prompt.ready && !this.qte.active)this.qte.start(definition);
      return true;
    }
    this.hide();
    this.qteToken=prompt.token;this.qteId=prompt.id;
    const requestId=++this.requestId;
    const current=()=>this.active&&requestId===this.requestId;
    this.active=true;
    this.dom.root.hidden=false;this.dom.root.setAttribute("aria-hidden","false");
    this.dom.root.setAttribute("data-presentation","qte");
    this.dom.speaker.textContent=prompt.label;
    this.dom.sourceText.textContent="Get ready…";
    this.dom.japaneseText.hidden=true;
    this.onActiveChanged(true);
    const buttons=[];
    const flashState = (kind) => {
      const root = this.dom.root;
      if (!root?.setAttribute) return;
      root.setAttribute("data-qte-flash", kind);
      clearTimeout(this.qteFlashTimer);
      this.qteFlashTimer = setTimeout(() => {
        if (this.dom.root?.getAttribute?.("data-qte-flash") === kind) {
          this.dom.root.removeAttribute?.("data-qte-flash");
        }
      }, 240);
    };
    const triggerPop = (windowMs) => {
      const optionsEl = this.dom.options;
      if (!optionsEl) return;
      optionsEl.style?.setProperty?.("--qte-window-ms", `${Math.max(120, Math.round(windowMs))}ms`);
      optionsEl.removeAttribute?.("data-qte-pop");
      void optionsEl.offsetWidth;
      optionsEl.setAttribute?.("data-qte-pop", String(++this.qtePopSeq));
    };
    this.qtePopSeq = this.qtePopSeq || 0;
    this.dom.root.removeAttribute?.("data-qte-flash");
    this.dom.root.removeAttribute?.("data-qte-outcome");
    this.qte=new StoryQteRuntime({...this.qteOptions,
      sound: cue => {
        if (cue === "correct") flashState("hit");
        else if (cue === "wrong") flashState("miss");
        this.qteSound(cue);
      },
      present:step=>{
        if (step.index === 0 && !this.qte.active.recovering) {
          const qte = this.qte;
          const openedAt = qte.active.deadline - step.windowMs;
          this.onChallengeStart(prompt.id, () => Math.max(0,(qte.now()-openedAt)/1000));
        }
        const pips = step.count > 1
          ? Array.from({ length: step.count }, (_, idx) => (idx < step.index ? "●" : idx === step.index ? "◉" : "○")).join(" ")
          : "";
        this.dom.sourceText.textContent = pips || "";
        // A QTE is a cue, not a dialogue-choice menu. Retain the same touch
        // nodes (and pointer capture) across steps, showing only this cue.
        // Keyboard routing still accepts every code during the open window.
        for(const button of buttons)button.hidden=!step.buttons.includes(button.dataset.challengeButton);
        this.dom.options.hidden=false;
        triggerPop(step.windowMs);
      },
      finish:outcome=>{
        if(!current())return;
        if (outcome === "success") this.qteSound("success");
        this.dom.root.setAttribute?.("data-qte-outcome", outcome);
        flashState(outcome === "failure" ? "miss" : "hit");
        this.dom.sourceText.textContent=outcome==="success"?"":outcome==="partial"?"FINISH":definition.scoring?"FINISH":"MISS";
        this.dom.options.hidden=true;
        this.onChallengeResponse("challenge_result",prompt.token,outcome);
      }});
    const document=this.dom.options.ownerDocument;
    const inputDevice = this.currentInputDevice();
    this.dom.root.setAttribute?.("data-qte-input-device", inputDevice);
    for(const buttonCode of storyChallenges.buttonCodes) {
      const button=document.createElement("button");button.type="button";button.className="dialogue-option qte-key-cue";
      button.hidden=true;
      button.textContent=challengeButtonLabel(buttonCode, inputDevice);
      button.dataset.challengeButton=buttonCode;
      button.dataset.qteKind=CHALLENGE_DIRECTION_CODES.has(buttonCode) ? "direction" : "action";
      button.addEventListener("pointerdown",event=>{if(current()){event.preventDefault();button.setPointerCapture?.(event.pointerId);this.qte.press(buttonCode);}});
      for(const name of ["pointerup","pointercancel","lostpointercapture"])button.addEventListener(name,()=>{if(current())this.qte.release(buttonCode);});
      // Keyboard/screen-reader activation has no pointerdown.
      button.addEventListener("click",event=>{if(current()&&event.detail===0){this.qte.press(buttonCode);this.qte.release(buttonCode);}});
      this.dom.options.append(button);
      buttons.push(button);
    }
    this.qteButtons = buttons;
    this.dom.options.hidden=true;
    const resolveKeyCode = (key) => {
      const lower = key?.toLowerCase?.();
      if (!lower) return null;
      return CHALLENGE_KEY_ALIASES[lower] || null;
    };
    this.challengeKeyHandler=event=>{
      const code=resolveKeyCode(event.key);
      if(!code||event.repeat||!current())return;
      this.setInputDevice("keyboard");
      event.preventDefault();event.stopImmediatePropagation();this.qte.press(code);
    };
    this.challengeKeyUpHandler=event=>{const code=resolveKeyCode(event.key);if(code&&current())this.qte.release(code);};
    // The challenge owns these keys before ordinary document-level shortcuts
    // such as Enter-to-chat. Release this capture with the prompt's lifetime.
    this.challengeKeyTarget=document.defaultView || document;
    this.challengeKeyTarget.addEventListener("keydown",this.challengeKeyHandler,true);
    this.challengeKeyTarget.addEventListener("keyup",this.challengeKeyUpHandler,true);
    if(prompt.ready)this.qte.start(definition);
    else queueMicrotask(()=>{if(current())this.onChallengeResponse("challenge_ready",prompt.token);});
    return true;
  }

  get storyQteActive() {
    return Boolean(this.active && this.qteToken && this.qte);
  }

  currentInputDevice() {
    const device = this.inputDevice || this.getInputDevice?.();
    return device === "gamepad" ? "gamepad" : "keyboard";
  }

  setInputDevice(device) {
    if (device !== "keyboard" && device !== "gamepad") return;
    this.inputDevice = device;
    if (!this.storyQteActive || !this.qteButtons) return;
    this.dom.root.setAttribute?.("data-qte-input-device", device);
    for (const button of this.qteButtons) {
      const code = button.dataset?.challengeButton;
      if (code) button.textContent = challengeButtonLabel(code, device);
    }
  }

  setStoryQteButton(code, pressed) {
    if (!this.storyQteActive || !storyChallenges.buttonCodes.includes(code)) return false;
    this.setInputDevice("gamepad");
    if (pressed) return this.qte.press(code);
    this.qte.release(code);
    return true;
  }

  hide({ keepTalkCamera = false } = {}) {
    this.combatToken=null;this.onCombatGuard?.(false);
    this.navigationToken=null;this.onNavigationHide(false);this.onNavigationDirection(0,0);
    this.drivingToken=null;for(const name of ["throttle","brake","left","right"])this.onDrivingControl(name,false);
    this.dom.root.setAttribute("data-presentation","dialogue");
    clearTimeout(this.qteFlashTimer);
    this.dom.root.removeAttribute?.("data-qte-flash");
    this.dom.root.removeAttribute?.("data-qte-outcome");
    this.dom.root.removeAttribute?.("data-qte-input-device");
    this.dom.options?.removeAttribute?.("data-qte-pop");
    this.qte?.stop();this.qte=null;this.qteToken=null;this.qteId=null;this.qteButtons=null;
    if(this.challengeKeyHandler)this.challengeKeyTarget.removeEventListener("keydown",this.challengeKeyHandler,true);
    if(this.challengeKeyUpHandler)this.challengeKeyTarget.removeEventListener("keyup",this.challengeKeyUpHandler,true);
    this.challengeKeyHandler=null;
    this.challengeKeyUpHandler=null;
    this.challengeKeyTarget=null;
    const wasActive = this.active;
    this.active = false;
    this.requestId += 1;
    this.releaseAudio();
    this.clearOptions();
    this.dom.speaker.textContent = "";
    this.dom.sourceText.textContent = "";
    this.dom.japaneseText.textContent = "";
    this.dom.japaneseText.hidden = true;
    this.dom.root.hidden = true;
    this.dom.root.setAttribute("aria-hidden", "true");
    if (!keepTalkCamera) this.onHide();
    if (wasActive) this.onActiveChanged(false);
    return wasActive;
  }

  releaseAudio() {
    this.facialPresentation?.stop();
    if (!this.audio) return;
    this.audioSettings?.detach?.(this.audio);
    this.audio.pause?.();
    this.audio.removeAttribute?.("src");
    this.audio.load?.();
    this.audio = null;
  }

  clearOptions() {
    this.dom.options.replaceChildren();
    this.dom.options.hidden = true;
  }

  dispose() {
    this.hide();
    this.facialPresentation?.clear();
  }

  update(deltaSeconds) { this.facialPresentation?.update(deltaSeconds); }

  reset() {
    this.hide();
    this.facialPresentation?.clear();
  }
}

export function createScriptEventDialoguePresenter(options) {
  return new ScriptEventDialoguePresenter(options);
}

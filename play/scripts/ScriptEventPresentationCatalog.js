import commandRegistry from "../data/server-command-registry.json" with {
  type: "json",
};
import authoredScenes from "./AuthoredSceneCatalog.js";
import { JOMO_TELEPHONE_RECEIVER } from "./TelephoneReceiverBindings.js";

const CAMERAS = new Map([
  ["d000.hato.camera.2950", { area: "D000", cameraNumber: 2950 }],
  ["d000.hato.camera.2952", { area: "D000", cameraNumber: 2952 }],
  ["d000.hato.camera.2954", { area: "D000", cameraNumber: 2954 }],
  ...[3031, 3032, 3033, 3034, 3035, 3036, 3037].map(
    cameraNumber => [
      `jomo.telephone.camera.${cameraNumber}`,
      { area: "JOMO", cameraNumber },
    ],
  ),
]);

const PLAYER_MOTIONS = new Map([
  ["d000.hato.player-motion.903", {
    actorCode: "AKIR",
    request: 903,
    name: "AKI_AKI_TATI_IWA_L",
    motionFile: null,
    parameters: [-1, -1, -1, 1],
  }],
  ["d000.hato.player-motion.100", {
    actorCode: "AKIR",
    request: 100,
    name: "AKI_AKI_TURN180_L",
    motionFile: null,
    parameters: [-1, -1, -1, 1],
  }],
]);

const ACTIVITIES = new Map([
  ...[["main",0x81492],["confrontation",0x814a2],["aftermath",0x814c2],["alternate",0x814d2]].map(([part,primaryPointer],slot) => [
    `s1.jd00.nozomi-park-rescue-${part}.scene`, {
      kind:"native-cutscene", area:"JD00", durableEffects:"forbidden", returnPlayerState:true,
      cutscene:{id:`story-s1-nozomi-park-rescue-${part}`, packageId:"evsn", worldId:"sakuragaoka", storyPresentation:true, activityProgramPresentation:true,
        activity:{slot,binding:{primaryPointer,secondaryPointer:primaryPointer+5}}},
    },
  ]),
  ["s1.mfsy.harbor-bus-arrival.scene",{kind:"native-cutscene",area:"MFSY",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-harbor-bus-arrival",packageId:"harbor-bus-arrival",worldId:"mfsy",storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId:"YBUSFLY/SEQDATAD.AUTH"}}}}],
  ...[["confession","4","5","JOMO","interior"],["tears","2","3","JD00","sakuragaoka"]].flatMap(([part,first,second,area,worldId])=>[first,second].map((file,slot)=>[
    `s1.${area.toLowerCase()}.nozomi-park-${part}-${slot+1}.scene`,{kind:"native-cutscene",area,durableEffects:"forbidden",returnPlayerState:true,
      cutscene:{id:`story-s1-nozomi-park-${part}-${slot+1}`,packageId:`nozomi-park-${part}`,worldId,storyPresentation:true,
        activity:{slot,binding:{kind:"map-embedded-slot",activityId:`DNOZ/SEQDATA${file}.AUTH`}}}},
  ])),
  ["s1.voyage.closing-credits.scene",{
    kind:"closing-credits",area:"MEND",worldId:"s1-voyage",durableEffects:"forbidden",returnPlayerState:true,
  }],
  ["s1.mend.ship-sailing.scene",{kind:"native-cutscene",area:"MEND",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-ship-sailing",packageId:"ship-sailing",worldId:"mend",storyPresentation:true,
      program:{programId:"story-s1-ship-sailing",entryFunction:"$activity-sequence",area:"MEND",worldId:"mend"}}}],
  ...[["ready",0,"1"],["win",1,"6"]].map(([part,slot,file])=>[
    `s1.mend.chai-counter-${part}.scene`,{kind:"native-cutscene",area:"MEND",durableEffects:"forbidden",returnPlayerState:true,
      cutscene:{id:`story-s1-chai-counter-${part}`,packageId:"final-chai-counter",worldId:"mend",storyPresentation:true,
        activity:{slot,binding:{kind:"map-embedded-slot",activityId:`CHAIAUTH/SEQDATA${file}.AUTH`}}}}]),
  ...[["intro",0,"0"],["demo",1,"1"],["flip",2,"5"],["praise",3,"6"],["exit",4,"8"]].map(([part,slot,file])=>[
    `s1.mend.swallow-${part}.scene`,{kind:"native-cutscene",area:"MEND",durableEffects:"forbidden",returnPlayerState:true,
      cutscene:{id:`story-s1-swallow-${part}`,packageId:"swallow-lesson",worldId:"mend",storyPresentation:true,
        activity:{slot,binding:{kind:"map-embedded-slot",activityId:`M0W0/SEQDATA${file}.AUTH`}}}}]),
  ...[["offer",0,"0"],["decline",1,"1"],["accept",2,"2"],["demo",3,"7"],["success",4,"8"],["stop",5,"9"]].map(([part,slot,file])=>[
    `s1.mfsy.tom-lesson-${part}.scene`,{kind:"native-cutscene",area:"MFSY",durableEffects:"forbidden",returnPlayerState:true,
      cutscene:{id:`story-s1-tom-lesson-${part}`,packageId:"tom-lesson",worldId:"mfsy",storyPresentation:true,
        activity:{slot,binding:{kind:"map-embedded-slot",activityId:`M0W1/SEQDATA${file}.AUTH`}}}}]),
  ["s1.nbik.nozomi-home.scene",{kind:"native-cutscene",area:"NBIK",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-nozomi-home",packageId:"nozomi-home",worldId:"nbik-home",storyPresentation:true,
      program:{programId:"story-s1-nozomi-home",entryFunction:"$activity-sequence",area:"NBIK",worldId:"nbik-home"}}}],
  ...[["intro",0,"C"],["deal",1,"D"],["coda",2,"E"]].map(([part,slot,file])=>[`s1.tery.nozomi-rescue-${part}.scene`,{
    kind:"native-cutscene",area:"TERY",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-nozomi-rescue-${part}`,packageId:"nozomi-rescue",worldId:"tery",storyPresentation:true,
      activity:{slot,binding:{kind:"map-embedded-slot",activityId:`TER2/SEQDATA${file}.AUTH`}}},
  }]),
  ["s1.mfsy.chicken-race-intro.scene",{kind:"native-cutscene",area:"MFSY",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-chicken-race-intro",packageId:"chicken-race",worldId:"mfsy",storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId:"RACE/SEQDATA1.AUTH"}}}}],
  ...[["final-meditation","MSOU/SEQDATA1.AUTH","JHD0","exterior"],
    ["ship-boarding","TRAPAUTH/SEQDATA1.AUTH","MEND","mend"],
    ["chen-introduction-letter","CHAIAUTH/SEQDATA4.AUTH","MEND","mend"],
    ["nozomi-amulet","NZOM/SEQDATA0.AUTH","MEND","mend"],
    ["final-chai-intro","CHAIAUTH/SEQDATA3.AUTH","MEND","mend"],
    ["final-chai-interrogation","CHAIAUTH/SEQDATA0.AUTH","MEND","mend"],
    ["family-departure","A0180/A0180.AUTH","JOMO","interior"],
    ["tom-plane","GBTM/SEQDATA0.AUTH"],
    ["final-confrontation","TLYA/SEQDATA1.AUTH","MFBT","mfbt"],
    ["terry-retreat","TLYB/SEQDATA2.AUTH","MFBT","mfbt"],
    ["final-encirclement","TLYC/SEQDATA3.AUTH","MFBT","mfbt"],
    ["terry-final-intro","TERY/SEQDATA0.AUTH","MFBT","mfbt"],
    ["terry-final-success","TERY/SEQDATA1.AUTH","MFBT","mfbt"],
    ["terry-interrogation","TERY/SEQDATA2.AUTH","MFBT","mfbt"],
    ["gui-after-battle","TLYE/SEQDATA2.AUTH","MFBT","mfbt"],
    ["tom-farewell","M0W1/SEQDATAB.AUTH"],
    ["tom-lunch-invitation","TOMOGORI/SEQDATA1.AUTH"],["yada-dismissal","MARU_KUB/SEQDATA2.AUTH"],
    ["goro-job-lead","GOROCOOP/SEQDATA1.AUTH"],["goro-job-appointment","MGOR/SEQDATA0.AUTH"],
    ["charlie-harbor-interrogation","BAT_MBQC/SEQDATA0.AUTH"],
    ["goro-trap-aftermath","MB9Q/SEQDATA1.AUTH"],["mark-long-zha","RYUSATSU/SEQDATA1.AUTH"],
    ["goro-mai-marriage","GOROKEKN/SEQDATA0.AUTH"],
    ["goro-guard-distraction","GKYU/SEQDATA2.AUTH"],
    ["warning-letter","MARU_LET/SEQDATA3.AUTH"],
    ["chen-warning","MS08/SEQDATA5.AUTH","MS08","ms08"],
    ["nozomi-motorcycle","BIKE/SEQDATA1.AUTH","JD00","sakuragaoka"],
    ["sailor-chase-intro","PK_CTS/SEQDATA0.AUTH"],["sailor-chase-tony","PK_CTS2/SEQDATA1.AUTH"],["sailor-chase-smith","PK_CTS2/SEQDATA0.AUTH"],
    ["yada-job-interview","MARU/SEQDATA0.AUTH"],["mark-job-introduction","MARU/SEQDATA1.AUTH"],
    ["mark-lunch-intro","MIZUMARK/SEQDATA1.AUTH"],["mark-lunch-aftermath","MIZUMARK/SEQDATA2.AUTH"],
    ["mark-after-work-intro","BOKOMARK/SEQDATA2.AUTH"],["mark-after-work-aftermath","BOKOMARK/SEQDATA3.AUTH"],["mark-brother-explanation","BOKOMARK/SEQDATA4.AUTH"],
    ["nozomi-photo-intro","NZMPHOTO/SEQDATA1.AUTH"],["nozomi-photo-ending-apart","NZMPHOTO/SEQDATA2.AUTH"],["nozomi-photo-ending-together","NZMPHOTO/SEQDATA2.AUTH"],
    ["kitten-recovery","CATA2/SEQDATA3.AUTH","JU00","yamanose"],
    ["kitten-roof","CATA3/SEQDATA0.AUTH","JU00","yamanose"],
    ["yamagishi-mirror","INYO/SEQDATA7.AUTH","JD00","sakuragaoka"],
    ["kitten-nozomi","CATA2/SEQDATA0.AUTH","JU00","yamanose"],
    ["childhood-meal","A0122/A0122.AUTH","JOMO","interior"],
    ["cherry-memory","SAKR/SEQDATA0.AUTH","JHD0","exterior"],
    ["after-work-goro","GOROMA/SEQDATA2.AUTH"],["workday-lunch","HIRUAUTH/SEQDATA1.AUTH"]].map(([part,activityId,area="MFSY",worldId="mfsy"])=>[`s1.${area.toLowerCase()}.${part}.scene`,{
    kind:"native-cutscene",area,durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-${part}`,packageId:part,worldId,storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId}}},
  }]),
  ["s1.ju00.kitten-medicine.scene",{
    kind:"native-cutscene",area:"JU00",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-kitten-medicine",packageId:"kitten-roof",worldId:"yamanose",storyPresentation:true,
      activity:{slot:1,binding:{kind:"map-embedded-slot",activityId:"CATA3/SEQDATA1.AUTH"}}},
  }],
  ...[["jimmy-knock","CTERMO1/SEQDATA3.AUTH","D000","dobuita"],["jimmy-caught","CTERMO1/SEQDATA1.AUTH","D000","dobuita"],["jimmy-escaped","CTERMO1/SEQDATA2.AUTH","D000","dobuita"],["jimmy-interrogation","A0174/A0174.AUTH","DAZA","daza"]].map(([part,activityId,area,worldId])=>[`s1.${area.toLowerCase()}.${part}.scene`,{
    kind:"native-cutscene",area,durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-${part}`,packageId:part,worldId,storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId}}},
  }]),
  ...[["chai-intro","A0172"],["chai-victory","A0172"],["chai-rescue","A0172A"]].map(([part,resource])=>[`s1.dgct.${part}.scene`,{
    kind:"native-cutscene",area:"DGCT",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-${part}`,packageId:part,worldId:"arcade",storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId:`${resource}/${resource}.AUTH`}}},
  }]),
  ...[["friends-visit-arrival","01FRE","JOMO","interior"],["fuku-translated-letter","01MEM","JOMO","interior"],["fuku-after-jimmy","01JIB","JOMO","interior"],["friends-visit-departure","01FRE","JOMO","interior"],["nozomi-park-call","01SKIA","JOMO","interior"],["nozomi-night-call","01GET","JOMO","interior"],["jimmy-morning-call","A0169","JOMO","interior"],["chai-home-recovery","A0173","JOMO","interior"],["post-chen-home","A0160","JOMO","interior"],["bank-savings","01BNK","JOMO","interior"],["travel-family","01EAR","JOMO","interior"],
    ["fuku-travel-funds","01MON","JOMO","interior"],["global-airfare","01MIT","DSKI","dski"],["asia-airfare","01ETU","DAZA","daza"],
    ["global-boat","01MIT","DSKI","dski"],["boat-ticket-purchase","01ETU","DAZA","daza"],["boat-ticket-collection","A0165","DAZA","daza"]].map(([part,resource,area,worldId])=>[`s1.${area.toLowerCase()}.${part}.scene`,{
    kind:"native-cutscene",area,durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-${part}`,packageId:part,worldId,storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId:`${resource}/${resource}.AUTH`}}},
  }]),
  ["s1.jhd0.dojo-friendship-memory.scene",{
    kind:"native-cutscene",area:"JHD0",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-dojo-friendship-memory",packageId:"hihy",worldId:"exterior",storyPresentation:true,
      activity:{slot:0,binding:{primaryPointer:388275,secondaryPointer:388280}}},
  }],
  ["s1.jomo.mirror-dream.scene",{
    kind:"native-cutscene",area:"JOMO",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-mirror-dream",packageId:"kkyb",worldId:"interior",storyPresentation:true,
      activity:{slot:51,binding:{primaryPointer:614200,secondaryPointer:614213}}},
  }],
  ["s1.jomo.phoenix-vision.scene",{
    kind:"native-cutscene",area:"JOMO",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-phoenix-vision",packageId:"kkya",worldId:"interior",storyPresentation:true,
      activity:{slot:50,binding:{primaryPointer:614163,secondaryPointer:614176}}},
  }],
  ["s1.jomo.lan-di-dream.scene",{
    kind:"native-cutscene",area:"JOMO",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-lan-di-dream",packageId:"kkyf",worldId:"interior",storyPresentation:true,
      activity:{slot:55,binding:{primaryPointer:614348,secondaryPointer:614361}}},
  }],
  ["s1.jomo.snow-dream.scene",{
    kind:"native-cutscene",area:"JOMO",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-snow-dream",packageId:"kkyc",worldId:"interior",storyPresentation:true,
      activity:{slot:52,binding:{primaryPointer:614237,secondaryPointer:614250}}},
  }],
  ...[["explanation",6],["theft-start",0],["pursuit",1],["scaffolding",2],["crane",3],["failure",4],["save-mirror",5],["hong-kong",7]].map(([part,slot])=>[`s1.ms08.mirror-meeting.${part}`,{
    kind:"native-cutscene",area:"MS08",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-mirror-meeting-${part}`,packageId:"mirror-meeting",worldId:"ms08",storyPresentation:true,
      activity:{slot,binding:{primaryPointer:0,secondaryPointer:0}}},
  }]),
  ["s1.jhd0.fuku-phoenix-mirror.scene",{
    kind:"native-cutscene",area:"JHD0",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-fuku-phoenix-mirror",packageId:"houo",worldId:"exterior",storyPresentation:true,
      activity:{slot:9,binding:{primaryPointer:394211,secondaryPointer:394224}}},
  }],
  ["s1.jomo.shenhua-warning.scene",{
    kind:"native-cutscene",area:"JOMO",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-shenhua-warning",packageId:"bebf",worldId:"interior",storyPresentation:true,
      program:{programId:"preview-s1-bebf-01",entryFunction:"$activity-sequence",area:"JOMO",worldId:"interior"}},
  }],
  ...[
    ["request",0,614074,614087], ["accept",1,614092,614105],
    ["decline",2,614110,614123], ["report",3,614247,614260],
  ].map(([part,slot,primaryPointer,secondaryPointer]) => [`s1.mfsy.hisaka-${part}.scene`, {
    kind:"native-cutscene", area:"MFSY", durableEffects:"forbidden", returnPlayerState:true,
    cutscene:{id:`story-s1-hisaka-${part}`,packageId:"hisaka-stand",worldId:"mfsy",storyPresentation:true,
      activity:{slot,binding:{primaryPointer,secondaryPointer}}},
  }]),
  ["s1.jomo.bad-ending.scene",{
    kind:"native-cutscene",area:"JOMO",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-bad-ending",packageId:"bad-ending",worldId:"interior",storyPresentation:true,
      program:{programId:"story-s1-jomo-bad-ending",entryFunction:"$activity-sequence",area:"JOMO",worldId:"interior"}},
  }],
  ["s1.jomo.nozomi-flowers.scene",{
    kind:"native-cutscene",area:"JOMO",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-nozomi-flowers",packageId:"nozomi-flowers",worldId:"interior",storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId:"01BTU/FLOWERS.AUTH"}}},
  }],
  ["s1.jomo.ine-family-crest.scene",{
    kind:"native-cutscene",area:"JOMO",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-ine-family-crest",packageId:"family-crest",worldId:"interior",storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId:"01136/CREST.AUTH"}}},
  }],
  ...[["introduction",0],["bodyguard",1]].map(([part,slot])=>[`s1.jd00.gui-zhang.${part}`,{
    kind:"native-cutscene",area:"JD00",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-gui-zhang-${part}`,packageId:"gui-zhang-street",worldId:"sakuragaoka",storyPresentation:true,
      activity:{slot,binding:{primaryPointer:0,secondaryPointer:0}}},
  }]),
  ...[["arrival",0],["remembrance",1],["phoenix-question",2]].map(([part,slot])=>[`s1.dkty.handguard.${part}`,{
    kind:"native-cutscene",area:"DKTY",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-bunkado-handguard-${part}`,packageId:"bunkado-handguard",worldId:"dkty",storyPresentation:true,
      activity:{slot,binding:{primaryPointer:0,secondaryPointer:0}}},
  }]),
  ...[["family-fuku","approach",0],["family-fuku","conversation",1],["family-ine","conversation",0]].map(([packageId,part,slot])=>[`s1.jhd0.${packageId}.${part}`,{
    kind:"native-cutscene",area:"JHD0",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-${packageId}-${part}`,packageId,worldId:"exterior",storyPresentation:true,
      // Borrow ordinal AUTH members; zero bindings explicitly do not claim
      // recovered native-owner selection.
      activity:{slot,binding:{primaryPointer:0,secondaryPointer:0}}},
  }]),
  ...[["plate",0,0x2ca34],["arrival",3,0x2ca6a],["lan-di",1,0x2ca46],["phoenix",2,0x2ca58]].map(([part,slot,primaryPointer])=>[`s1.ms08.master-chen.${part}`,{
    kind:"native-cutscene",area:"MS08",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-master-chen-${part}`,packageId:"master-chen",worldId:"ms08",storyPresentation:true,
      activity:{slot,binding:{primaryPointer,secondaryPointer:primaryPointer+13}}},
  }]),
  ["s1.d000.harbor-bus.boarding", {
    kind:"native-cutscene",area:"D000",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-harbor-bus",packageId:"buss",worldId:"dobuita",storyPresentation:true,
      // BUSS retains its original pointer binding (unlike normalized 01TEL).
      activity:{slot:16,binding:{primaryPointer:716815,secondaryPointer:716828}}},
  }],
  ["s1.d000.amihama-directory.scene", {
    kind:"native-cutscene",area:"D000",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-amihama-directory",packageId:"phone-book",worldId:"dobuita",storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId:"01TEL/SEQDATA0.AUTH"}}},
  }],
  ["s1.drsa.xia-letter-translation.scene", {
    kind:"native-cutscene",area:"DRSA",durableEffects:"forbidden",returnPlayerState:true,
    // TOKI is the original cinematic resource, DRSA the normal shop area.
    // This borrows its presentation, not its native room controller/state.
    cutscene:{id:"story-s1-xia-letter-translation",packageId:"toki",worldId:"drsa",storyPresentation:true,
      activity:{slot:0,binding:{primaryPointer:0x34f7,secondaryPointer:0x3504}}},
  }],
  ["s1.jhd0.fuku-letter-gate.scene", {
    kind:"native-cutscene",area:"JHD0",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-fuku-letter-gate",packageId:"tgma",worldId:"exterior",storyPresentation:true,
      activity:{slot:0,binding:{primaryPointer:0x601b8,secondaryPointer:0x601bd}}},
  }],
  ...[["fuku-resolve",2,0x5f167,0x5f16c],["ine-letter-invitation",3,0x5f16d,0x5f172]].map(([part,slot,primaryPointer,secondaryPointer])=>[`s1.jhd0.${part}.scene`,{
    kind:"native-cutscene",area:"JHD0",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-${part}`,packageId:"kakg",worldId:"exterior",storyPresentation:true,activity:{slot,binding:{primaryPointer,secondaryPointer}}},
  }]),
  ["s1.jomo.chinese-letter.scene", {
    kind:"native-cutscene",area:"JOMO",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-chinese-letter",packageId:"chinese-letter",worldId:"interior",storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId:"01CRY/LETTER.AUTH"}}},
  }],
  ["s1.tatq.charlie-introduction.scene", {
    kind:"native-cutscene",area:"TATQ",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-tattoo-introduction",packageId:"tattoo-introduction",worldId:"tatq",storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId:"TATQ_INTRO/INTRO.AUTH"}}},
  }],
  ["s1.tatq.charlie-aftermath.scene", {
    kind:"native-cutscene",area:"TATQ",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:"story-s1-tattoo-aftermath",packageId:"tattoo-aftermath",worldId:"tatq",storyPresentation:true,
      activity:{slot:0,binding:{kind:"map-embedded-slot",activityId:"TATQ_AFTERMATH/AFTERMATH.AUTH"}}},
  }],
  ["s1.d000.nozomi-after-parlor.scene", {
    kind: "native-cutscene", area: "D000", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: { id: "story-s1-nozomi-after-parlor", packageId: "ybhn", worldId: "dobuita",
      storyPresentation: true, activity: { slot: 27,
        binding: { primaryPointer: 0xaf8ae, secondaryPointer: 0xaf8bb } } },
  }],
  ...[["introduction",0,0xb138a,0xb1391],["trap",1,0xb1392,0xb1399]].map(([part,slot,primaryPointer,secondaryPointer])=>[`s1.d000.ambush.${part}`,{
    kind:"native-cutscene",area:"D000",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-parking-lot-${part}`,packageId:"drauth",worldId:"dobuita",storyPresentation:true,activity:{slot,binding:{primaryPointer,secondaryPointer}}},
  }]),
  ...[
    ["introduction",0,718875,718888],
    ["beer",1,718893,718906],
  ].map(([part,slot,primaryPointer,secondaryPointer])=>[`s1.heartbeats.alley.${part}`,{
    kind:"native-cutscene",area:"D000",durableEffects:"forbidden",returnPlayerState:true,
    cutscene:{id:`story-s1-heartbeats-${part}`,packageId:"story-heartbeats-alley",worldId:"dobuita",storyPresentation:true,
      activity:{slot,binding:{primaryPointer,secondaryPointer}}},
  }]),
  ...[
    ["introduction", 334785, 334798],
    ["fish", 334804, 334817],
    ["tofu", 334823, 334836],
  ].map(([part, primaryPointer, secondaryPointer]) => [`s1.ju00.first-kitten.${part}`, {
    kind: "native-cutscene", area: "JU00", durableEffects: "forbidden",
    ...(part==="introduction"?{retainPackageMusic:true}:{}),
    cutscene: { id: `story-s1-first-kitten-${part}`, packageId: "cata1", worldId: "yamanose",
      storyPresentation: true, ...(part==="introduction"?{handoffSequence:"s1.ju00.first-kitten.choice"}:{}),
      activity: { slot: 0, binding: { primaryPointer, secondaryPointer } } },
  }]),
  ["s1.jhd0.first-dojo.scene", {
    kind: "native-cutscene", area: "JHD0", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: { id: "story-s1-first-dojo", packageId: "first-dojo", worldId: "exterior",
      storyPresentation: true, activity: { slot: 0, binding: { primaryPointer: 0x5ee04, secondaryPointer: 0x5ee09 } } },
  }],
  ["s1.jomo.first-allowance.scene", {
    kind: "native-cutscene", area: "JOMO", durableEffects: "forbidden",
    cutscene: { id: "story-s1-first-allowance", packageId: "first-allowance", worldId: "interior",
      storyPresentation: true, activity: { slot: 35,
        binding: { kind: "map-embedded-slot", activityId: "01KOZ/SEQDATA35.AUTH" } } },
  }],
  ["d000.telephone-book.native", {
    kind: "native-object-interaction",
    area: "D000",
    objectTag: "TBK1",
    action: 1,
    durableEffects: "forbidden",
    programId: "disc1-d000-phone-book-0x6a49c",
    source: "D000 persistent owner 0x69b14 > TBK1 > 0x6a49c",
  }],
  ["s2.ar01.opening.scene", {
    kind: "native-cutscene", area: "AR01", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-opening", game: "s2", packageId: "shenmue2/opening-arrival",
      worldId: "s2ar01", storyPresentation: true,
      activity: { slot: 2, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.ar02.bag-theft.scene", {
    kind: "native-cutscene", area: "AR02", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-bag-theft", game: "s2", packageId: "shenmue2/bag-theft",
      worldId: "s2ar02", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.ar02.wong-chase.scene", {
    kind: "native-cutscene", area: "AR02", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-wong-chase", game: "s2", packageId: "shenmue2/wong-chase",
      worldId: "s2ar02", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wsy0.guest-house.scene", {
    kind: "native-cutscene", area: "WSY0", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-guest-house", game: "s2", packageId: "shenmue2/guest-house",
      worldId: "s2wsy0", storyPresentation: true,
      activity: { slot: 2, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wka0.yan-tin.scene", {
    kind: "native-cutscene", area: "WKA0", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-yan-tin", game: "s2", packageId: "shenmue2/yan-tin",
      worldId: "s2wka0", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wb01.man-mo-temple.scene", {
    kind: "native-cutscene", area: "WB01", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-man-mo-temple", game: "s2", packageId: "shenmue2/man-mo-temple",
      worldId: "s2wb01", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wta0.da-yuan.scene", {
    kind: "native-cutscene", area: "WTA0", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-da-yuan", game: "s2", packageId: "shenmue2/da-yuan",
      worldId: "s2wta0", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wk00.wude-jianmin.scene", {
    kind: "native-cutscene", area: "WK00", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-wude-jianmin", game: "s2", packageId: "shenmue2/wude-jianmin",
      worldId: "s2wk00", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wn00.wude-zhangyu.scene", {
    kind: "native-cutscene", area: "WN00", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-wude-zhangyu", game: "s2", packageId: "shenmue2/wude-zhangyu",
      worldId: "s2wn00", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wesm.wude-zhoushan.scene", {
    kind: "native-cutscene", area: "WESM", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-wude-zhoushan", game: "s2", packageId: "shenmue2/wude-zhoushan",
      worldId: "s2wesm", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wk00.wude-guixiang.scene", {
    kind: "native-cutscene", area: "WK00", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-wude-guixiang", game: "s2", packageId: "shenmue2/wude-guixiang",
      worldId: "s2wk00", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wb01.man-mo-chores.scene", {
    kind: "native-cutscene", area: "WB01", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-man-mo-chores", game: "s2", packageId: "shenmue2/man-mo-chores",
      worldId: "s2wb01", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wta0.da-yuan-ending.scene", {
    kind: "native-cutscene", area: "WTA0", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-da-yuan-ending", game: "s2", packageId: "shenmue2/da-yuan-ending",
      worldId: "s2wta0", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.wt00.chawan-sign.scene", {
    kind: "native-cutscene", area: "WT00", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-chawan-sign", game: "s2", packageId: "shenmue2/chawan-sign",
      worldId: "s2wt00", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d2wbbk.airing-books.scene", {
    kind: "native-cutscene", area: "WBBK", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-airing-books", game: "s2", packageId: "shenmue2/airing-books",
      worldId: "s2d2wbbk", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d2tofb.man-mo-bistro.scene", {
    kind: "native-cutscene", area: "TOFB", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-man-mo-bistro", game: "s2", packageId: "shenmue2/man-mo-bistro",
      worldId: "s2d2tofb", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d2ab00.beverly-hills-wharf.scene", {
    kind: "native-cutscene", area: "AB00", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-beverly-hills-wharf", game: "s2", packageId: "shenmue2/beverly-hills-wharf",
      worldId: "s2d2ab00", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d2ak00.ren-of-the-heavens.scene", {
    kind: "native-cutscene", area: "AK00", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-ren-of-the-heavens", game: "s2", packageId: "shenmue2/ren-of-the-heavens",
      worldId: "s2d2ak00", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d3q100.kowloon-arrival.scene", {
    kind: "native-cutscene", area: "Q100", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-kowloon-arrival", game: "s2", packageId: "shenmue2/kowloon-arrival",
      worldId: "s2d3q100", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d3qrr0.kowloon-rens-hideout.scene", {
    kind: "native-cutscene", area: "QRR0", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-kowloon-rens-hideout", game: "s2", packageId: "shenmue2/kowloon-rens-hideout",
      worldId: "s2d3qrr0", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d3qedj.kowloon-yuans-room.scene", {
    kind: "native-cutscene", area: "QEDJ", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-kowloon-yuans-room", game: "s2", packageId: "shenmue2/kowloon-yuans-room",
      worldId: "s2d3qedj", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d3qdkj.kowloon-yuanda-zhu.scene", {
    kind: "native-cutscene", area: "QDKJ", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-kowloon-yuanda-zhu", game: "s2", packageId: "shenmue2/kowloon-yuanda-zhu",
      worldId: "s2d3qdkj", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d3qfrr.kowloon-yellow-head-rooftop.scene", {
    kind: "native-cutscene", area: "QFRR", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-kowloon-yellow-head-rooftop", game: "s2", packageId: "shenmue2/kowloon-yellow-head-rooftop",
      worldId: "s2d3qfrr", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d4krh1.guilin-langhuishan.scene", {
    kind: "native-cutscene", area: "KRH1", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-guilin-langhuishan", game: "s2", packageId: "shenmue2/guilin-langhuishan",
      worldId: "s2d4krh1", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d4kww1.guilin-path-to-bailu.scene", {
    kind: "native-cutscene", area: "KWW1", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-guilin-path-to-bailu", game: "s2", packageId: "shenmue2/guilin-path-to-bailu",
      worldId: "s2d4kww1", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
  ["s2.d4ksh1.guilin-shenhuas-house.scene", {
    kind: "native-cutscene", area: "KSH1", durableEffects: "forbidden", returnPlayerState: true,
    cutscene: {
      id: "story-s2-guilin-shenhuas-house", game: "s2", packageId: "shenmue2/guilin-shenhuas-house",
      worldId: "s2d4ksh1", storyPresentation: true,
      activity: { slot: 0, binding: { primaryPointer: 0, secondaryPointer: 0 } },
    },
  }],
]);

function closedDoorMotionCueSequences({ selector, target, requestWord, sourceOffset }) {
  const sequenceId = `d000.door.${selector}.closed-check`;
  return [
    [`${sequenceId}.start`, {
      kind: "actor-motion-cue-start",
      sequenceId,
      area: "D000",
      actorCode: "AKIR",
      executable: true,
      source: `D000 MAPINFO ${sourceOffset} with XMPT helper 0x6faa0`,
      alignment: {
        target,
        requestWord,
        requestDword: 594,
        stateSelector: 0,
        motion: {
          request: 594,
          name: "AKI_AKI_BASE",
          motionFile: null,
        },
      },
      motion: {
        actorCode: "AKIR",
        request: 28677,
        parameters: [-1, -1, 40, 1.2000000476837158],
        name: "AKI_HITORIGOTO_R_RYURIHATUTEN",
        motionFile: "M_D000.MOTN",
      },
      cues: [58, 82].map(phase => ({
        phase,
        commandHex: "a9054200",
        bank: "f1dobuit",
        extension: "wav",
      })),
      dialoguePhase: 150,
    }],
    [`${sequenceId}.finish`, {
      kind: "actor-motion-cue-finish",
      sequenceId,
      area: "D000",
      executable: true,
      source: `D000 MAPINFO ${sourceOffset} motion-status cleanup`,
    }],
  ];
}

// These records preserve the native coroutine relationship as well as its
// individual operations. The answer and hang-up helpers run concurrently with
// the main dialogue coroutine; the authored hang-up command joins that already
// running timeline instead of starting a new delay after the dialogue.
//
// A sequence remains non-executable until every consequential player-visible
// operation has a proven Babylon adapter.
const SEQUENCES = new Map([
  ...authoredScenes.scenes.flatMap(scene => [
    [`${scene.id}.start`, { kind: scene.continuesPrevious?"scene-staging-transition":"scene-staging-start", area: scene.area, scene, executable: true }],
    [`${scene.id}.finish`, { kind: "scene-staging-finish", area: scene.area, scene, executable: true }],
    ...(scene.dialogueCues || []).map(cue=>[
      `${scene.id}.cue-${cue.voiceId.toLowerCase()}`, {kind:"scene-staging-dialogue-cue",area:scene.area,scene,atSeconds:cue.atSeconds,executable:true},
    ]),
    ...(scene.dialogueCueSeconds ? [[`${scene.id}.dialogue-cue`, { kind: "scene-staging-dialogue-cue", area: scene.area, scene, executable: true }]] : []),
  ]),
  ["d000.door.1.closed-check.start", {
    kind: "actor-motion-cue-start",
    sequenceId: "d000.door.1.closed-check",
    area: "D000",
    actorCode: "AKIR",
    executable: true,
    source: "D000 MAPINFO 0x74874 with side-aware XMPT helper 0x74df4 > 0x6fba0",
    alignment: {
      selector: {
        kind: "native-actor-axis-threshold",
        actorCode: "AKIR",
        axis: "x",
        comparison: "greater-than",
        threshold: 0,
        whenTrue: {
          target: [-40.03379821777344, 0.07999999821186066, 74.68450164794922],
          requestWord: 3276,
          requestDword: 0x00000612,
        },
        whenFalse: {
          target: [-40.913700103759766, 0.07999999821186066, 75.03309631347656],
          requestWord: 3276,
          requestDword: 0x80000612,
        },
      },
      stateSelector: 0,
      motion: {
        request: 1554,
        name: "AKI_AKANAI_HIKIDO_F",
        motionFile: null,
      },
    },
    timing: {
      kind: "post-alignment-ticks",
      tickRate: 30,
      dialogueTick: 120,
    },
    cues: [56, 78].map(tick => ({
      tick,
      commandHex: "a9054200",
      bank: "f1dobuit",
      extension: "wav",
    })),
  }],
  ["d000.door.1.closed-check.finish", {
    kind: "actor-motion-cue-finish",
    sequenceId: "d000.door.1.closed-check",
    area: "D000",
    executable: true,
    source: "D000 MAPINFO 0x74d50 interaction cleanup after the completed XMPT timeline",
  }],
  ...closedDoorMotionCueSequences({
    selector: 51,
    target: [6.452099800109863, 0.07000000029802322, 84.81649780273438],
    requestWord: 58254,
    sourceOffset: "0x7507c",
  }),
  ...closedDoorMotionCueSequences({
    selector: 61,
    target: [-19.149999618530273, 0.07240000367164612, 72.97000122070312],
    requestWord: 1820,
    sourceOffset: "0x7557c",
  }),
  ["jomo.telephone.ring.sa1093", {
    kind: "telephone-ring",
    area: "JOMO",
    executable: true,
    source: "JOMO MAPINFO 0x7dd1c",
    tickRate: 30,
    cues: [
      { tick: 0, commandHex: "a9056500", bank: "f1omoyaa", extension: "wav" },
      { tick: 90, commandHex: "a9056500", bank: "f1omoyaa", extension: "wav" },
    ],
  }],
  ["jomo.telephone.answer.sa1093.first", {
    kind: "telephone-call-start",
    callId: "jomo.telephone.sa1093.first",
    area: "JOMO",
    executable: true,
    source: "JOMO MAPINFO 0x7dcae with child helpers 0x7dada and 0x7dc3c",
    tickRate: 30,
    motion: {
      actorCode: "AKIR", request: 8254, parameters: [-1, -1, -1, 1],
      name: "AKI_DERU_DENWA_A_GORODENWA_F",
      motionFile: "M_JOMO.MOTN",
      sourceFormat: "COMMON01.PKS::M_JOMO.MOTN",
      nativeRegistry: {
        lowerExclusive: 0x2000,
        upperExclusive: 0x2046,
        index: 61,
      },
      adapterStatus: "exact-source-clip-packaged",
    },
    answer: {
      tick: 123,
      sound: { commandHex: "ab060000", bank: "f1omoyaa", extension: "wav" },
      receiver: JOMO_TELEPHONE_RECEIVER,
    },
    hangup: {
      tick: 904,
      sound: { commandHex: "ab060100", bank: "f1omoyaa", extension: "wav" },
    },
    dialogueLeadInTicks: 150,
  }],
  ["jomo.telephone.answer.sa1093.later", {
    kind: "telephone-call-start",
    callId: "jomo.telephone.sa1093.later",
    area: "JOMO",
    executable: true,
    source: "JOMO MAPINFO 0x7cf2c with child helpers 0x7dada and 0x7dc3c",
    tickRate: 30,
    motion: {
      actorCode: "AKIR", request: 8255, parameters: [-1, -1, -1, 1],
      name: "AKI_DERU_DENWA_B_GORODENWA_F",
      motionFile: "M_JOMO.MOTN",
      sourceFormat: "COMMON01.PKS::M_JOMO.MOTN",
      nativeRegistry: {
        lowerExclusive: 0x2000,
        upperExclusive: 0x2046,
        index: 62,
      },
      adapterStatus: "exact-source-clip-packaged",
    },
    answer: {
      tick: 145,
      sound: { commandHex: "ab060000", bank: "f1omoyaa", extension: "wav" },
      receiver: JOMO_TELEPHONE_RECEIVER,
    },
    hangup: {
      tick: 850,
      sound: { commandHex: "ab060100", bank: "f1omoyaa", extension: "wav" },
    },
    dialogueLeadInTicks: 170,
  }],
  ...["first", "later"].map(variant => [
    `jomo.telephone.hangup.sa1093.${variant}`,
    {
      kind: "telephone-call-finish",
      callId: `jomo.telephone.sa1093.${variant}`,
      area: "JOMO",
      executable: true,
      source: "JOMO MAPINFO child helper 0x7dc3c, joined by the main coroutine",
      behavior: "join-active-call-timeline",
    },
  ]),
]);

function requireExactCapabilities(kind, catalog) {
  const declared = new Set(commandRegistry.capabilities
    .filter(capability => capability.kind === kind)
    .map(capability => capability.identifier));
  if (
    declared.size !== catalog.size
    || [...catalog.keys()].some(identifier => !declared.delete(identifier))
    || declared.size !== 0
  ) {
    throw new Error(`script ${kind} capability registry does not match Babylon catalog`);
  }
}

requireExactCapabilities("camera", CAMERAS);
requireExactCapabilities("motion", PLAYER_MOTIONS);
requireExactCapabilities("sequence", SEQUENCES);
requireExactCapabilities("activity", ACTIVITIES);

const implementedPresentationCommands = new Set([
  "play_player_motion", "look_at_actor", "clear_actor_look", "start_camera",
  "stop_camera", "play_sequence", "start_activity",
]);
const declaredPresentationCommands = new Set(commandRegistry.entries
  .filter(entry => entry.authority === "server-orchestrated-presentation")
  .map(entry => entry.name));
if (
  implementedPresentationCommands.size !== declaredPresentationCommands.size
  || [...implementedPresentationCommands].some(name => !declaredPresentationCommands.delete(name))
  || declaredPresentationCommands.size !== 0
) {
  throw new Error("script presentation command registry does not match Babylon runtime");
}

function clone(value) {
  return value ? structuredClone(value) : null;
}

export function scriptEventPlayerMotionDefinitions() {
  const motions = [
    ...PLAYER_MOTIONS.values(),
    ...[...SEQUENCES.values()].flatMap(sequence => (
      [
        ...(sequence.alignment?.motion
          ? [{ actorCode: sequence.actorCode, ...sequence.alignment.motion }]
          : []),
        ...(sequence.motion ? [sequence.motion] : []),
      ]
    )),
  ];
  const byRequest = new Map();
  for (const motion of motions) {
    if (
      motion.actorCode !== "AKIR"
      || !Number.isInteger(motion.request)
      || typeof motion.name !== "string"
      || !motion.name
      || !(motion.motionFile === null || typeof motion.motionFile === "string")
    ) {
      throw new Error("script event player motion catalog is incomplete");
    }
    const definition = Object.freeze({
      request: motion.request,
      name: motion.name,
      motionFile: motion.motionFile,
    });
    const existing = byRequest.get(motion.request);
    if (existing && (
      existing.name !== definition.name
      || existing.motionFile !== definition.motionFile
    )) {
      throw new Error(`script event motion request ${motion.request} is ambiguous`);
    }
    byRequest.set(motion.request, definition);
  }
  return Object.freeze([...byRequest.values()]);
}

export class ScriptEventPresentationCatalog {
  camera(id) {
    return clone(CAMERAS.get(id));
  }

  playerMotion(id) {
    return clone(PLAYER_MOTIONS.get(id));
  }

  sequence(id) {
    return clone(SEQUENCES.get(id));
  }

  activity(id) {
    return clone(ACTIVITIES.get(id));
  }

  nativeActivityEntries() {
    return [...ACTIVITIES.entries()].filter(([, activity]) => activity.kind === "native-cutscene")
      .map(([id, activity]) => [id, clone(activity)]);
  }
}

export function createScriptEventPresentationCatalog() {
  return new ScriptEventPresentationCatalog();
}

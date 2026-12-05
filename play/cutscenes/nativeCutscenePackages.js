import { runtimeAssetGroup, runtimeAssets, runtimeAssetUrl } from "../../src/RuntimeAssets.js";
import { INTRODUCTION_ENVIRONMENTS } from "./IntroductionEnvironments.js";
import { bindNativeCutsceneFacialAssets } from "./NativeCutsceneFacialAssets.js";
import goroJobLeadManifest from "../assets/harbor/goro-job-lead/manifest.json";
import chickenRaceManifest from "../assets/harbor/chicken-race/manifest.json";
import chickenRaceAudio from "../../public/audio/world/chicken-race/manifest.json";
import charlieHarborManifest from "../assets/harbor/charlie-harbor-interrogation/manifest.json";
import goroTrapManifest from "../assets/harbor/goro-trap-aftermath/manifest.json";
import goroMaiManifest from "../assets/harbor/goro-mai-marriage/manifest.json";
import goroMaiAudio from "../../public/audio/world/goro-mai-marriage/manifest.json";
import warningLetterManifest from "../assets/harbor/warning-letter/manifest.json";
import warningLetterAudio from "../../public/audio/world/warning-letter/manifest.json";
import chenWarningManifest from "../assets/harbor/chen-warning/manifest.json";
import chenWarningAudio from "../../public/audio/world/chen-warning/manifest.json";
import sailorIntroManifest from "../assets/harbor/sailor-chase-intro/manifest.json";
import sailorIntroAudio from "../../public/audio/world/sailor-chase-intro/manifest.json";
import sailorTonyManifest from "../assets/harbor/sailor-chase-tony/manifest.json";
import sailorTonyAudio from "../../public/audio/world/sailor-chase-tony/manifest.json";
import sailorSmithManifest from "../assets/harbor/sailor-chase-smith/manifest.json";
import sailorSmithAudio from "../../public/audio/world/sailor-chase-smith/manifest.json";
import goroTrapAudio from "../../public/audio/world/goro-trap-aftermath/manifest.json";
import markLongZhaManifest from "../assets/harbor/mark-long-zha/manifest.json";
import markLongZhaAudio from "../../public/audio/world/mark-long-zha/manifest.json";
import charlieHarborAudio from "../../public/audio/world/charlie-harbor-interrogation/manifest.json";
import goroJobLeadAudio from "../../public/audio/world/goro-job-lead/manifest.json";
import goroJobAppointmentManifest from "../assets/harbor/goro-job-appointment/manifest.json";
import goroJobAppointmentAudio from "../../public/audio/world/goro-job-appointment/manifest.json";
import yadaJobInterviewManifest from "../assets/harbor/yada-job-interview/manifest.json";
import yadaJobInterviewAudio from "../../public/audio/world/yada-job-interview/manifest.json";
import markJobIntroductionManifest from "../assets/harbor/mark-job-introduction/manifest.json";
import markJobIntroductionAudio from "../../public/audio/world/mark-job-introduction/manifest.json";
import markLunchIntroManifest from "../assets/harbor/mark-lunch-intro/manifest.json";
import markLunchIntroAudio from "../../public/audio/world/mark-lunch-intro/manifest.json";
import markLunchAftermathManifest from "../assets/harbor/mark-lunch-aftermath/manifest.json";
import markLunchAftermathAudio from "../../public/audio/world/mark-lunch-aftermath/manifest.json";
import afterWorkGoroManifest from "../assets/harbor/after-work-goro/manifest.json";
import afterWorkGoroAudio from "../../public/audio/world/after-work-goro/manifest.json";
import workdayLunchManifest from "../assets/harbor/workday-lunch/manifest.json";
import nozomiPhotoIntroManifest from "../assets/harbor/nozomi-photo-intro/manifest.json";
import nozomiPhotoIntroAudio from "../../public/audio/world/nozomi-photo-intro/manifest.json";
import nozomiPhotoEndingManifest from "../assets/harbor/nozomi-photo-ending/manifest.json";
import nozomiPhotoEndingAudio from "../../public/audio/world/nozomi-photo-ending/manifest.json";
import markAfterWorkIntroManifest from "../assets/harbor/mark-after-work-intro/manifest.json";
import markAfterWorkIntroAudio from "../../public/audio/world/mark-after-work-intro/manifest.json";
import markAfterWorkAftermathManifest from "../assets/harbor/mark-after-work-aftermath/manifest.json";
import markAfterWorkAftermathAudio from "../../public/audio/world/mark-after-work-aftermath/manifest.json";
import markBrotherManifest from "../assets/harbor/mark-brother-explanation/manifest.json";
import markBrotherAudio from "../../public/audio/world/mark-brother-explanation/manifest.json";
import nativeActivityActorManifest from "../data/events/nativeActivityActors.json";
import allowanceManifest from "../assets/hazuki/first-allowance/manifest.json";
import allowanceAudio from "../../public/audio/world/first-allowance/manifest.json";
import chineseLetterManifest from "../assets/hazuki/chinese-letter/manifest.json";
import chineseLetterAudio from "../../public/audio/world/chinese-letter/manifest.json";
import tattooIntroductionManifest from "../assets/dobuita/tattoo-introduction/manifest.json";
import tattooIntroductionAudio from "../../public/audio/world/tattoo-introduction/manifest.json";
import tattooAftermathManifest from "../assets/dobuita/tattoo-aftermath/manifest.json";
import tattooAftermathAudio from "../../public/audio/world/tattoo-aftermath/manifest.json";
import firstDojoAudio from "../../public/audio/world/first-dojo/manifest.json";
import firstDojoStaging from "../data/first-dojo-staging.generated.json";
import op00ActivityActorManifest from "../data/events/op00ActivityActors.json";
import op00AssetInventory from "../assets/introduction/op00/asset-inventory.generated.json";
import op00ActivityManifest from "../assets/introduction/op00/manifest.json";
import op00MailManifest from "../assets/introduction/op00-mail/manifest.json";
import op00DreamManifest from "../assets/introduction/op00-dream/manifest.json";
import op00MailAudio from "../../public/audio/world/op00-mail/manifest.json";
import op00DreamAudio from "../../public/audio/world/op00-dream/manifest.json";
import drauthActivityManifest from "../assets/dobuita/drauth/manifest.json";
import nativeFaceManifest from "../assets/cutscenes/native-faces/manifest.generated.json";
import drauthAudioManifest from "../../public/audio/world/drauth/manifest.json";
import yq14ActivityManifest from "../assets/dobuita/yq14/manifest.json";
import yq14AudioManifest from "../../public/audio/world/yq14/manifest.json";
import ybhnActivityManifest from "../assets/dobuita/ybhn/manifest.json";
import ybhnAudioManifest from "../../public/audio/world/ybhn/manifest.json";
import djhnActivityManifest from "../assets/dobuita/djhn/manifest.json";
import djhnAudioManifest from "../../public/audio/world/djhn/manifest.json";
import d0w0ActivityManifest from "../assets/dobuita/d0w0/manifest.json";
import d0w0AudioManifest from "../../public/audio/world/d0w0/manifest.json";
import dnozActivityManifest from "../assets/sakuragaoka/dnoz/manifest.json";
import dnozAudioManifest from "../../public/audio/world/dnoz/manifest.json";
import dnozSkiActivityManifest from "../assets/sakuragaoka/dnoz-ski/manifest.json";
import dnozSkiAudioManifest from "../../public/audio/world/dnoz-ski/manifest.json";
import jhw0ActivityManifest from "../assets/hazuki/jhw0/manifest.json";
import jhw0AudioManifest from "../../public/audio/world/jhw0/manifest.json";
import tgmaActivityManifest from "../assets/hazuki/tgma/manifest.json";
import tgmaAudioManifest from "../../public/audio/world/tgma/manifest.json";
import mskaActivityManifest from "../assets/hazuki/mska/manifest.json";
import mskaAudioManifest from "../../public/audio/world/mska/manifest.json";
import kakgActivityManifest from "../assets/hazuki/kakg/manifest.json";
import kakgFukuAudioManifest from "../../public/audio/world/kakg-fuku/manifest.json";
import kakgIneAudioManifest from "../../public/audio/world/kakg-ine/manifest.json";
import hihyActivityManifest from "../assets/hazuki/hihy/manifest.json";
import hihyAudioManifest from "../../public/audio/world/hihy/manifest.json";
import bussActivityManifest from "../assets/dobuita/buss/manifest.json";
import bussAudioManifest from "../../public/audio/world/buss/manifest.json";
import bebfActivityManifest from "../assets/hazuki/bebf/manifest.json";
import bebfAudioManifest from "../../public/audio/world/bebf/manifest.json";
import sakrActivityManifest from "../assets/yd01/sakr/manifest.json";
import sakrAudioManifest from "../../public/audio/world/sakr/manifest.json";
import childhoodMealManifest from "../assets/hazuki/childhood-meal/manifest.json";
import childhoodMealAudio from "../../public/audio/world/childhood-meal/manifest.json";
import cherryMemoryManifest from "../assets/hazuki/cherry-memory/manifest.json";
import houoActivityManifest from "../assets/hazuki/houo/manifest.json";
import houoAudioManifest from "../../public/audio/world/houo/manifest.json";
import tokiActivityManifest from "../assets/dobuita/toki/manifest.json";
import tokiAudioManifest from "../../public/audio/world/toki/manifest.json";
import phoneBookManifest from "../assets/dobuita/phone-book/manifest.json";
import phoneBookAudio from "../../public/audio/world/phone-book/manifest.json";
import masterChenManifest from "../assets/harbor/master-chen/manifest.json";
import masterChenAudio from "../../public/audio/world/master-chen/manifest.json";
import mirrorMeetingManifest from "../assets/harbor/mirror-meeting/manifest.json";
import mirrorMeetingAudio from "../../public/audio/world/mirror-meeting/manifest.json";
import fukuLetterManifest from "../assets/hazuki/fuku-translated-letter/manifest.json";
import fukuLetterAudio from "../../public/audio/world/fuku-translated-letter/manifest.json";
import fukuJimmyManifest from "../assets/hazuki/fuku-after-jimmy/manifest.json";
import fukuJimmyAudio from "../../public/audio/world/fuku-after-jimmy/manifest.json";
import postChenHomeManifest from "../assets/hazuki/post-chen-home/manifest.json";
import postChenHomeAudio from "../../public/audio/world/post-chen-home/manifest.json";
import bankSavingsManifest from "../assets/hazuki/bank-savings/manifest.json";
import bankSavingsAudio from "../../public/audio/world/bank-savings/manifest.json";
import travelFamilyManifest from "../assets/hazuki/travel-family/manifest.json";
import travelFamilyAudio from "../../public/audio/world/travel-family/manifest.json";
import fukuTravelFundsManifest from "../assets/hazuki/fuku-travel-funds/manifest.json";
import fukuTravelFundsAudio from "../../public/audio/world/fuku-travel-funds/manifest.json";
import globalAirfareManifest from "../assets/dobuita/global-airfare/manifest.json";
import globalAirfareAudio from "../../public/audio/world/global-airfare/manifest.json";
import asiaAirfareManifest from "../assets/dobuita/asia-airfare/manifest.json";
import asiaAirfareAudio from "../../public/audio/world/asia-airfare/manifest.json";
import globalBoatManifest from "../assets/dobuita/global-boat/manifest.json";
import globalBoatAudio from "../../public/audio/world/global-boat/manifest.json";
import boatPurchaseManifest from "../assets/dobuita/boat-ticket-purchase/manifest.json";
import boatPurchaseAudio from "../../public/audio/world/boat-ticket-purchase/manifest.json";
import boatCollectionManifest from "../assets/dobuita/boat-ticket-collection/manifest.json";
import boatCollectionAudio from "../../public/audio/world/boat-ticket-collection/manifest.json";
import jimmyCallManifest from "../assets/hazuki/jimmy-morning-call/manifest.json";
import jimmyCallAudio from "../../public/audio/world/jimmy-morning-call/manifest.json";
import chaiHomeRecoveryManifest from "../assets/hazuki/chai-home-recovery/manifest.json";
import chaiHomeRecoveryAudio from "../../public/audio/world/chai-home-recovery/manifest.json";
import nozomiCallManifest from "../assets/hazuki/nozomi-night-call/manifest.json";
import nozomiCallAudio from "../../public/audio/world/nozomi-night-call/manifest.json";
import nozomiParkCallManifest from "../assets/hazuki/nozomi-park-call/manifest.json";
import nozomiParkCallAudio from "../../public/audio/world/nozomi-park-call/manifest.json";
import friendsVisitArrivalManifest from "../assets/hazuki/friends-visit-arrival/manifest.json";
import friendsVisitArrivalAudio from "../../public/audio/world/friends-visit-arrival/manifest.json";
import friendsVisitDepartureManifest from "../assets/hazuki/friends-visit-departure/manifest.json";
import friendsVisitDepartureAudio from "../../public/audio/world/friends-visit-departure/manifest.json";
import harborBusArrivalManifest from "../assets/harbor/bus-arrival/manifest.json";
import harborBusArrivalAudio from "../../public/audio/world/harbor-bus-arrival/manifest.json";
import nozomiParkConfessionManifest from "../assets/sakuragaoka/nozomi-park-story/confession.json";
import nozomiParkTearsManifest from "../assets/sakuragaoka/nozomi-park-story/tears.json";
import nozomiMotorcycleManifest from "../assets/sakuragaoka/nozomi-motorcycle/manifest.json";
import nozomiMotorcycleAudio from "../../public/audio/world/nozomi-motorcycle/manifest.json";
import nozomiRescueManifest from "../assets/harbor/nozomi-rescue/manifest.json";
import nozomiRescueAudio from "../../public/audio/world/nozomi-rescue/manifest.json";
import nozomiHomeManifest from "../assets/harbor/nozomi-home/manifest.json";
import nozomiHomeAudio from "../../public/audio/world/nozomi-home/manifest.json";
import finalMeditationManifest from "../assets/hazuki/final-meditation/manifest.json";
import finalMeditationAudio from "../../public/audio/world/final-meditation/manifest.json";
import tomLunchManifest from "../assets/harbor/tom-lunch-invitation/manifest.json";
import tomLunchAudio from "../../public/audio/world/tom-lunch-invitation/manifest.json";
import yadaDismissalManifest from "../assets/harbor/yada-dismissal/manifest.json";
import yadaDismissalAudio from "../../public/audio/world/yada-dismissal/manifest.json";
import tomLessonManifest from "../assets/harbor/tom-lesson/manifest.json";
import tomLessonAudio from "../../public/audio/world/tom-lesson/manifest.json";
import tomFarewellManifest from "../assets/harbor/tom-farewell/manifest.json";
import tomFarewellAudio from "../../public/audio/world/tom-farewell/manifest.json";
import tomPlaneManifest from "../assets/harbor/tom-plane/manifest.json";
import tomPlaneAudio from "../../public/audio/world/tom-plane/manifest.json";
import finalConfrontationManifest from "../assets/harbor/final-confrontation/manifest.json";
import finalConfrontationAudio from "../../public/audio/world/final-confrontation/manifest.json";
import terryRetreatManifest from "../assets/harbor/terry-retreat/manifest.json";
import terryRetreatAudio from "../../public/audio/world/terry-retreat/manifest.json";
import finalEncirclementManifest from "../assets/harbor/final-encirclement/manifest.json";
import finalEncirclementAudio from "../../public/audio/world/final-encirclement/manifest.json";
import terryFinalIntroManifest from "../assets/harbor/terry-final-intro/manifest.json";
import terryFinalIntroAudio from "../../public/audio/world/terry-final-intro/manifest.json";
import terryFinalSuccessManifest from "../assets/harbor/terry-final-success/manifest.json";
import terryFinalSuccessAudio from "../../public/audio/world/terry-final-success/manifest.json";
import terryInterrogationManifest from "../assets/harbor/terry-interrogation/manifest.json";
import terryInterrogationAudio from "../../public/audio/world/terry-interrogation/manifest.json";
import guiAfterBattleManifest from "../assets/harbor/gui-after-battle/manifest.json";
import guiAfterBattleAudio from "../../public/audio/world/gui-after-battle/manifest.json";
import familyDepartureManifest from "../assets/hazuki/family-departure/manifest.json";
import familyDepartureAudio from "../../public/audio/world/family-departure/manifest.json";
import swallowLessonManifest from "../assets/harbor/swallow-lesson/manifest.json";
import swallowLessonAudio from "../../public/audio/world/swallow-lesson/manifest.json";
import finalChaiIntroManifest from "../assets/harbor/final-chai-intro/manifest.json";
import finalChaiIntroAudio from "../../public/audio/world/final-chai-intro/manifest.json";
import finalChaiInterrogationManifest from "../assets/harbor/final-chai-interrogation/manifest.json";
import finalChaiInterrogationAudio from "../../public/audio/world/final-chai-interrogation/manifest.json";
import finalChaiCounterManifest from "../assets/harbor/final-chai-counter/manifest.json";
import finalChaiCounterAudio from "../../public/audio/world/final-chai-counter/manifest.json";
import chenIntroductionLetterManifest from "../assets/harbor/chen-introduction-letter/manifest.json";
import chenIntroductionLetterAudio from "../../public/audio/world/chen-introduction-letter/manifest.json";
import nozomiAmuletManifest from "../assets/harbor/nozomi-amulet/manifest.json";
import nozomiAmuletAudio from "../../public/audio/world/nozomi-amulet/manifest.json";
import shipBoardingManifest from "../assets/harbor/ship-boarding/manifest.json";
import shipBoardingAudio from "../../public/audio/world/ship-boarding/manifest.json";
import shipSailingManifest from "../assets/harbor/ship-sailing/manifest.json";
import shipSailingAudio from "../../public/audio/world/ship-sailing/manifest.json";
import chaiIntroManifest from "../assets/dobuita/chai-intro/manifest.json";
import chaiIntroAudio from "../../public/audio/world/chai-intro/manifest.json";
import chaiVictoryManifest from "../assets/dobuita/chai-victory/manifest.json";
import chaiVictoryAudio from "../../public/audio/world/chai-victory/manifest.json";
import chaiRescueManifest from "../assets/dobuita/chai-rescue/manifest.json";
import chaiRescueAudio from "../../public/audio/world/chai-rescue/manifest.json";
import jimmyKnockManifest from "../assets/dobuita/jimmy-knock/manifest.json";
import jimmyKnockAudio from "../../public/audio/world/jimmy-knock/manifest.json";
import jimmyCaughtManifest from "../assets/dobuita/jimmy-caught/manifest.json";
import jimmyCaughtAudio from "../../public/audio/world/jimmy-caught/manifest.json";
import jimmyEscapedManifest from "../assets/dobuita/jimmy-escaped/manifest.json";
import jimmyEscapedAudio from "../../public/audio/world/jimmy-escaped/manifest.json";
import jimmyInterrogationManifest from "../assets/dobuita/jimmy-interrogation/manifest.json";
import jimmyInterrogationAudio from "../../public/audio/world/jimmy-interrogation/manifest.json";
import familyFukuManifest from "../assets/hazuki/family-fuku/manifest.json";
import familyFukuAudio from "../../public/audio/world/family-fuku/manifest.json";
import dobuitaNightfallManifest from "../assets/everyday/dobuita-nightfall/manifest.json";
import sakuragaokaNightfallManifest from "../assets/everyday/sakuragaoka-nightfall/manifest.json";
import dobuitaVendingEncounterManifest from "../assets/everyday/dobuita-vending-encounter/manifest.json";
import harborBusBoardingManifest from "../assets/everyday/harbor-bus-boarding/manifest.json";
import familyIneManifest from "../assets/hazuki/family-ine/manifest.json";
import familyIneAudio from "../../public/audio/world/family-ine/manifest.json";
import bunkadoHandguardManifest from "../assets/dobuita/bunkado-handguard/manifest.json";
import bunkadoHandguardAudio from "../../public/audio/world/bunkado-handguard/manifest.json";
import guiZhangManifest from "../assets/sakuragaoka/gui-zhang/manifest.json";
import guiZhangIntroductionAudio from "../../public/audio/world/gui-zhang/introduction/manifest.json";
import guiZhangBodyguardAudio from "../../public/audio/world/gui-zhang/bodyguard/manifest.json";
import nozomiFlowersManifest from "../assets/hazuki/nozomi-flowers/manifest.json";
import nozomiFlowersAudio from "../../public/audio/world/nozomi-flowers/manifest.json";
import goroGuardManifest from "../assets/harbor/goro-guard-distraction/manifest.json";
import goroGuardAudio from "../../public/audio/world/goro-guard-distraction/manifest.json";
import hisakaStandManifest from "../assets/harbor/hisaka-stand/manifest.json";
import hisakaStandAudio from "../../public/audio/world/hisaka-stand/manifest.json";
import badEndingManifest from "../assets/hazuki/bad-ending/manifest.json";
import badEndingAudio from "../../public/audio/world/bad-ending/manifest.json";
import familyCrestManifest from "../assets/hazuki/family-crest/manifest.json";
import familyCrestAudio from "../../public/audio/world/family-crest/manifest.json";
import kkyaActivityManifest from "../assets/hazuki/kkya/manifest.json";
import kkybActivityManifest from "../assets/hazuki/kkyb/manifest.json";
import kkycActivityManifest from "../assets/hazuki/kkyc/manifest.json";
import kkydActivityManifest from "../assets/hazuki/kkyd/manifest.json";
import kkyeActivityManifest from "../assets/hazuki/kkye/manifest.json";
import kkyfActivityManifest from "../assets/hazuki/kkyf/manifest.json";
import cata1ActivityManifest from "../assets/yamanose/cata1/manifest.json";
import cata1AudioManifest from "../../public/audio/world/cata1/manifest.json";
import kittenRecoveryManifest from "../assets/yamanose/kitten-recovery/manifest.json";
import kittenRecoveryAudio from "../../public/audio/world/kitten-recovery/manifest.json";
import kittenRoofManifest from "../assets/yamanose/kitten-roof/manifest.json";
import kittenRoofAudio from "../../public/audio/world/kitten-roof/manifest.json";
import yamagishiMirrorManifest from "../assets/sakuragaoka/yamagishi-mirror/manifest.json";
import yamagishiMirrorAudio from "../../public/audio/world/yamagishi-mirror/manifest.json";
import kittenNozomiManifest from "../assets/yamanose/kitten-nozomi/manifest.json";
import kittenNozomiAudio from "../../public/audio/world/kitten-nozomi/manifest.json";
import evsnActivityManifest from "../assets/sakuragaoka/evsn/manifest.json";
import evsnAudioManifest from "../../public/audio/world/evsn/manifest.json";
const iwaTextureUrl = runtimeAssetUrl("play/assets/characters/IWA_textures.bin");
const fubModelUrl = runtimeAssetUrl("play/assets/characters/FUB_M.CHRM");
const fubTextureUrl = runtimeAssetUrl("play/assets/characters/FUB_textures.bin");
const kokModelUrl = runtimeAssetUrl("play/assets/characters/KOK_M.CHRM");
const jomoHawkModelUrl = runtimeAssetUrl("play/assets/introduction/op02/models/TAK02M7G.CHRM");
const jomoHawkMotionUrl = runtimeAssetUrl("play/assets/introduction/op02/M_TORI.MOTN");
import op00AudioManifest from "../../public/audio/world/op00/manifest.json";
import op02ActivityManifest from "../assets/introduction/op02/manifest.json";
import op02AudioManifest from "../../public/audio/world/op02/manifest.json";
import shenmue2OpeningArrivalManifest from "../assets/shenmue2/opening-arrival/manifest.json";
import shenmue2OpeningArrivalAudio from "../../public/audio/world/shenmue2-opening-arrival/manifest.json";
import shenmue2BagTheftManifest from "../assets/shenmue2/bag-theft/manifest.json";
import shenmue2BagTheftAudio from "../../public/audio/world/shenmue2-bag-theft/manifest.json";
import shenmue2WongChaseManifest from "../assets/shenmue2/wong-chase/manifest.json";
import shenmue2WongChaseAudio from "../../public/audio/world/shenmue2-wong-chase/manifest.json";
import shenmue2GuestHouseManifest from "../assets/shenmue2/guest-house/manifest.json";
import shenmue2GuestHouseAudio from "../../public/audio/world/shenmue2-guest-house/manifest.json";
import shenmue2YanTinManifest from "../assets/shenmue2/yan-tin/manifest.json";
import shenmue2YanTinAudio from "../../public/audio/world/shenmue2-yan-tin/manifest.json";
import shenmue2ManMoTempleManifest from "../assets/shenmue2/man-mo-temple/manifest.json";
import shenmue2ManMoTempleAudio from "../../public/audio/world/shenmue2-man-mo-temple/manifest.json";
import shenmue2DaYuanManifest from "../assets/shenmue2/da-yuan/manifest.json";
import shenmue2DaYuanAudio from "../../public/audio/world/shenmue2-da-yuan/manifest.json";
import shenmue2WudeJianminManifest from "../assets/shenmue2/wude-jianmin/manifest.json";
import shenmue2WudeJianminAudio from "../../public/audio/world/shenmue2-wude-jianmin/manifest.json";
import shenmue2WudeZhangyuManifest from "../assets/shenmue2/wude-zhangyu/manifest.json";
import shenmue2WudeZhangyuAudio from "../../public/audio/world/shenmue2-wude-zhangyu/manifest.json";
import shenmue2WudeZhoushanManifest from "../assets/shenmue2/wude-zhoushan/manifest.json";
import shenmue2WudeZhoushanAudio from "../../public/audio/world/shenmue2-wude-zhoushan/manifest.json";
import shenmue2WudeGuixiangManifest from "../assets/shenmue2/wude-guixiang/manifest.json";
import shenmue2WudeGuixiangAudio from "../../public/audio/world/shenmue2-wude-guixiang/manifest.json";
import shenmue2ManMoChoresManifest from "../assets/shenmue2/man-mo-chores/manifest.json";
import shenmue2ManMoChoresAudio from "../../public/audio/world/shenmue2-man-mo-chores/manifest.json";
import shenmue2DaYuanEndingManifest from "../assets/shenmue2/da-yuan-ending/manifest.json";
import shenmue2DaYuanEndingAudio from "../../public/audio/world/shenmue2-da-yuan-ending/manifest.json";
import shenmue2ChawanSignManifest from "../assets/shenmue2/chawan-sign/manifest.json";
import shenmue2ChawanSignAudio from "../../public/audio/world/shenmue2-chawan-sign/manifest.json";
import shenmue2AiringBooksManifest from "../assets/shenmue2/airing-books/manifest.json";
import shenmue2AiringBooksAudio from "../../public/audio/world/shenmue2-airing-books/manifest.json";
import shenmue2ManMoBistroManifest from "../assets/shenmue2/man-mo-bistro/manifest.json";
import shenmue2ManMoBistroAudio from "../../public/audio/world/shenmue2-man-mo-bistro/manifest.json";
import shenmue2BeverlyHillsWharfManifest from "../assets/shenmue2/beverly-hills-wharf/manifest.json";
import shenmue2BeverlyHillsWharfAudio from "../../public/audio/world/shenmue2-beverly-hills-wharf/manifest.json";
import shenmue2RenOfTheHeavensManifest from "../assets/shenmue2/ren-of-the-heavens/manifest.json";
import shenmue2RenOfTheHeavensAudio from "../../public/audio/world/shenmue2-ren-of-the-heavens/manifest.json";
import shenmue2KowloonArrivalManifest from "../assets/shenmue2/kowloon-arrival/manifest.json";
import shenmue2KowloonArrivalAudio from "../../public/audio/world/shenmue2-kowloon-arrival/manifest.json";
import shenmue2KowloonRensHideoutManifest from "../assets/shenmue2/kowloon-rens-hideout/manifest.json";
import shenmue2KowloonRensHideoutAudio from "../../public/audio/world/shenmue2-kowloon-rens-hideout/manifest.json";
import shenmue2KowloonYuansRoomManifest from "../assets/shenmue2/kowloon-yuans-room/manifest.json";
import shenmue2KowloonYuansRoomAudio from "../../public/audio/world/shenmue2-kowloon-yuans-room/manifest.json";
import shenmue2KowloonYuandaZhuManifest from "../assets/shenmue2/kowloon-yuanda-zhu/manifest.json";
import shenmue2KowloonYuandaZhuAudio from "../../public/audio/world/shenmue2-kowloon-yuanda-zhu/manifest.json";
import shenmue2KowloonYellowHeadRooftopManifest from "../assets/shenmue2/kowloon-yellow-head-rooftop/manifest.json";
import shenmue2KowloonYellowHeadRooftopAudio from "../../public/audio/world/shenmue2-kowloon-yellow-head-rooftop/manifest.json";
import shenmue2GuilinLanghuishanManifest from "../assets/shenmue2/guilin-langhuishan/manifest.json";
import shenmue2GuilinLanghuishanAudio from "../../public/audio/world/shenmue2-guilin-langhuishan/manifest.json";
import shenmue2GuilinPathToBailuManifest from "../assets/shenmue2/guilin-path-to-bailu/manifest.json";
import shenmue2GuilinPathToBailuAudio from "../../public/audio/world/shenmue2-guilin-path-to-bailu/manifest.json";
import shenmue2GuilinShenhuasHouseManifest from "../assets/shenmue2/guilin-shenhuas-house/manifest.json";
import shenmue2GuilinShenhuasHouseAudio from "../../public/audio/world/shenmue2-guilin-shenhuas-house/manifest.json";
import shenmue2PropsAndHandsIndex from "../assets/shenmue2/props-and-hands-index.json";
import {
  createNativeActivityActorCatalog,
} from "../events/NativeActivityActorCatalog.js";

const bundledDrauthActivityAssets = runtimeAssetGroup("play/assets/dobuita/drauth/*.{AUTH,MOTN,MT5,BIN}");
const bundledNativeFacialAssets = runtimeAssetGroup("play/assets/cutscenes/native-faces/*.{MT5,BIN,json}");
const bundledYq14Assets = runtimeAssetGroup("play/assets/dobuita/yq14/*.{AUTH,CHRM,MOTN}");
const bundledYbhnAssets = runtimeAssetGroup("play/assets/dobuita/ybhn/*.{AUTH,MOTN}");
const bundledDjhnAssets = runtimeAssetGroup("play/assets/dobuita/djhn/*.{AUTH,MOTN,CHRM}");
const bundledD0w0Assets = runtimeAssetGroup("play/assets/dobuita/d0w0/*.{AUTH,MOTN,CHRM,MT5,BIN}");
const bundledDnozAssets = runtimeAssetGroup("play/assets/sakuragaoka/dnoz/*.{AUTH,MOTN}");
const bundledDnozSkiAssets = runtimeAssetGroup("play/assets/sakuragaoka/dnoz-ski/*.{AUTH,MOTN,MT5,BIN}");
const bundledDnozEnvironmentAssets = runtimeAssetGroup("play/assets/sakuragaoka/dnoz-environment/*.MAPM");
const bundledJhw0Assets = runtimeAssetGroup("play/assets/hazuki/jhw0/*.{AUTH,MOTN}");
const bundledTgmaAssets = runtimeAssetGroup("play/assets/hazuki/tgma/*.{AUTH,MOTN,CHRM,MT5,BIN}");
const bundledMskaAssets = runtimeAssetGroup("play/assets/hazuki/mska/*.{AUTH,MOTN}");
const bundledKakgAssets = runtimeAssetGroup("play/assets/hazuki/kakg/*.{AUTH,MOTN}");
const bundledHihyAssets = runtimeAssetGroup("play/assets/hazuki/hihy/*.{AUTH,MOTN,CHRM,MAPM,SPR}");
const bundledBussAssets = runtimeAssetGroup("play/assets/dobuita/buss/*.{AUTH,MOTN,CHRM}");
const bundledBebfAssets = runtimeAssetGroup("play/assets/hazuki/bebf/*.{AUTH,MOTN}");
const bundledSakrAssets = runtimeAssetGroup("play/assets/yd01/sakr/*.{AUTH,MOTN,MT5,BIN}");
const bundledHouoAssets = runtimeAssetGroup("play/assets/hazuki/houo/*.{AUTH,MOTN,CHRM,bin}");
const bundledTokiAssets = runtimeAssetGroup("play/assets/dobuita/toki/*.{AUTH,MOTN,MT5,BIN}");
const bundledPhoneBookAssets = runtimeAssetGroup("play/assets/dobuita/phone-book/*.{AUTH,MOTN,CHRM,bin}");
const bundledMasterChenAssets = runtimeAssetGroup("play/assets/harbor/master-chen/*.{AUTH,MOTN,CHRM,bin}");
const bundledMirrorMeetingAssets = runtimeAssetGroup("play/assets/harbor/mirror-meeting/*.{AUTH,MOTN,CHRM,BIN,bin}");
const bundledFamilyFukuAssets = runtimeAssetGroup("play/assets/hazuki/family-fuku/*.{AUTH,MOTN}");
const bundledFamilyIneAssets = runtimeAssetGroup("play/assets/hazuki/family-ine/*.{AUTH,MOTN}");
const bundledBunkadoHandguardAssets = runtimeAssetGroup("play/assets/dobuita/bunkado-handguard/*.{AUTH,MOTN,CHRM,BIN,bin}");
const bundledGuiZhangAssets = runtimeAssetGroup("play/assets/sakuragaoka/gui-zhang/*.{AUTH,MOTN}");
const bundledKkyaAssets = runtimeAssetGroup("play/assets/hazuki/kkya/*.{AUTH,MOTN,CHRM,MAPM}");
const bundledKkybAssets = runtimeAssetGroup("play/assets/hazuki/kkyb/*.{AUTH,MOTN,CHRM,MAPM}");
const bundledKkycAssets = runtimeAssetGroup("play/assets/hazuki/kkyc/*.{AUTH,MOTN,CHRM,MAPM,SPR}");
const bundledKkydAssets = runtimeAssetGroup("play/assets/hazuki/kkyd/*.{AUTH,MOTN,CHRM,MAPM}");
const bundledKkyeAssets = runtimeAssetGroup("play/assets/hazuki/kkye/*.{AUTH,MOTN,CHRM,MAPM}");
const bundledKkyfAssets = runtimeAssetGroup("play/assets/hazuki/kkyf/*.{AUTH,MOTN,CHRM,MAPM}");
const bundledCata1Assets = runtimeAssetGroup("play/assets/yamanose/cata1/*.{AUTH,MOTN,CHRM}");
const bundledEvsnAssets = runtimeAssetGroup("play/assets/sakuragaoka/evsn/*.{AUTH,MOTN,CHRM,MT5,BIN}");
const bundledOp00FacialAssets = runtimeAssetGroup("play/assets/introduction/op00/faces/*.{MT5,BIN,json}");
const bundledOp00HandAssets = runtimeAssetGroup("play/assets/introduction/op00/hands/*.{MT5,BIN}");
const bundledOp00ActivityAssets = runtimeAssetGroup("play/assets/introduction/op00/*.{AUTH,BIN}");
const bundledOp00SceneObjects = runtimeAssetGroup("play/assets/introduction/op00/models/*.{CHRM,MAPM}");
const bundledOp02Assets = runtimeAssetGroup("play/assets/introduction/op02/**/*.{AUTH,MOTN,MAPM,CHRM,BIN,bin,json,PNG,png,SCR0,SCR1,SCR2}");

function sourceAssetMap(...sources) {
  const assets = {};
  for (const source of sources) {
    for (const [sourcePath, url] of Object.entries(source)) {
      if (assets[sourcePath] && assets[sourcePath] !== url) {
        throw new Error(`cutscene asset ${sourcePath} has conflicting URLs`);
      }
      assets[sourcePath] = url;
    }
  }
  return Object.freeze(assets);
}

const nativeActors = createNativeActivityActorCatalog(nativeActivityActorManifest);
const op00Actors = createNativeActivityActorCatalog(op00ActivityActorManifest);
const op00FaceAssets = sourceAssetMap(bundledOp00FacialAssets);
const op00HandAssets = sourceAssetMap(bundledOp00HandAssets);

const jomoVisionAssets = Object.freeze({
  ...sourceAssetMap(
    bundledKkyaAssets,
    bundledKkybAssets,
    bundledKkycAssets,
    bundledKkydAssets,
    bundledKkyeAssets,
    bundledKkyfAssets,
  ),
  ...sourceAssetMap(bundledNativeFacialAssets),
  ...op00FaceAssets,
  "play/assets/characters/KOK_M.CHRM": kokModelUrl,
  "play/assets/introduction/op02/models/TAK02M7G.CHRM": jomoHawkModelUrl,
  "play/assets/introduction/op02/M_TORI.MOTN": jomoHawkMotionUrl,
});
const disc3Shenhua = Object.freeze({
  ...kkycActivityManifest.packageActors.SINF,
  browserFilename: "S3_JOMO_SIN_M.MT5",
});
const disc3Hawk = Object.freeze({
  ...kkybActivityManifest.packageActors.HAWK,
  browserFilename: "S3_JOMO_TAK02M7G.MT5",
});
const jomoVisionPackage = ({
  id,
  manifest,
  packageActors,
  facialAssets,
  nodeMotion,
  trackId,
}) => (
  Object.freeze({
    id,
    worldId: "interior",
    actorDefinitions: nativeActors.forWorld("interior"),
    actorTags: manifest.actorTags,
    assets: jomoVisionAssets,
    actors: Object.freeze({
      requirePlayer: false,
      preservePlayerOnComplete: false,
    }),
    ...(facialAssets || nodeMotion ? {
      presentation: Object.freeze({
        ...(facialAssets ? { facialAssets: Object.freeze(facialAssets) } : {}),
        ...(nodeMotion ? { nodeMotion } : {}),
      }),
    } : {}),
    environment: Object.freeze({
      ...(manifest.sceneObjects ? { sceneObjects: manifest.sceneObjects } : {}),
      ...(manifest.scrollSprites ? { scrollSprites: manifest.scrollSprites } : {}),
      ...(packageActors ? { packageActors: Object.freeze(packageActors) } : {}),
      isolatedStage: true,
    }),
    playback: Object.freeze({ manifest }),
    music: Object.freeze({
      cues: Object.freeze([Object.freeze({ trackId, startActivity: true, loop: true })]),
      gain: 1,
    }),
  })
);
const jomoVisionPackages = Object.freeze([
  jomoVisionPackage({ id: "kkya", manifest: kkyaActivityManifest, trackId: "bgm079" }),
  jomoVisionPackage({
    id: "kkyb",
    manifest: kkybActivityManifest,
    packageActors: kkybActivityManifest.packageActors,
    nodeMotion: op02ActivityManifest.nodeMotion,
    trackId: "bgm079",
  }),
  jomoVisionPackage({
    id: "kkyc",
    manifest: kkycActivityManifest,
    packageActors: kkycActivityManifest.packageActors,
    facialAssets: { SINF: nativeFaceManifest.facialAssets.SINF },
    trackId: "bgm079",
  }),
  jomoVisionPackage({
    id: "kkyd",
    manifest: kkydActivityManifest,
    packageActors: { SINF: disc3Shenhua },
    facialAssets: { SINF: nativeFaceManifest.facialAssets.SINF },
    trackId: "bgm079",
  }),
  jomoVisionPackage({
    id: "kkye",
    manifest: kkyeActivityManifest,
    packageActors: { SINF: disc3Shenhua, HAWK: disc3Hawk },
    facialAssets: { SINF: nativeFaceManifest.facialAssets.SINF },
    nodeMotion: op02ActivityManifest.nodeMotion,
    trackId: "bgm079",
  }),
  jomoVisionPackage({
    id: "kkyf",
    manifest: kkyfActivityManifest,
    packageActors: kkyfActivityManifest.packageActors,
    facialAssets: { SORY: op00AssetInventory.facialAssets.SORY },
    trackId: "bgm201",
  }),
]);

const nativeSilentActivityMusic = resource => Object.freeze({
  cues: Object.freeze([]),
  authoredSilence: Object.freeze({
    classification: "native-owner-silent-during-activity",
    resource,
    evidence: "tools/evidence/selectable-cutscene-music-audit.json",
  }),
});

const NATIVE_FACES_BY_TAG_AND_BODY = new Map([
  ...Object.entries(nativeFaceManifest.facialAssets || {}).map(
    ([tag, asset]) => [`${tag}:${asset.bodyModelCode}`, [tag, asset]],
  ),
  ...Object.values(nativeFaceManifest.facialVariants || {}).map(
    asset => [`${asset.actorTag}:${asset.bodyModelCode}`, [asset.actorTag, asset]],
  ),
]);

function exactNativeFacialAssetsForManifest(manifest) {
  const matched = {};
  for (const [tag, actor] of Object.entries(manifest?.packageActors || {})) {
    const entry = NATIVE_FACES_BY_TAG_AND_BODY.get(`${tag}:${actor?.modelCode}`);
    if (entry) matched[entry[0]] = entry[1];
  }
  return matched;
}

const SOURCE_CUTSCENE_PACKAGES = Object.freeze([
  ...[["tattoo-introduction",tattooIntroductionManifest,tattooIntroductionAudio,"tatq"],
    ["tattoo-aftermath",tattooAftermathManifest,tattooAftermathAudio,"tatq"],
    ["chicken-race",chickenRaceManifest,chickenRaceAudio,"mfsy"],["goro-job-lead",goroJobLeadManifest,goroJobLeadAudio,"mfsy"],["goro-job-appointment",goroJobAppointmentManifest,goroJobAppointmentAudio,"mfsy"],
    ["charlie-harbor-interrogation",charlieHarborManifest,charlieHarborAudio,"mfsy"],
    ["goro-trap-aftermath",goroTrapManifest,goroTrapAudio,"mfsy"],["mark-long-zha",markLongZhaManifest,markLongZhaAudio,"mfsy"],
    ["goro-mai-marriage",goroMaiManifest,goroMaiAudio,"mfsy"],
    ["warning-letter",warningLetterManifest,warningLetterAudio,"mfsy",Object.freeze({cues:[{startActivity:true,trackId:"bgm119",loop:true}],gain:1})],
    ["chen-warning",chenWarningManifest,chenWarningAudio,"ms08"],
    ["nozomi-rescue",nozomiRescueManifest,nozomiRescueAudio,"tery",Object.freeze({cues:[{startActivity:true,trackId:"bgm084",loop:true}],gain:1})],
    ["nozomi-home",nozomiHomeManifest,nozomiHomeAudio,"nbik-home",Object.freeze({cues:[{activitySlot:1,trackId:"nozomi-home",loop:false}],gain:1}),
      {AKIR:{...nativeFaceManifest.facialAssets.AKIR, bodyModelCode:"YKB_M"}},undefined,
      {playerActorCode:null,requirePlayer:false,preservePlayerOnComplete:false}],
    ["final-meditation",finalMeditationManifest,finalMeditationAudio,"exterior"],
    ["tom-lunch-invitation",tomLunchManifest,tomLunchAudio,"mfsy"],
    ["yada-dismissal",yadaDismissalManifest,yadaDismissalAudio,"mfsy"],
    ["tom-lesson",tomLessonManifest,tomLessonAudio,"mfsy"],
    ["tom-farewell",tomFarewellManifest,tomFarewellAudio,"mfsy"],
    ["tom-plane",tomPlaneManifest,tomPlaneAudio,"mfsy"],
    ["final-confrontation",finalConfrontationManifest,finalConfrontationAudio,"mfbt",Object.freeze({cues:[{startActivity:true,trackId:"bgm013",loop:true}],gain:1})],
    ["terry-retreat",terryRetreatManifest,terryRetreatAudio,"mfbt",Object.freeze({cues:[{startActivity:true,trackId:"bgm084",loop:true}],gain:1})],
    ["final-encirclement",finalEncirclementManifest,finalEncirclementAudio,"mfbt",Object.freeze({cues:[{startActivity:true,trackId:"bgm013",loop:true}],gain:1})],
    ...[["terry-final-intro",terryFinalIntroManifest,terryFinalIntroAudio],["terry-final-success",terryFinalSuccessManifest,terryFinalSuccessAudio],["terry-interrogation",terryInterrogationManifest,terryInterrogationAudio]].map(([id,manifest,audio])=>[id,manifest,audio,"mfbt",Object.freeze({cues:[{startActivity:true,trackId:"bgm120",loop:true}],gain:1})]),
    ["gui-after-battle",guiAfterBattleManifest,guiAfterBattleAudio,"mfbt",Object.freeze({cues:[{startActivity:true,trackId:"bgm106",loop:true}],gain:1})],
    ["family-departure",familyDepartureManifest,familyDepartureAudio,"interior",Object.freeze({cues:[{startActivity:true,trackId:"bgm107",loop:true}],gain:1})],
    ["swallow-lesson",swallowLessonManifest,swallowLessonAudio,"mend",Object.freeze({cues:[{startActivity:true,trackId:"bgm064",loop:true}],gain:1})],
    ["chen-introduction-letter",chenIntroductionLetterManifest,chenIntroductionLetterAudio,"mend",Object.freeze({cues:[{startActivity:true,trackId:"bgm067",loop:true}],gain:1})],
    ["nozomi-amulet",nozomiAmuletManifest,nozomiAmuletAudio,"mend",Object.freeze({cues:[{startActivity:true,trackId:"bgm070",loop:true}],gain:1})],
    ["ship-boarding",shipBoardingManifest,shipBoardingAudio,"mend",Object.freeze({cues:[{startActivity:true,trackId:"bgm095",loop:true}],gain:1})],
    ["ship-sailing",shipSailingManifest,shipSailingAudio,"mend",Object.freeze({cues:[{startActivity:true,trackId:"bgm095",loop:true}],gain:1})],
    ...[["final-chai-intro",finalChaiIntroManifest,finalChaiIntroAudio],["final-chai-interrogation",finalChaiInterrogationManifest,finalChaiInterrogationAudio],["final-chai-counter",finalChaiCounterManifest,finalChaiCounterAudio]].map(([id,manifest,audio])=>[id,manifest,audio,"mend",Object.freeze({cues:[{startActivity:true,trackId:"bgm032",loop:true}],gain:1})]),
    ["sailor-chase-intro",sailorIntroManifest,sailorIntroAudio,"mfsy"],["sailor-chase-tony",sailorTonyManifest,sailorTonyAudio,"mfsy"],["sailor-chase-smith",sailorSmithManifest,sailorSmithAudio,"mfsy"],
    ["yada-job-interview",yadaJobInterviewManifest,yadaJobInterviewAudio,"mfsy"],["mark-job-introduction",markJobIntroductionManifest,markJobIntroductionAudio,"mfsy"],
    ["mark-lunch-intro",markLunchIntroManifest,markLunchIntroAudio,"mfsy"],["mark-lunch-aftermath",markLunchAftermathManifest,markLunchAftermathAudio,"mfsy"],
    ["after-work-goro",afterWorkGoroManifest,afterWorkGoroAudio,"mfsy"],
    ["workday-lunch",workdayLunchManifest,null,"mfsy"],
    ["nozomi-photo-intro",nozomiPhotoIntroManifest,nozomiPhotoIntroAudio,"mfsy"],
    ["kitten-recovery",kittenRecoveryManifest,kittenRecoveryAudio,"yamanose"],
    ["kitten-roof",kittenRoofManifest,kittenRoofAudio,"yamanose"],
    ["yamagishi-mirror",yamagishiMirrorManifest,yamagishiMirrorAudio,"sakuragaoka",Object.freeze({cues:[{startActivity:true,trackId:"bgm052",loop:true}],gain:1}),{YAMA:nativeFaceManifest.facialAssets.YAMA}],
    ["kitten-nozomi",kittenNozomiManifest,kittenNozomiAudio,"yamanose",Object.freeze({cues:[{startActivity:true,trackId:"bgm018",loop:true}],gain:1}),{HRSK:nativeFaceManifest.facialVariants.NZM_M}],
    ["nozomi-flowers",nozomiFlowersManifest,nozomiFlowersAudio,"interior",Object.freeze({cues:[{startActivity:true,trackId:"bgm070",loop:true}],gain:1}),{INE_:nativeFaceManifest.facialAssets.INE_}],
    ["goro-guard-distraction",goroGuardManifest,goroGuardAudio,"mfsy",Object.freeze({cues:[{startActivity:true,trackId:"bgm090",loop:true}],gain:1}),goroGuardManifest.facialAssets],
    ["hisaka-stand",hisakaStandManifest,hisakaStandAudio,"mfsy",Object.freeze({cues:[{startActivity:true,trackId:"bgm117",loop:true}],gain:1})],
    ["bad-ending",badEndingManifest,badEndingAudio,"interior",Object.freeze({cues:[{startActivity:true,trackId:"bgm127",loop:true}],gain:1}),
      {AKIR:{...nativeFaceManifest.facialAssets.AKIR, bodyModelCode:"YKB_M"},FUKU:{...nativeFaceManifest.facialAssets.FUKU, bodyModelCode:"FUB_M"},SORY:op00AssetInventory.facialAssets.SORY},
      undefined,{playerActorCode:null,requirePlayer:false,preservePlayerOnComplete:false}],
    ["childhood-meal",childhoodMealManifest,childhoodMealAudio,"interior",undefined,{IWAO:nativeFaceManifest.facialAssets.IWAO,JAKR:nativeFaceManifest.facialVariants.JKB},undefined,{requirePlayer:false,preservePlayerOnComplete:false}],
    ["cherry-memory",cherryMemoryManifest,sakrAudioManifest,"exterior",nativeSilentActivityMusic("SAKR"),{IWAO:nativeFaceManifest.facialAssets.IWAO,JAKR:nativeFaceManifest.facialVariants.JKB},undefined,{requirePlayer:false,preservePlayerOnComplete:false}],
    ["nozomi-photo-ending-together",nozomiPhotoEndingManifest,nozomiPhotoEndingAudio,"mfsy"],
    // PHT1 is in Ryo's hand and PHT2 is the other picture. The original
    // choice callback is not decoded, so swap only these two source models
    // for the apart choice while reusing the same original tracks/audio.
    ["nozomi-photo-ending-apart",nozomiPhotoEndingManifest,nozomiPhotoEndingAudio,"mfsy",undefined,undefined,
      {...nozomiPhotoEndingManifest.sceneObjects,PHT1:nozomiPhotoEndingManifest.sceneObjects.PHT2,PHT2:nozomiPhotoEndingManifest.sceneObjects.PHT1}],
    ["mark-after-work-intro",markAfterWorkIntroManifest,markAfterWorkIntroAudio,"mfsy"],["mark-after-work-aftermath",markAfterWorkAftermathManifest,markAfterWorkAftermathAudio,"mfsy"],["mark-brother-explanation",markBrotherManifest,markBrotherAudio,"mfsy"],
    ["jimmy-knock",jimmyKnockManifest,jimmyKnockAudio,"dobuita"],["jimmy-caught",jimmyCaughtManifest,jimmyCaughtAudio,"dobuita"],["jimmy-escaped",jimmyEscapedManifest,jimmyEscapedAudio,"dobuita"],["jimmy-interrogation",jimmyInterrogationManifest,jimmyInterrogationAudio,"daza"],
    ["chai-intro",chaiIntroManifest,chaiIntroAudio,"arcade"],["chai-victory",chaiVictoryManifest,chaiVictoryAudio,"arcade"],["chai-rescue",chaiRescueManifest,chaiRescueAudio,"arcade"],
    ["chai-home-recovery",chaiHomeRecoveryManifest,chaiHomeRecoveryAudio,"interior",Object.freeze({cues:[{startActivity:true,trackId:"bgm101",loop:true}],gain:1}),
      {FUKU:nativeFaceManifest.facialAssets.FUKU,AKIR:chaiHomeRecoveryManifest.facialAssets.AKIR},undefined,
      {playerActorCode:null,requirePlayer:false,preservePlayerOnComplete:false}],
    ["jimmy-morning-call",jimmyCallManifest,jimmyCallAudio,"interior"],["post-chen-home",postChenHomeManifest,postChenHomeAudio,"interior"],["bank-savings",bankSavingsManifest,bankSavingsAudio,"interior"],["travel-family",travelFamilyManifest,travelFamilyAudio,"interior"],
    ["nozomi-night-call",nozomiCallManifest,nozomiCallAudio,"interior",Object.freeze({cues:[{startActivity:true,trackId:"bgm063",loop:true}],gain:1})],
    ["fuku-translated-letter",fukuLetterManifest,fukuLetterAudio,"interior",Object.freeze({cues:[{startActivity:true,trackId:"tym001",loop:true}],gain:1}),{FUKU:nativeFaceManifest.facialAssets.FUKU}],
    ["fuku-after-jimmy",fukuJimmyManifest,fukuJimmyAudio,"interior",Object.freeze({cues:[{startActivity:true,trackId:"bgm085",loop:true}],gain:1}),{FUKU:nativeFaceManifest.facialAssets.FUKU}],
    ["nozomi-park-call",nozomiParkCallManifest,nozomiParkCallAudio,"interior"],
    ["friends-visit-arrival",friendsVisitArrivalManifest,friendsVisitArrivalAudio,"interior"],
    ["friends-visit-departure",friendsVisitDepartureManifest,friendsVisitDepartureAudio,"interior"],
    ["harbor-bus-arrival",harborBusArrivalManifest,harborBusArrivalAudio,"mfsy"],
    ["nozomi-park-confession",nozomiParkConfessionManifest,dnozSkiAudioManifest,"interior",Object.freeze({cues:[{startActivity:true,trackId:"sakuragaoka",loop:true}],gain:1}),{HRSK:nativeFaceManifest.facialVariants.NZM_M}],
    ["nozomi-park-tears",nozomiParkTearsManifest,dnozAudioManifest,"sakuragaoka",Object.freeze({cues:[{startActivity:true,trackId:"sakuragaoka",loop:true}],gain:1}),{HRSK:nativeFaceManifest.facialVariants.NZM_M}],
    ["nozomi-motorcycle",nozomiMotorcycleManifest,nozomiMotorcycleAudio,"sakuragaoka",Object.freeze({cues:[{startActivity:true,trackId:"bgm200",loop:true}],gain:1})],
    ["fuku-travel-funds",fukuTravelFundsManifest,fukuTravelFundsAudio,"interior"],["global-airfare",globalAirfareManifest,globalAirfareAudio,"dski"],["asia-airfare",asiaAirfareManifest,asiaAirfareAudio,"daza"],
    ["global-boat",globalBoatManifest,globalBoatAudio,"dski"],["boat-ticket-purchase",boatPurchaseManifest,boatPurchaseAudio,"daza"],["boat-ticket-collection",boatCollectionManifest,boatCollectionAudio,"daza"]].map(([id,manifest,audioManifest,worldId,music,extraFaces,sceneObjectOverrides,actorOptions])=>Object.freeze({
    id,worldId,actorDefinitions:Object.freeze([]),actorTags:Object.freeze(manifest.actorTags),
    ...(actorOptions?{actors:Object.freeze(actorOptions)}:{}),
    // The compiler's explicit output list includes room maps and props too;
    // don't infer their directory or file extension from the gameplay world.
    assets:Object.freeze({...Object.fromEntries([...manifest.outputs.map(asset=>asset.path),...(manifest.motionBanks||[]).map(bank=>bank.path)].map(path=>[path,runtimeAssetUrl(path)])),
      ...Object.fromEntries(Object.values(manifest.packageActors||{}).flatMap(actor=>[actor.assetPath,actor.textureAssetPath].filter(Boolean)).map(path=>[path,runtimeAssetUrl(path)])),
      ...sourceAssetMap(bundledNativeFacialAssets),...op00FaceAssets,
      ...Object.fromEntries(Object.values(manifest.facialAssets || {}).flatMap(face =>
        [face.model, face.table, face.poses].map(asset => [asset.path, runtimeAssetUrl(asset.path)]))),
      ...(manifest.handAssets?op00HandAssets:{})}),
    presentation:Object.freeze({facialAssets:Object.freeze({AKIR:nativeFaceManifest.facialAssets.AKIR,...exactNativeFacialAssetsForManifest(manifest),...(manifest.facialAssets||{}),...extraFaces}),
      ...(manifest.clothTracks?{clothTracks:manifest.clothTracks}:{}),
      ...(manifest.nodeMotion?{nodeMotion:manifest.nodeMotion}:{}),
      ...(manifest.handMotionArchives?{handMotionArchives:manifest.handMotionArchives}:{}),
      ...(manifest.handAssets?{handAssets:{AKIR:op00AssetInventory.handAssets.AKIR,...manifest.handAssets}}:{})}),
    environment:Object.freeze({packageActors:manifest.packageActors,...(manifest.sceneObjects?{sceneObjects:sceneObjectOverrides||manifest.sceneObjects}:{}),
      ...(manifest.mapLayers?{mapLayers:manifest.mapLayers}:{}),
      ...(manifest.mapGeometryMasks?{mapGeometryMasks:manifest.mapGeometryMasks}:{}),
      ...(manifest.scrollSprites?{scrollSprites:manifest.scrollSprites}:{}),
      ...(manifest.attachedObjects?{attachedObjects:manifest.attachedObjects}:{}),
      ...(manifest.activities.some(activity=>activity.browserIsolatedStage)?{isolatedStage:true}:{}),
      ...(["boat-ticket-collection","jimmy-interrogation"].includes(id)?{suppressScheduledActors:["ETKO"]}:id==="tattoo-aftermath"?{suppressScheduledActors:["HORS","TONY","SMTH"]}:id==="yamagishi-mirror"?{suppressScheduledActors:["YAMA"]}:id==="kitten-nozomi"?{suppressScheduledActors:["MEGM"]}:{})}),
    playback:Object.freeze({manifest,audioManifest,...(manifest.ownerAudioCommands?{ownerAudioCommands:manifest.ownerAudioCommands}:{})}),
    ...(music?{music}:{}),
  })),
  Object.freeze({id:"family-crest",worldId:"interior",actorDefinitions:[],actorTags:Object.freeze(familyCrestManifest.actorTags),
    assets:Object.freeze({
      ...Object.fromEntries(familyCrestManifest.outputs.map(asset=>[asset.path,runtimeAssetUrl(asset.path)])),
      ...sourceAssetMap(bundledNativeFacialAssets),...op00FaceAssets,...op00HandAssets,
      "play/assets/INE_M.CHRM":runtimeAssetUrl("play/assets/INE_M.CHRM"),
      "play/assets/INE_textures.bin":runtimeAssetUrl("play/assets/INE_textures.bin")}),
    environment:Object.freeze({packageActors:familyCrestManifest.packageActors,
      attachedObjects:familyCrestManifest.attachedObjects}),
    presentation:Object.freeze({
      facialAssets:Object.freeze({AKIR:nativeFaceManifest.facialAssets.AKIR,INE_:nativeFaceManifest.facialAssets.INE_}),
      handAssets:Object.freeze({AKIR:op00AssetInventory.handAssets.AKIR,...familyCrestManifest.handAssets}),
    }),
    playback:Object.freeze({manifest:familyCrestManifest,audioManifest:familyCrestAudio}),
    music:Object.freeze({cues:Object.freeze([{startActivity:true,trackId:"bgm077",loop:true}]),gain:1}),
  }),
  Object.freeze({id:"chinese-letter",worldId:"interior",actorDefinitions:[],actorTags:chineseLetterManifest.actorTags,
    assets:Object.freeze({...runtimeAssetGroup("play/assets/hazuki/chinese-letter/*.{AUTH,MOTN,MT5}"),
      ...sourceAssetMap(bundledNativeFacialAssets),...op00FaceAssets,...op00HandAssets,
      "play/assets/INE_M.CHRM":runtimeAssetUrl("play/assets/INE_M.CHRM"),
      "play/assets/INE_textures.bin":runtimeAssetUrl("play/assets/INE_textures.bin")}),
    actors:Object.freeze({requirePlayer:true,preservePlayerOnComplete:false}),
    environment:Object.freeze({sceneObjects:chineseLetterManifest.sceneObjects,packageActors:chineseLetterManifest.packageActors}),
    presentation:Object.freeze({facialAssets:{AKIR:nativeFaceManifest.facialAssets.AKIR,INE_:nativeFaceManifest.facialAssets.INE_},
      handAssets:{AKIR:op00AssetInventory.handAssets.AKIR,INE_:op00AssetInventory.handAssets.INE_}}),
    playback:Object.freeze({manifest:chineseLetterManifest,audioManifest:chineseLetterAudio}),
    music:Object.freeze({cues:[{startActivity:true,trackId:"bgm115",loop:true}],gain:1}),
  }),
  Object.freeze({ id: "first-allowance", worldId: "interior", actorDefinitions: [],
    actorTags: allowanceManifest.actorTags,
    assets: Object.freeze({ ...runtimeAssetGroup("play/assets/hazuki/first-allowance/*.{AUTH,MOTN,CHRM,bin}"),
      ...sourceAssetMap(bundledNativeFacialAssets), ...op00FaceAssets, ...op00HandAssets,
      "play/assets/INE_M.CHRM": runtimeAssetUrl("play/assets/INE_M.CHRM"),
      "play/assets/INE_textures.bin": runtimeAssetUrl("play/assets/INE_textures.bin"),
    }),
    actors: Object.freeze({ requirePlayer: true, preservePlayerOnComplete: false }),
    environment: Object.freeze({ sceneObjects: allowanceManifest.sceneObjects, packageActors: allowanceManifest.packageActors,
      attachedObjects: allowanceManifest.attachedObjects }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({ AKIR: nativeFaceManifest.facialAssets.AKIR, INE_: nativeFaceManifest.facialAssets.INE_ }),
      handAssets: { AKIR: op00AssetInventory.handAssets.AKIR, INE_: op00AssetInventory.handAssets.INE_ },
    }),
    playback: Object.freeze({ manifest: allowanceManifest, audioManifest: allowanceAudio }),
  }),
  ...jomoVisionPackages,
  ...[["op00-mail", op00MailManifest, op00MailAudio], ["op00-dream", op00DreamManifest, op00DreamAudio]].map(([id, manifest, audioManifest]) => Object.freeze({
    id, worldId: "op00", actorDefinitions: [], actorTags: manifest.actorTags,
    assets: Object.freeze({
      ...Object.fromEntries(manifest.outputs.map(asset => [asset.path, runtimeAssetUrl(asset.path)])),
      ...sourceAssetMap(bundledOp00ActivityAssets, bundledNativeFacialAssets),
      ...op00FaceAssets, ...op00HandAssets,
      // Continuations also borrow scene models from OP00's existing inventory.
      // They are absent from outputs, but must remain loadable by this package.
      ...Object.fromEntries([
        ...Object.values(manifest.packageActors),
        ...Object.values(manifest.sceneObjects || {}),
      ].flatMap(object => [object.assetPath, object.textureAssetPath]
        .filter(Boolean).map(assetPath => [assetPath, runtimeAssetUrl(assetPath)]))),
    }),
    actors: Object.freeze({ requirePlayer: false, preservePlayerOnComplete: false }),
    presentation: Object.freeze({ facialAssets: manifest.facialAssets, handAssets: manifest.handAssets }),
    environment: INTRODUCTION_ENVIRONMENTS[id],
    playback: Object.freeze({ manifest, audioManifest }),
    music: Object.freeze({ cues: manifest.music, gain: 0.82 }),
  })),
  Object.freeze({
    id: "houo",
    worldId: "exterior",
    actorDefinitions: nativeActors.forWorld("exterior").filter(
      definition => definition.actorCode === "FUKU",
    ),
    actorTags: Object.freeze(houoActivityManifest.actorTags),
    assets: Object.freeze({
      ...sourceAssetMap(bundledHouoAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
      ...op00HandAssets,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
        FUKU: nativeFaceManifest.facialAssets.FUKU,
      }),
      handAssets: Object.freeze({
        AKIR: op00AssetInventory.handAssets.AKIR,
        FUKU: op00AssetInventory.handAssets.FUKU,
      }),
    }),
    environment: Object.freeze({
      sceneObjects: houoActivityManifest.sceneObjects,
    }),
    playback: Object.freeze({
      manifest: houoActivityManifest,
      audioManifest: houoAudioManifest,
    }),
    music: nativeSilentActivityMusic("HOUO"),
  }),
  Object.freeze({
    id: "master-chen",worldId:"ms08",actorDefinitions:Object.freeze([]),actorTags:Object.freeze(masterChenManifest.actorTags),
    assets:Object.freeze({...sourceAssetMap(bundledMasterChenAssets),...sourceAssetMap(bundledNativeFacialAssets),...op00FaceAssets}),
    presentation:Object.freeze({facialAssets:Object.freeze({AKIR:nativeFaceManifest.facialAssets.AKIR,...exactNativeFacialAssetsForManifest(masterChenManifest)})}),
    environment:Object.freeze({packageActors:masterChenManifest.packageActors,sceneObjects:masterChenManifest.sceneObjects,attachedObjects:masterChenManifest.attachedObjects}),
    playback:Object.freeze({manifest:masterChenManifest,audioManifest:masterChenAudio}),
  }),
  Object.freeze({
    id:"mirror-meeting",worldId:"ms08",actorDefinitions:Object.freeze([]),actorTags:Object.freeze(mirrorMeetingManifest.actorTags),
    assets:Object.freeze({...sourceAssetMap(bundledMirrorMeetingAssets),...sourceAssetMap(bundledNativeFacialAssets),...op00FaceAssets,...op00HandAssets}),
    presentation:Object.freeze({facialAssets:Object.freeze({AKIR:nativeFaceManifest.facialAssets.AKIR,...exactNativeFacialAssetsForManifest(mirrorMeetingManifest)}),
      handAssets:Object.freeze({...mirrorMeetingManifest.handAssets,AKIR:op00AssetInventory.handAssets.AKIR})}),
    environment:Object.freeze({packageActors:mirrorMeetingManifest.packageActors,sceneObjects:mirrorMeetingManifest.sceneObjects,attachedObjects:mirrorMeetingManifest.attachedObjects}),
    playback:Object.freeze({manifest:mirrorMeetingManifest,audioManifest:mirrorMeetingAudio}),
  }),
  Object.freeze({
    id:"bunkado-handguard",worldId:"dkty",actorDefinitions:Object.freeze([]),actorTags:Object.freeze(bunkadoHandguardManifest.actorTags),
    assets:Object.freeze({...sourceAssetMap(bundledBunkadoHandguardAssets),...sourceAssetMap(bundledNativeFacialAssets),...op00FaceAssets,...op00HandAssets}),
    presentation:Object.freeze({facialAssets:Object.freeze({AKIR:nativeFaceManifest.facialAssets.AKIR}),
      handAssets:Object.freeze({...bunkadoHandguardManifest.handAssets,AKIR:op00AssetInventory.handAssets.AKIR}),
      ...(bunkadoHandguardManifest.handMotionArchives?{handMotionArchives:bunkadoHandguardManifest.handMotionArchives}:{}),
      ...(bunkadoHandguardManifest.nodeMotion?{nodeMotion:bunkadoHandguardManifest.nodeMotion}:{})}),
    environment:Object.freeze({packageActors:bunkadoHandguardManifest.packageActors,sceneObjects:bunkadoHandguardManifest.sceneObjects,attachedObjects:bunkadoHandguardManifest.attachedObjects}),
    playback:Object.freeze({manifest:bunkadoHandguardManifest,audioManifest:bunkadoHandguardAudio}),
    music:Object.freeze({cues:Object.freeze([Object.freeze({startActivity:true,trackId:"bgm052",loop:true})]),gain:1}),
  }),
  Object.freeze({
    id:"gui-zhang-street",worldId:"sakuragaoka",
    actorDefinitions:Object.freeze([
      Object.freeze({actorCode:"KISY",label:"Chen Gui Zhang",modelCode:"KIS_M",activityOnly:true}),
      Object.freeze({actorCode:"CHAI",label:"Chai",modelCode:"CHA_M",activityOnly:true}),
    ]),
    actorTags:Object.freeze(guiZhangManifest.actorTags),
    assets:Object.freeze({...sourceAssetMap(bundledGuiZhangAssets),...sourceAssetMap(bundledNativeFacialAssets),...op00FaceAssets}),
    presentation:Object.freeze({facialAssets:Object.freeze({AKIR:nativeFaceManifest.facialAssets.AKIR})}),
    playback:Object.freeze({manifest:guiZhangManifest,audioManifests:Object.freeze([
      Object.freeze({activitySlot:0,manifest:guiZhangIntroductionAudio}),
      Object.freeze({activitySlot:1,manifest:guiZhangBodyguardAudio}),
    ])}),
    music:Object.freeze({cues:Object.freeze([
      Object.freeze({activitySlot:0,trackId:"bgm116",loop:true}),
      Object.freeze({activitySlot:1,trackId:"bgm024",loop:true}),
    ]),gain:1}),
  }),
  ...[
    ["family-fuku",familyFukuManifest,familyFukuAudio,bundledFamilyFukuAssets,"FUKU","bgm085"],
    ["family-ine",familyIneManifest,familyIneAudio,bundledFamilyIneAssets,"INE_","bgm077"],
  ].map(([id,manifest,audioManifest,assets,actor,trackId])=>Object.freeze({
    id,worldId:"exterior",actorDefinitions:nativeActors.forWorld("exterior"),actorTags:Object.freeze(manifest.actorTags),
    assets:Object.freeze({...sourceAssetMap(assets),...sourceAssetMap(bundledNativeFacialAssets),...op00FaceAssets,...op00HandAssets}),
    presentation:Object.freeze({
      handAssets:Object.freeze({AKIR:op00AssetInventory.handAssets.AKIR,[actor]:op00AssetInventory.handAssets[actor]}),
      facialAssets:Object.freeze({AKIR:nativeFaceManifest.facialAssets.AKIR,[actor]:nativeFaceManifest.facialAssets[actor]}),
    }),
    playback:Object.freeze({manifest,audioManifest}),
    music:Object.freeze({cues:Object.freeze([Object.freeze({startActivity:true,trackId,loop:true})]),gain:1}),
  })),
  Object.freeze({
    id: "phone-book",
    worldId: "dobuita", actorDefinitions: Object.freeze([]), actorTags: Object.freeze(["AKIR"]),
    assets: Object.freeze({...sourceAssetMap(bundledPhoneBookAssets),...sourceAssetMap(bundledNativeFacialAssets),...op00FaceAssets}),
    presentation: Object.freeze({facialAssets:Object.freeze({AKIR:nativeFaceManifest.facialAssets.AKIR})}),
    environment: Object.freeze({sceneObjects:phoneBookManifest.sceneObjects,attachedObjects:phoneBookManifest.attachedObjects}),
    playback: Object.freeze({manifest:phoneBookManifest,audioManifest:phoneBookAudio}),
  }),
  Object.freeze({
    id: "toki",
    worldId: "drsa",
    actorDefinitions: Object.freeze([Object.freeze({
      actorCode: "ASDA",
      label: "Xia Xiu Yu",
      modelCode: "KAS_L",
      activityOnly: true,
    })]),
    actorTags: Object.freeze(tokiActivityManifest.actorTags),
    assets: Object.freeze({
      ...sourceAssetMap(bundledTokiAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
      }),
      handAssets: tokiActivityManifest.handAssets,
    }),
    environment: Object.freeze({
      attachedObjects: tokiActivityManifest.attachedObjects,
    }),
    playback: Object.freeze({
      manifest: tokiActivityManifest,
      audioManifest: tokiAudioManifest,
    }),
    music: Object.freeze({
      cues: Object.freeze([Object.freeze({
        trackId: "bgm050",
        startActivity: true,
        loop: true,
      })]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "cata1",
    worldId: "yamanose",
    actorDefinitions: nativeActors.forWorld("yamanose"),
    actorTags: Object.freeze([
      ...new Set(cata1ActivityManifest.activities.flatMap(
        activity => activity.actors,
      )),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledCata1Assets),
      ...op00HandAssets,
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
    }),
    presentation: Object.freeze({
      handAssets: Object.freeze({
        AKIR: op00AssetInventory.handAssets.AKIR,
        ...cata1ActivityManifest.handAssets,
      }),
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
      }),
    }),
    environment: Object.freeze({
      sceneObjects: cata1ActivityManifest.sceneObjects,
      packageActors: cata1ActivityManifest.packageActors,
      attachedObjects: cata1ActivityManifest.attachedObjects,
    }),
    playback: Object.freeze({
      manifest: cata1ActivityManifest,
      audioManifest: cata1AudioManifest,
    }),
    music: Object.freeze({
      cues: Object.freeze([Object.freeze({
        trackId: "bgm051",
        startActivity: true,
        loop: true,
      })]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "evsn",
    worldId: "sakuragaoka",
    actorDefinitions: nativeActors.forWorld("sakuragaoka"),
    actorTags: Object.freeze([
      ...new Set(evsnActivityManifest.activities.flatMap(
        activity => activity.actors,
      )),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledEvsnAssets),
      ...sourceAssetMap(bundledDnozSkiAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
      ...op00HandAssets,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
        HRSK: nativeFaceManifest.facialAssets.HRSK,
      }),
      handAssets: Object.freeze({ ...evsnActivityManifest.handAssets, AKIR: op00AssetInventory.handAssets.AKIR }),
    }),
    environment: Object.freeze({
      sceneObjects: evsnActivityManifest.sceneObjects,
      packageActors: evsnActivityManifest.packageActors,
      attachedObjects: evsnActivityManifest.attachedObjects,
    }),
    playback: Object.freeze({
      manifest: evsnActivityManifest,
      audioManifest: evsnAudioManifest,
    }),
    music: Object.freeze({
      cues: Object.freeze([Object.freeze({
        trackId: "dobuita-selector-18",
        activitySlot: 2,
        loop: false,
      })]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "op00-opening",
    worldId: "op00",
    actorDefinitions: op00Actors.forWorld("op00"),
    actorTags: op00ActivityManifest.actorTags,
    assets: Object.freeze({
      ...op00FaceAssets,
      ...op00HandAssets,
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...sourceAssetMap(bundledOp00ActivityAssets, bundledOp00SceneObjects),
    }),
    actors: Object.freeze({
      requirePlayer: false,
      preservePlayerOnComplete: false,
    }),
    presentation: Object.freeze({
      facialAssets: op00AssetInventory.facialAssets,
      handAssets: op00AssetInventory.handAssets,
    }),
    environment: INTRODUCTION_ENVIRONMENTS["op00-opening"],
    playback: Object.freeze({
      manifest: op00ActivityManifest,
      audioManifest: op00AudioManifest,
    }),
    music: Object.freeze({
      cues: op00AudioManifest.music,
      gain: 0.82,
    }),
  }),
  Object.freeze({
    id: "op02-opening",
    worldId: "op02",
    // SINF and HAWK are archive-local package actors. AKIR uses the current
    // player presentation only in the first AUTH. None belong in the world's
    // scheduled-actor loader.
    actorDefinitions: Object.freeze([]),
    actorTags: Object.freeze([
      ...new Set(op02ActivityManifest.activities.flatMap(activity => activity.actors)),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledOp02Assets),
    }),
    actors: Object.freeze({
      requirePlayer: false,
      preservePlayerOnComplete: false,
    }),
    presentation: Object.freeze({
      facialAssets: op02ActivityManifest.facialAssets,
      handAssets: op02ActivityManifest.handAssets,
      clothTracks: op02ActivityManifest.clothTracks,
      nodeMotion: op02ActivityManifest.nodeMotion,
    }),
    environment: INTRODUCTION_ENVIRONMENTS["op02-opening"],
    playback: Object.freeze({
      manifest: op02ActivityManifest,
      audioManifest: op02AudioManifest,
      ownerAudioCommands: op02ActivityManifest.ownerAudioCommands,
    }),
  }),
  Object.freeze({
    id: "drauth",
    worldId: "dobuita",
    actorDefinitions: nativeActors.forWorld("dobuita"),
    actorTags: Object.freeze([
      ...new Set([
        "AKIR",
        ...drauthActivityManifest.activities.flatMap(activity => activity.actors),
      ]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledDrauthActivityAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
      ...op00HandAssets,
    }),
    presentation: Object.freeze({
      // Presentation resources are selected by actor tag. Ryo's exact native
      // FACE data remains shared rather than duplicated in this package.
      facialAssets: nativeFaceManifest.facialAssets,
      handAssets: Object.freeze({ ...drauthActivityManifest.handAssets, AKIR: op00AssetInventory.handAssets.AKIR }),
    }),
    playback: Object.freeze({
      manifest: drauthActivityManifest,
      audioManifest: drauthAudioManifest,
    }),
    music: Object.freeze({
      // The reviewed selector-18 owner installs BGM013 and starts its exact
      // A8250000 sequence before choosing either DRAUTH activity branch.
      cues: Object.freeze([Object.freeze({
        trackId: "dobuita-selector-18",
        startActivity: true,
        loop: false,
      })]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "yq14",
    worldId: "yq14",
    actorDefinitions: nativeActors.forWorld("dobuita").filter(
      definition => ["SMTH", "TONY"].includes(definition.actorCode),
    ),
    actorTags: Object.freeze([
      ...new Set([
        "AKIR",
        ...yq14ActivityManifest.activities.flatMap(activity => activity.actors),
      ]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledYq14Assets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
    }),
    presentation: Object.freeze({
      facialAssets: nativeFaceManifest.facialAssets,
    }),
    environment: Object.freeze({
      sceneObjects: yq14ActivityManifest.sceneObjects,
    }),
    playback: Object.freeze({
      manifest: yq14ActivityManifest,
      audioManifest: yq14AudioManifest,
    }),
  }),
  Object.freeze({
    id: "ybhn",
    worldId: "dobuita",
    actorDefinitions: nativeActors.forWorld("dobuita").filter(
      definition => definition.actorCode === "HRSK",
    ),
    actorTags: Object.freeze([
      ...new Set([
        "AKIR",
        ...ybhnActivityManifest.activities.flatMap(activity => activity.actors),
      ]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledYbhnAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
    }),
    presentation: Object.freeze({
      facialAssets: nativeFaceManifest.facialAssets,
    }),
    playback: Object.freeze({
      manifest: ybhnActivityManifest,
      audioManifest: ybhnAudioManifest,
    }),
    music: Object.freeze({
      // The native owner loads BGM018 immediately before A1_YOBI and YBHN.
      // Reuse the already hash-pinned BGM018 render from the world music pack.
      cues: Object.freeze([Object.freeze({
        trackId: "yamanose",
        startActivity: true,
        loop: true,
      })]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "djhn",
    worldId: "dobuita",
    actorDefinitions: nativeActors.forWorld("dobuita").filter(
      definition => definition.actorCode === "YKHI",
    ),
    actorTags: Object.freeze([
      ...new Set([
        "AKIR",
        ...djhnActivityManifest.activities.flatMap(activity => activity.actors),
      ]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledDjhnAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
      }),
    }),
    environment: Object.freeze({
      attachedObjects: djhnActivityManifest.attachedObjects,
    }),
    playback: Object.freeze({
      manifest: djhnActivityManifest,
      audioManifest: djhnAudioManifest,
    }),
  }),
  Object.freeze({
    id: "d0w0",
    worldId: "dobuita",
    actorDefinitions: nativeActors.forWorld("dobuita").filter(
      definition => definition.actorCode === "YAMA",
    ),
    actorTags: Object.freeze([
      ...new Set([
        "AKIR",
        ...d0w0ActivityManifest.activities.flatMap(activity => activity.actors),
      ]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledD0w0Assets),
      ...op00HandAssets,
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
        YAMA: nativeFaceManifest.facialAssets.YAMA,
      }),
      handAssets: Object.freeze({
        AKIR: op00AssetInventory.handAssets.AKIR,
        ...d0w0ActivityManifest.handAssets,
      }),
    }),
    environment: Object.freeze({
      sceneObjects: d0w0ActivityManifest.sceneObjects,
      attachedObjects: d0w0ActivityManifest.attachedObjects,
    }),
    playback: Object.freeze({
      manifest: d0w0ActivityManifest,
      audioManifest: d0w0AudioManifest,
    }),
  }),
  Object.freeze({
    id: "dnoz",
    worldId: "dnoz",
    actorDefinitions: nativeActors.forWorld("sakuragaoka"),
    actorTags: Object.freeze([
      ...new Set([
        "AKIR",
        ...dnozActivityManifest.activities.flatMap(activity => activity.actors),
      ]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledDnozAssets),
      ...sourceAssetMap(bundledDnozSkiAssets),
      ...sourceAssetMap(bundledDnozEnvironmentAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
      ...op00HandAssets,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
        HRSK: nativeFaceManifest.facialAssets.HRSK,
      }),
      handAssets: Object.freeze({ ...dnozActivityManifest.handAssets, AKIR: op00AssetInventory.handAssets.AKIR }),
    }),
    environment: Object.freeze({
      sceneObjects: dnozActivityManifest.sceneObjects,
    }),
    playback: Object.freeze({
      manifest: dnozActivityManifest,
      audioManifest: dnozAudioManifest,
    }),
    music: Object.freeze({
      cues: Object.freeze([Object.freeze({
        trackId: "sakuragaoka",
        startActivity: true,
        loop: true,
      })]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "dnoz-ski",
    worldId: "dnoz",
    actorDefinitions: nativeActors.forWorld("sakuragaoka"),
    actorTags: Object.freeze([
      ...new Set(["AKIR", ...dnozSkiActivityManifest.activities.flatMap(activity => activity.actors)]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledDnozSkiAssets),
      ...sourceAssetMap(bundledDnozEnvironmentAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
      ...op00HandAssets,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
        HRSK: nativeFaceManifest.facialAssets.HRSK,
      }),
      handAssets: Object.freeze({ ...dnozSkiActivityManifest.handAssets, AKIR: op00AssetInventory.handAssets.AKIR }),
    }),
    environment: Object.freeze({
      sceneObjects: dnozSkiActivityManifest.sceneObjects,
    }),
    playback: Object.freeze({
      manifest: dnozSkiActivityManifest,
      audioManifest: dnozSkiAudioManifest,
    }),
    music: Object.freeze({
      cues: Object.freeze([Object.freeze({ trackId: "sakuragaoka", startActivity: true, loop: true })]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "tgma",
    worldId: "exterior",
    actorDefinitions: nativeActors.forWorld("exterior"),
    actorTags: Object.freeze([
      ...new Set([
        "AKIR",
        ...tgmaActivityManifest.activities.flatMap(activity => activity.actors),
      ]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledTgmaAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
      ...op00HandAssets,
      "play/assets/characters/FUB_M.CHRM": fubModelUrl,
      "play/assets/characters/FUB_textures.bin": fubTextureUrl,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
        FUKU: tgmaActivityManifest.facialAssets.FUKU,
      }),
      handAssets: Object.freeze({
        ...op00AssetInventory.handAssets,
        ...tgmaActivityManifest.handAssets,
      }),
    }),
    environment: Object.freeze({
      packageActors: tgmaActivityManifest.packageActors,
      attachedObjects: tgmaActivityManifest.attachedObjects,
    }),
    playback: Object.freeze({
      manifest: tgmaActivityManifest,
      audioManifest: tgmaAudioManifest,
    }),
    music: Object.freeze({
      cues: Object.freeze([Object.freeze({
        trackId: "hazuki-residence",
        startActivity: true,
        loop: true,
      })]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "jhw0",
    worldId: "exterior",
    actorDefinitions: nativeActors.forWorld("exterior"),
    actorTags: Object.freeze([
      ...new Set([
        "AKIR",
        ...jhw0ActivityManifest.activities.flatMap(activity => activity.actors),
      ]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledJhw0Assets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
      ...op00HandAssets,
    }),
    presentation: Object.freeze({
      handAssets: Object.freeze({
        AKIR: op00AssetInventory.handAssets.AKIR,
        FUKU: op00AssetInventory.handAssets.FUKU,
      }),
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
        FUKU: nativeFaceManifest.facialAssets.FUKU,
      }),
    }),
    playback: Object.freeze({
      manifest: jhw0ActivityManifest,
      audioManifest: jhw0AudioManifest,
    }),
    music: Object.freeze({
      cues: Object.freeze([Object.freeze({
        trackId: "bgm099",
        startActivity: true,
        loop: true,
      })]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "mska",
    worldId: "exterior",
    actorDefinitions: nativeActors.forWorld("exterior"),
    actorTags: Object.freeze([
      ...new Set([
        "AKIR",
        ...mskaActivityManifest.activities.flatMap(activity => activity.actors),
      ]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledMskaAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
      ...op00HandAssets,
    }),
    presentation: Object.freeze({
      handAssets: Object.freeze({
        AKIR: op00AssetInventory.handAssets.AKIR,
        FUKU: op00AssetInventory.handAssets.FUKU,
      }),
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
        FUKU: nativeFaceManifest.facialAssets.FUKU,
      }),
    }),
    playback: Object.freeze({
      manifest: mskaActivityManifest,
      audioManifest: mskaAudioManifest,
    }),
    music: Object.freeze({
      cues: Object.freeze([Object.freeze({
        trackId: "bgm202",
        startActivity: true,
        loop: true,
      })]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "kakg",
    worldId: "exterior",
    actorDefinitions: nativeActors.forWorld("exterior"),
    actorTags: Object.freeze([
      ...new Set([
        "AKIR",
        ...kakgActivityManifest.activities.flatMap(activity => activity.actors),
      ]),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledKakgAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
      ...op00HandAssets,
    }),
    presentation: Object.freeze({
      handAssets: Object.freeze({
        AKIR: op00AssetInventory.handAssets.AKIR,
        FUKU: op00AssetInventory.handAssets.FUKU,
        INE_: op00AssetInventory.handAssets.INE_,
      }),
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
        FUKU: nativeFaceManifest.facialAssets.FUKU,
        INE_: nativeFaceManifest.facialAssets.INE_,
      }),
    }),
    playback: Object.freeze({
      manifest: kakgActivityManifest,
      audioManifests: Object.freeze([
        Object.freeze({ activitySlot: 2, manifest: kakgFukuAudioManifest }),
        Object.freeze({ activitySlot: 3, manifest: kakgIneAudioManifest }),
      ]),
    }),
    music: Object.freeze({
      cues: Object.freeze([
        Object.freeze({ activitySlot: 2, trackId: "bgm085", loop: true }),
        Object.freeze({ activitySlot: 3, trackId: "bgm049", loop: true }),
      ]),
      gain: 1,
    }),
  }),
  Object.freeze({
    id: "buss",
    worldId: "dobuita",
    actorDefinitions: nativeActors.forWorld("dobuita"),
    actorTags: Object.freeze([
      ...new Set(bussActivityManifest.activities.flatMap(activity => activity.actors)),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledBussAssets),
      "/motion/MOTION.BIN": "/motion/MOTION.BIN",
    }),
    environment: Object.freeze({
      packageActors: bussActivityManifest.packageActors,
      sceneObjects: bussActivityManifest.sceneObjects,
      attachedObjects: bussActivityManifest.attachedObjects,
    }),
    playback: Object.freeze({
      manifest: bussActivityManifest,
      audioManifest: bussAudioManifest,
    }),
  }),
  Object.freeze({
    id: "hihy",
    worldId: "exterior",
    actorDefinitions: nativeActors.forWorld("exterior").filter(
      definition => definition.actorCode === "JAKR",
    ),
    actorTags: Object.freeze([
      ...new Set(hihyActivityManifest.activities.flatMap(activity => activity.actors)),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledHihyAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      "play/assets/characters/IWA_textures.bin": iwaTextureUrl,
    }),
    actors: Object.freeze({
      requirePlayer: false,
      preservePlayerOnComplete: false,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        IWAO: nativeFaceManifest.facialAssets.IWAO,
        JAKR: nativeFaceManifest.facialAssets.JAKR,
      }),
    }),
    environment: Object.freeze({
      packageActors: hihyActivityManifest.packageActors,
      sceneObjects: hihyActivityManifest.sceneObjects,
      scrollSprites: hihyActivityManifest.scrollSprites,
      // The original HIHY owner hides Fuku until the memory releases the
      // scene. Use the existing scoped lease so cancellation restores him too.
      suppressScheduledActors: Object.freeze(["FUKU"]),
    }),
    playback: Object.freeze({
      manifest: hihyActivityManifest,
      audioManifest: hihyAudioManifest,
    }),
    music: nativeSilentActivityMusic("HIHY"),
  }),
  Object.freeze({
    id: "bebf",
    worldId: "interior",
    // AKID borrows the player root and SINF is loaded by packageActors below;
    // neither is an ordinary scheduled-world actor.
    actorDefinitions: Object.freeze([]),
    actorTags: Object.freeze([
      ...new Set(bebfActivityManifest.activities.flatMap(activity => activity.actors)),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledBebfAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
    }),
    actors: Object.freeze({
      playerActorAliases: bebfActivityManifest.playerActorAliases,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
        SINF: nativeFaceManifest.facialAssets.SINF,
      }),
      facialActorAliases: Object.freeze({ AKID: "AKIR" }),
    }),
    environment: Object.freeze({
      packageActors: bebfActivityManifest.packageActors,
      mapLayers: bebfActivityManifest.mapLayers,
    }),
    playback: Object.freeze({
      manifest: bebfActivityManifest,
      audioManifest: bebfAudioManifest,
      ownerAudioCommands: bebfActivityManifest.ownerAudioCommands,
    }),
  }),
  Object.freeze({
    id: "sakr",
    worldId: "yd01",
    // Both authored actors are package-owned MT5 roots, not scheduled-world
    // characters that require duplicate global CHRM assets.
    actorDefinitions: Object.freeze([]),
    actorTags: Object.freeze([
      ...new Set(sakrActivityManifest.activities.flatMap(activity => activity.actors)),
    ]),
    assets: Object.freeze({
      ...sourceAssetMap(bundledSakrAssets),
      ...sourceAssetMap(bundledNativeFacialAssets),
    }),
    actors: Object.freeze({
      requirePlayer: false,
      preservePlayerOnComplete: false,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        IWAO: nativeFaceManifest.facialAssets.IWAO,
        JAKR: nativeFaceManifest.facialVariants.JKB,
      }),
      handAssets: sakrActivityManifest.handAssets,
    }),
    environment: Object.freeze({
      packageActors: sakrActivityManifest.packageActors,
    }),
    playback: Object.freeze({
      manifest: sakrActivityManifest,
      audioManifest: sakrAudioManifest,
    }),
    music: nativeSilentActivityMusic("SAKR"),
  }),
]);

function normalizeCutscenePackageManifestBindings(definition) {
  const manifest = definition.playback?.manifest;
  if (!manifest) return definition;

  const assets = { ...definition.assets };
  const addAssetPath = (path) => {
    if (typeof path === "string" && !assets[path] && Object.hasOwn(runtimeAssets, path)) {
      assets[path] = runtimeAssetUrl(path);
    }
  };
  for (const output of manifest.outputs || []) addAssetPath(output?.path);
  for (const bank of manifest.motionBanks || []) addAssetPath(bank?.path);
  for (const actor of Object.values(manifest.packageActors || {})) {
    addAssetPath(actor?.assetPath);
    addAssetPath(actor?.textureAssetPath);
  }
  for (const face of Object.values(manifest.facialAssets || {})) {
    addAssetPath(face?.model?.path);
    addAssetPath(face?.table?.path);
    addAssetPath(face?.poses?.path);
    addAssetPath(face?.texturePack?.path);
  }
  for (const archive of Object.values(manifest.handMotionArchives || {})) {
    addAssetPath(archive?.path);
  }
  for (const hand of Object.values(manifest.handAssets || {})) {
    addAssetPath(hand?.left?.model?.path);
    addAssetPath(hand?.right?.model?.path);
    addAssetPath(hand?.rig?.path);
    addAssetPath(hand?.texturePack?.path);
  }

  const hasAkirHandCue = (manifest.activities || []).some(activity =>
    [
      ...(activity.nativeHandPoseCues || []),
      ...(activity.nativeHandComponentCues || []),
      ...(activity.nativeHandMotionCues || []),
    ].some(cue => cue?.actorTag === "AKIR"),
  );
  const needsDefaultAkirHand = (
    Boolean(manifest.handAssets || hasAkirHandCue)
    && !definition.presentation?.handAssets?.AKIR
    && !manifest.handAssets?.AKIR
    && definition.actors?.requirePlayer !== false
  );
  if (needsDefaultAkirHand || definition.presentation?.handAssets?.AKIR === op00AssetInventory.handAssets.AKIR) {
    for (const [path, url] of Object.entries(op00HandAssets)) {
      if (!assets[path]) assets[path] = url;
    }
  }

  const mergedFaces = {
    ...exactNativeFacialAssetsForManifest(manifest),
    ...(manifest.facialAssets || {}),
    ...(definition.presentation?.facialAssets || {}),
  };
  for (const face of Object.values(mergedFaces)) {
    addAssetPath(face?.model?.path);
    addAssetPath(face?.table?.path);
    addAssetPath(face?.poses?.path);
    addAssetPath(face?.texturePack?.path);
  }
  const mergedHands = (manifest.handAssets || definition.presentation?.handAssets || needsDefaultAkirHand)
    ? Object.freeze({
        ...(needsDefaultAkirHand ? { AKIR: op00AssetInventory.handAssets.AKIR } : {}),
        ...(manifest.handAssets || {}),
        ...(definition.presentation?.handAssets || {}),
      })
    : undefined;

  const presentation = Object.freeze({
    ...(definition.presentation || {}),
    ...(Object.keys(mergedFaces).length > 0 ? { facialAssets: Object.freeze(mergedFaces) } : {}),
    ...(mergedHands ? { handAssets: mergedHands } : {}),
    ...(manifest.nodeMotion && !definition.presentation?.nodeMotion ? { nodeMotion: manifest.nodeMotion } : {}),
    ...(manifest.handMotionArchives && !definition.presentation?.handMotionArchives
      ? { handMotionArchives: manifest.handMotionArchives }
      : {}),
    ...(manifest.clothTracks && !definition.presentation?.clothTracks ? { clothTracks: manifest.clothTracks } : {}),
  });

  const existingEnvironment = definition.environment || {};
  const environment = Object.freeze({
    ...existingEnvironment,
    ...(manifest.packageActors && !existingEnvironment.packageActors
      ? { packageActors: manifest.packageActors }
      : {}),
    ...(manifest.sceneObjects && !existingEnvironment.sceneObjects
      ? { sceneObjects: manifest.sceneObjects }
      : {}),
    ...(manifest.attachedObjects && !existingEnvironment.attachedObjects
      ? { attachedObjects: manifest.attachedObjects }
      : {}),
    ...(manifest.mapLayers && !existingEnvironment.mapLayers
      ? { mapLayers: manifest.mapLayers }
      : {}),
    ...(manifest.mapGeometryMasks && !existingEnvironment.mapGeometryMasks
      ? { mapGeometryMasks: manifest.mapGeometryMasks }
      : {}),
    ...(manifest.scrollSprites && !existingEnvironment.scrollSprites
      ? { scrollSprites: manifest.scrollSprites }
      : {}),
    ...(existingEnvironment.isolatedStage === undefined
      && (manifest.activities || []).some(activity => activity.browserIsolatedStage)
      ? { isolatedStage: true }
      : {}),
  });

  const effectivePlayerCode = String(
    definition.actors?.playerActorCode || "AKIR",
  ).toUpperCase();
  const filteredManifestAliases = (manifest.playerActorAliases || [])
    .map(value => String(value || "").toUpperCase())
    .filter(value => value && value !== effectivePlayerCode);
  const actors = (filteredManifestAliases.length && !definition.actors?.playerActorAliases)
    ? Object.freeze({
        ...(definition.actors || {}),
        playerActorAliases: Object.freeze(filteredManifestAliases),
      })
    : definition.actors;

  const playback = (manifest.ownerAudioCommands && !definition.playback?.ownerAudioCommands)
    ? Object.freeze({
        ...definition.playback,
        ownerAudioCommands: manifest.ownerAudioCommands,
      })
    : definition.playback;

  return Object.freeze({
    ...definition,
    assets: Object.freeze(assets),
    ...(actors ? { actors } : {}),
    ...(Object.keys(presentation).length > 0 ? { presentation } : {}),
    ...(Object.keys(environment).length > 0 ? { environment } : {}),
    playback,
  });
}

const EVERYDAY_CUTSCENE_PACKAGES = Object.freeze([
  Object.freeze({
    id: "everyday-dobuita-nightfall",
    worldId: "dobuita",
    actorDefinitions: Object.freeze([]),
    actorTags: Object.freeze(dobuitaNightfallManifest.actorTags),
    actors: Object.freeze({
      requirePlayer: false,
      ignoredActorTags: Object.freeze(["LUV2"]),
    }),
    assets: Object.freeze(
      Object.fromEntries(
        dobuitaNightfallManifest.outputs
          .filter(asset => asset.path.startsWith("play/assets/"))
          .map(asset => [asset.path, runtimeAssetUrl(asset.path)]),
      ),
    ),
    playback: Object.freeze({ manifest: dobuitaNightfallManifest }),
  }),
  Object.freeze({
    id: "everyday-sakuragaoka-nightfall",
    worldId: "sakuragaoka",
    actorDefinitions: Object.freeze([]),
    actorTags: Object.freeze(sakuragaokaNightfallManifest.actorTags),
    actors: Object.freeze({
      requirePlayer: true,
      preservePlayerOnComplete: false,
    }),
    assets: Object.freeze({
      ...Object.fromEntries(
        sakuragaokaNightfallManifest.outputs
          .filter(asset => asset.path.startsWith("play/assets/"))
          .map(asset => [asset.path, runtimeAssetUrl(asset.path)]),
      ),
      "/motion/MOTION.BIN": "/motion/MOTION.BIN",
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
      }),
    }),
    playback: Object.freeze({ manifest: sakuragaokaNightfallManifest }),
  }),
  Object.freeze({
    id: "everyday-dobuita-vending-encounter",
    worldId: "dobuita",
    actorDefinitions: nativeActors.forWorld("dobuita").filter(
      definition => definition.actorCode === "YKHI",
    ),
    actorTags: Object.freeze(dobuitaVendingEncounterManifest.actorTags),
    actors: Object.freeze({
      requirePlayer: true,
      preservePlayerOnComplete: false,
    }),
    assets: Object.freeze({
      ...Object.fromEntries(
        dobuitaVendingEncounterManifest.outputs
          .filter(asset => asset.path.startsWith("play/assets/"))
          .map(asset => [asset.path, runtimeAssetUrl(asset.path)]),
      ),
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
      }),
    }),
    playback: Object.freeze({ manifest: dobuitaVendingEncounterManifest }),
  }),
  Object.freeze({
    id: "everyday-harbor-bus-boarding",
    worldId: "mfsy",
    actorDefinitions: Object.freeze([]),
    actorTags: Object.freeze(harborBusBoardingManifest.actorTags),
    actors: Object.freeze({
      requirePlayer: true,
      preservePlayerOnComplete: true,
    }),
    environment: Object.freeze({
      sceneObjects: Object.freeze({
        BUS_: Object.freeze({
          model: "BUSS530G",
          browserFilename: "BUSS530G.CHRM",
          assetPath: "play/assets/dobuita/BUSS530G.CHRM",
          textureAssetPath: "play/assets/dobuita/BUSS530G_textures.bin",
        }),
      }),
    }),
    assets: Object.freeze({
      ...Object.fromEntries(
        harborBusBoardingManifest.outputs
          .filter(asset => asset.path.startsWith("play/assets/"))
          .map(asset => [asset.path, runtimeAssetUrl(asset.path)]),
      ),
      "play/assets/dobuita/BUSS530G.CHRM": runtimeAssetUrl("play/assets/dobuita/BUSS530G.CHRM"),
      "play/assets/dobuita/BUSS530G_textures.bin": runtimeAssetUrl("play/assets/dobuita/BUSS530G_textures.bin"),
      "/motion/MOTION.BIN": "/motion/MOTION.BIN",
      ...sourceAssetMap(bundledNativeFacialAssets),
      ...op00FaceAssets,
    }),
    presentation: Object.freeze({
      facialAssets: Object.freeze({
        AKIR: nativeFaceManifest.facialAssets.AKIR,
      }),
    }),
    playback: Object.freeze({ manifest: harborBusBoardingManifest }),
  }),
]);

function shenmue2LocalMt7Actor({
  label,
  modelCode,
  modelFile,
  textureFile = null,
}) {
  return Object.freeze({
    label,
    modelCode,
    assetPath: `shenmue2/models/${modelFile}`,
    ...(textureFile ? { textureAssetPath: `shenmue2/textures/${textureFile}` } : {}),
    browserFilename: modelFile,
    assetFormat: "MT7",
    characterScale: 1,
  });
}

function shenmue2RuntimeMt7Actor({
  label,
  modelCode,
  assetPath,
  textureAssetPath = null,
}) {
  return Object.freeze({
    label,
    modelCode,
    assetPath,
    ...(textureAssetPath ? { textureAssetPath } : {}),
    browserFilename: assetPath.split("/").pop(),
    assetFormat: "MT7",
    characterScale: 1,
  });
}

const SHENMUE2_ACTOR_RYO = shenmue2LocalMt7Actor({
  label: "Ryo Hazuki",
  modelCode: "RYO_M",
  modelFile: "S2DC_D1_AK00_MFW0_RYO_M.MT7",
  textureFile: "S2DC_D1_AK00_MFW0_textures.bin",
});

const SHENMUE2_ACTOR_SHENHUA = shenmue2LocalMt7Actor({
  label: "Shenhua Ling",
  modelCode: "SIN_W",
  modelFile: "S2DC_D1_GLOBAL_SCENE_01_MODEL_CHARA_SIN_W.MT7",
});

const SHENMUE2_ACTOR_HAWK = shenmue2LocalMt7Actor({
  label: "Hawk",
  modelCode: "TAKA2HIT",
  modelFile: "S2DC_D1_OP02_MPK00_TAKA2HIT.MT7",
  textureFile: "S2DC_D1_OP02_MPK00_textures.bin",
});

const SHENMUE2_ACTOR_JOY = shenmue2RuntimeMt7Actor({
  label: "Joy",
  modelCode: "JOY_M",
  assetPath: "play/assets/shenmue2-characters/JOY_M.CHRM",
  textureAssetPath: "play/assets/shenmue2-characters/JOY_M_textures.bin",
});

const SHENMUE2_ACTOR_WONG = shenmue2RuntimeMt7Actor({
  label: "Wong",
  modelCode: "WON_M",
  assetPath: "play/assets/shenmue2-characters/WON_M.CHRM",
  textureAssetPath: "play/assets/shenmue2-characters/WON_M_textures.bin",
});

function shenmue2AssetUrl(assetPath) {
  if (assetPath.startsWith("shenmue2/")) return `/${assetPath}`;
  if (assetPath.startsWith("play/assets/shenmue2/")) return `/${assetPath}`;
  return runtimeAssetUrl(assetPath);
}

function shenmue2StoryCutscenePackage({
  id,
  packKey,
  worldId,
  manifest,
  audioManifest,
  packageActors,
}) {
  const indexedPack = shenmue2PropsAndHandsIndex?.packs?.[packKey] || {};
  const mergedPackageActors = {
    ...(indexedPack.packageActors || {}),
    ...packageActors,
  };
  const normalizedPackageActors = Object.freeze(
    Object.fromEntries(
      Object.entries(mergedPackageActors).map(([tag, actor]) => [tag.toUpperCase(), actor]),
    ),
  );
  const normalizedSceneObjects = Object.freeze(
    Object.fromEntries(
      Object.entries(indexedPack.sceneObjects || {}).map(([tag, obj]) => [
        tag.toUpperCase(),
        Object.freeze({
          model: obj.model,
          assetPath: obj.assetPath,
          ...(obj.textureAssetPath ? { textureAssetPath: obj.textureAssetPath } : {}),
          browserFilename: obj.browserFilename,
          assetFormat: obj.assetFormat || "MT7",
        }),
      ]),
    ),
  );
  const normalizedHandAssets = Object.freeze(
    Object.fromEntries(
      Object.entries(indexedPack.handAssets || {}).map(([tag, hand]) => [
        tag.toUpperCase(),
        Object.freeze({
          ...hand,
          assetFormat: hand.assetFormat || "MT7",
        }),
      ]),
    ),
  );
  const ownedTags = new Set([
    ...Object.keys(normalizedPackageActors),
    ...Object.keys(normalizedSceneObjects),
  ]);
  const ignoredActorTags = Object.freeze(
    (manifest.actorTags || [])
      .map(tag => String(tag || "").toUpperCase())
      .filter(tag => tag && !ownedTags.has(tag)),
  );
  const assetEntries = new Map();
  const addAsset = (path) => {
    if (typeof path === "string" && path.trim() && !assetEntries.has(path)) {
      assetEntries.set(path, shenmue2AssetUrl(path));
    }
  };
  for (const output of manifest.outputs || []) addAsset(output?.path);
  for (const bank of manifest.motionBanks || []) addAsset(bank?.path);
  for (const actor of Object.values(normalizedPackageActors)) {
    addAsset(actor.assetPath);
    addAsset(actor.textureAssetPath);
  }
  for (const obj of Object.values(normalizedSceneObjects)) {
    addAsset(obj.assetPath);
    addAsset(obj.textureAssetPath);
  }
  for (const hand of Object.values(normalizedHandAssets)) {
    addAsset(hand.textureAssetPath);
    addAsset(typeof hand.left === "string" ? hand.left : hand.left?.assetPath);
    addAsset(typeof hand.right === "string" ? hand.right : hand.right?.assetPath);
  }
  const normalizedManifest = Object.freeze({
    ...manifest,
    game: "s2",
    motionFormat: "s2-mot",
    activities: Object.freeze(
      (manifest.scenes || []).map(scene => Object.freeze({
        ...scene,
        primaryPointer: 0,
        secondaryPointer: 0,
        binding: Object.freeze({
          primaryPointer: 0,
          secondaryPointer: 0,
        }),
      })),
    ),
  });
  return Object.freeze({
    id,
    worldId,
    game: "s2",
    motionFormat: "s2-mot",
    actorDefinitions: Object.freeze([]),
    actorTags: Object.freeze(manifest.actorTags),
    actors: Object.freeze({
      playerActorCode: null,
      requirePlayer: false,
      preservePlayerOnComplete: false,
      ignoredActorTags,
    }),
    assets: Object.freeze(Object.fromEntries(assetEntries)),
    environment: Object.freeze({
      packageActors: normalizedPackageActors,
      ...(Object.keys(normalizedSceneObjects).length > 0
        ? { sceneObjects: normalizedSceneObjects }
        : {}),
    }),
    ...(Object.keys(normalizedHandAssets).length > 0
      ? { presentation: Object.freeze({ handAssets: normalizedHandAssets }) }
      : {}),
    playback: Object.freeze({
      game: "s2",
      motionFormat: "s2-mot",
      manifest: normalizedManifest,
      ...(audioManifest ? { audioManifest } : {}),
    }),
  });
}

const SHENMUE2_STORY_CUTSCENE_PACKAGES = Object.freeze([
  shenmue2StoryCutscenePackage({
    id: "shenmue2/opening-arrival",
    packKey: "opening-arrival",
    worldId: "s2ar01",
    manifest: shenmue2OpeningArrivalManifest,
    audioManifest: shenmue2OpeningArrivalAudio,
    packageActors: {
      SIN_: SHENMUE2_ACTOR_SHENHUA,
      A350: SHENMUE2_ACTOR_HAWK,
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/bag-theft",
    packKey: "bag-theft",
    worldId: "s2ar02",
    manifest: shenmue2BagTheftManifest,
    audioManifest: shenmue2BagTheftAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
      JOP_: SHENMUE2_ACTOR_JOY,
      WON_: SHENMUE2_ACTOR_WONG,
      HTK_: shenmue2LocalMt7Actor({
        label: "Heavens Thug",
        modelCode: "PG1_L",
        modelFile: "S2DC_D1_PACK_GACHA_GACH_901_PG1_L.MT7",
        textureFile: "S2DC_D1_PACK_GACHA_GACH_901_textures.bin",
      }),
      GOI_: shenmue2LocalMt7Actor({
        label: "Heavens Thug",
        modelCode: "PG2_L",
        modelFile: "S2DC_D1_PACK_GACHA_GACH_902_PG2_L.MT7",
        textureFile: "S2DC_D1_PACK_GACHA_GACH_902_textures.bin",
      }),
      UNH_: shenmue2LocalMt7Actor({
        label: "Heavens Thug",
        modelCode: "PG3_L",
        modelFile: "S2DC_D1_PACK_GACHA_GACH_903_PG3_L.MT7",
        textureFile: "S2DC_D1_PACK_GACHA_GACH_903_textures.bin",
      }),
      SHI_: shenmue2LocalMt7Actor({
        label: "Heavens Thug",
        modelCode: "PG4_L",
        modelFile: "S2DC_D1_PACK_GACHA_GACH_904_PG4_L.MT7",
        textureFile: "S2DC_D1_PACK_GACHA_GACH_904_textures.bin",
      }),
      CLJ_: shenmue2LocalMt7Actor({
        label: "Cool Z",
        modelCode: "MM2_L",
        modelFile: "S2DC_D1_PACK_GACHA_GACH_912_MM2_L.MT7",
        textureFile: "S2DC_D1_PACK_GACHA_GACH_912_textures.bin",
      }),
      LLY_: shenmue2LocalMt7Actor({
        label: "Larry",
        modelCode: "MM3_L",
        modelFile: "S2DC_D1_PACK_GACHA_GACH_913_MM3_L.MT7",
        textureFile: "S2DC_D1_PACK_GACHA_GACH_913_textures.bin",
      }),
      SAM_: shenmue2LocalMt7Actor({
        label: "Sam",
        modelCode: "MM4_L",
        modelFile: "S2DC_D1_PACK_GACHA_GACH_914_MM4_L.MT7",
        textureFile: "S2DC_D1_PACK_GACHA_GACH_914_textures.bin",
      }),
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/wong-chase",
    packKey: "wong-chase",
    worldId: "s2ar02",
    manifest: shenmue2WongChaseManifest,
    audioManifest: shenmue2WongChaseAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
      WON_: SHENMUE2_ACTOR_WONG,
      CLJ_: shenmue2LocalMt7Actor({
        label: "Cool Z",
        modelCode: "MM2_L",
        modelFile: "S2DC_D1_PACK_GACHA_GACH_912_MM2_L.MT7",
        textureFile: "S2DC_D1_PACK_GACHA_GACH_912_textures.bin",
      }),
      LLY_: shenmue2LocalMt7Actor({
        label: "Larry",
        modelCode: "MM3_L",
        modelFile: "S2DC_D1_PACK_GACHA_GACH_913_MM3_L.MT7",
        textureFile: "S2DC_D1_PACK_GACHA_GACH_913_textures.bin",
      }),
      SAM_: shenmue2LocalMt7Actor({
        label: "Sam",
        modelCode: "MM4_L",
        modelFile: "S2DC_D1_PACK_GACHA_GACH_914_MM4_L.MT7",
        textureFile: "S2DC_D1_PACK_GACHA_GACH_914_textures.bin",
      }),
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/guest-house",
    packKey: "guest-house",
    worldId: "s2wsy0",
    manifest: shenmue2GuestHouseManifest,
    audioManifest: shenmue2GuestHouseAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
      JOP_: SHENMUE2_ACTOR_JOY,
      TNZ_: shenmue2LocalMt7Actor({
        label: "Guest House Clerk",
        modelCode: "YAN_L",
        modelFile: "S2DC_D1_PACK_SUISYO_YAN_L.MT7",
        textureFile: "S2DC_D1_PACK_SUISYO_textures.bin",
      }),
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/yan-tin",
    packKey: "yan-tin",
    worldId: "s2wka0",
    manifest: shenmue2YanTinManifest,
    audioManifest: shenmue2YanTinAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/man-mo-temple",
    packKey: "man-mo-temple",
    worldId: "s2wb01",
    manifest: shenmue2ManMoTempleManifest,
    audioManifest: shenmue2ManMoTempleAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/da-yuan",
    packKey: "da-yuan",
    worldId: "s2wta0",
    manifest: shenmue2DaYuanManifest,
    audioManifest: shenmue2DaYuanAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/wude-jianmin",
    packKey: "wude-jianmin",
    worldId: "s2wk00",
    manifest: shenmue2WudeJianminManifest,
    audioManifest: shenmue2WudeJianminAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/wude-zhangyu",
    packKey: "wude-zhangyu",
    worldId: "s2wn00",
    manifest: shenmue2WudeZhangyuManifest,
    audioManifest: shenmue2WudeZhangyuAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/wude-zhoushan",
    packKey: "wude-zhoushan",
    worldId: "s2wesm",
    manifest: shenmue2WudeZhoushanManifest,
    audioManifest: shenmue2WudeZhoushanAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/wude-guixiang",
    packKey: "wude-guixiang",
    worldId: "s2wk00",
    manifest: shenmue2WudeGuixiangManifest,
    audioManifest: shenmue2WudeGuixiangAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/man-mo-chores",
    packKey: "man-mo-chores",
    worldId: "s2wb01",
    manifest: shenmue2ManMoChoresManifest,
    audioManifest: shenmue2ManMoChoresAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/da-yuan-ending",
    packKey: "da-yuan-ending",
    worldId: "s2wta0",
    manifest: shenmue2DaYuanEndingManifest,
    audioManifest: shenmue2DaYuanEndingAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/chawan-sign",
    packKey: "chawan-sign",
    worldId: "s2wt00",
    manifest: shenmue2ChawanSignManifest,
    audioManifest: shenmue2ChawanSignAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/airing-books",
    packKey: "airing-books",
    worldId: "s2d2wbbk",
    manifest: shenmue2AiringBooksManifest,
    audioManifest: shenmue2AiringBooksAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/man-mo-bistro",
    packKey: "man-mo-bistro",
    worldId: "s2d2tofb",
    manifest: shenmue2ManMoBistroManifest,
    audioManifest: shenmue2ManMoBistroAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/beverly-hills-wharf",
    packKey: "beverly-hills-wharf",
    worldId: "s2d2ab00",
    manifest: shenmue2BeverlyHillsWharfManifest,
    audioManifest: shenmue2BeverlyHillsWharfAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/ren-of-the-heavens",
    packKey: "ren-of-the-heavens",
    worldId: "s2d2ak00",
    manifest: shenmue2RenOfTheHeavensManifest,
    audioManifest: shenmue2RenOfTheHeavensAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/kowloon-arrival",
    packKey: "kowloon-arrival",
    worldId: "s2d3q100",
    manifest: shenmue2KowloonArrivalManifest,
    audioManifest: shenmue2KowloonArrivalAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/kowloon-rens-hideout",
    packKey: "kowloon-rens-hideout",
    worldId: "s2d3qrr0",
    manifest: shenmue2KowloonRensHideoutManifest,
    audioManifest: shenmue2KowloonRensHideoutAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/kowloon-yuans-room",
    packKey: "kowloon-yuans-room",
    worldId: "s2d3qedj",
    manifest: shenmue2KowloonYuansRoomManifest,
    audioManifest: shenmue2KowloonYuansRoomAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/kowloon-yuanda-zhu",
    packKey: "kowloon-yuanda-zhu",
    worldId: "s2d3qdkj",
    manifest: shenmue2KowloonYuandaZhuManifest,
    audioManifest: shenmue2KowloonYuandaZhuAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/kowloon-yellow-head-rooftop",
    packKey: "kowloon-yellow-head-rooftop",
    worldId: "s2d3qfrr",
    manifest: shenmue2KowloonYellowHeadRooftopManifest,
    audioManifest: shenmue2KowloonYellowHeadRooftopAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/guilin-langhuishan",
    packKey: "guilin-langhuishan",
    worldId: "s2d4krh1",
    manifest: shenmue2GuilinLanghuishanManifest,
    audioManifest: shenmue2GuilinLanghuishanAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/guilin-path-to-bailu",
    packKey: "guilin-path-to-bailu",
    worldId: "s2d4kww1",
    manifest: shenmue2GuilinPathToBailuManifest,
    audioManifest: shenmue2GuilinPathToBailuAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
  shenmue2StoryCutscenePackage({
    id: "shenmue2/guilin-shenhuas-house",
    packKey: "guilin-shenhuas-house",
    worldId: "s2d4ksh1",
    manifest: shenmue2GuilinShenhuasHouseManifest,
    audioManifest: shenmue2GuilinShenhuasHouseAudio,
    packageActors: {
      RYO_: SHENMUE2_ACTOR_RYO,
    },
  }),
]);

// Keep the original MSKA preview untouched. Story mode adds the preceding
// SA1116 conversation uses the room director's camera sequence in Story.
const firstDojoBase = SOURCE_CUTSCENE_PACKAGES.find(definition => definition.id === "mska");
export const NATIVE_CUTSCENE_PACKAGES = Object.freeze([...SOURCE_CUTSCENE_PACKAGES, ...EVERYDAY_CUTSCENE_PACKAGES, ...SHENMUE2_STORY_CUTSCENE_PACKAGES, Object.freeze({
  // YQ14 uses Dobuita's original global coordinates. Story encounters reuse
  // this package in the live street; the isolated viewer preview stays intact.
  ...SOURCE_CUTSCENE_PACKAGES.find(definition=>definition.id==="yq14"),
  id:"story-heartbeats-alley",worldId:"dobuita",
}), Object.freeze({
  ...firstDojoBase,
  id: "first-dojo",
  playback: Object.freeze({
    manifest: { ...mskaActivityManifest, activities: mskaActivityManifest.activities.map(activity => ({
      ...activity, authoredLeadIn: { lines: firstDojoAudio.authoredLeadIn.lines, ...firstDojoStaging },
    })) },
    audioManifest: { ...mskaAudioManifest, voices: [...firstDojoAudio.voices, ...mskaAudioManifest.voices] },
  }),
})].map(definition => bindNativeCutsceneFacialAssets(
  normalizeCutscenePackageManifestBindings(definition),
  nativeFaceManifest,
  runtimeAssetUrl,
)));

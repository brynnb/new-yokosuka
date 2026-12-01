# Early Story cutscene review

This is a representative first playthrough, from the first time Ryo can move
in his bedroom through the Chinese letter translation. The order varies with
the leads a player follows. The four opening films, ordinary gameplay-camera
talks, combat input, and gate reminders are outside this count. See the
[master event inventory](shenmue1-story-event-master.generated.md)
for the branching cases and original data references.

| # | Story beat | Baseline review |
| --- | --- | --- |
| 1 | First allowance | Native doorway and handover, including the held envelope |
| 2 | First dojo visit | Recovered camera tracks and acting for Ryo and Fuku-san |
| 3 | Megumi at the shrine | Native framing of both actors and the kitten box |
| 4 | Feeding the kitten | Native fish and tofu alternatives |
| 5 | Heartbeats alley introduction and beer | Native low tracking shot and encounter setup |
| 6 | Heartbeats bar confrontation and aftermath | Revised authored composition and passive motions; original fight choreography is still unresolved |
| 7 | Parking-lot ambush introduction | Native street framing |
| 8 | Parking-lot trap | Native approach into the ambush |
| 9 | Parking-lot interrogation | Revised authored two-person staging; original grab is still unresolved |
| 10 | First tattoo-parlor visit | Revised authored framing with the artist grounded at his source location |
| 11 | Charlie confrontation introduction | Native tattoo-room setup |
| 12 | Charlie confrontation aftermath | Native close-up and appointment |
| 13 | Nozomi after the tattoo parlor (optional) | Native street staging |
| 14 | Fuku-san after dojo practice | Native dialogue follow-up |
| 15 | Ine-san invites Ryo inside | Native door and grounds staging |
| 16 | The Chinese letter | Native handover including the letter in Ryo's hand |
| 17 | Fuku-san at the gate | Native low approach and two-person reading |
| 18 | Gao Wen and the gang | Revised introduction framing; original motions for the later hostage hold |
| 19 | Gao Wen after the rescue | Revised two-person shot and original ball-holding motion |
| 20 | Xia translates the letter | Original TOKI camera and handover played in the live Russiya shop; some foreground furniture is different |

The browser review sampled 17 native clips (including route variants) and
replayed the five revised authored scenes in their gameplay maps. The review
also used earlier connected-playthrough captures for later shots and branches.
It does not certify every frame or a fresh, continuous playthrough of all 20
beats. The two visual checks are available through
[`first-allowance.spec.js`](../../tests/e2e/first-allowance.spec.js) on a
resumed character in an isolated Story environment:

- `NEW_YOKOSUKA_EARLY_NATIVE_REVIEW_E2E=true` samples authored frames of the
  native clips and cancels playback without settling any outcomes.
- `NEW_YOKOSUKA_EARLY_STAGING_REVIEW_E2E=true` checks the moving cameras and
  actor poses, then verifies that gameplay controls and actor ownership return.
  Use an evening checkpoint so Hato is at Heartbeats.

The house door is a separate map transition; its original shoe-changing
animation remains unresolved.

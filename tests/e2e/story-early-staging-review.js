import { expect } from "@playwright/test";

async function loadReviewWorld(page, world) {
  await page.evaluate(world => window.storyProbe.lifecycle.travelToWorld(world), world);
  await page.waitForFunction(world => {
    const runtime = window.storyProbe.lifecycle.worldRuntime;
    return runtime.activeWorld.id === world && runtime.ready && !runtime.switching;
  }, world, {timeout:90_000});
}

// Render Story's real authored data in its own maps. No prerequisite flags are
// fabricated and no outcome is submitted merely to inspect the presentation.
export async function reviewEarlyStoryStaging(page, testInfo, character) {
  const checkpoint = () => page.request.get(`/api/characters/${character.id}/state`).then(r => r.json());
  const before = await checkpoint();
  for (const [id, world] of [
    ["s1.heartbeats.bar.staging", "dbhb"],
    ["s1.d000.ambush.interrogation", "dobuita"],
    ["s1.tatq.first-visit", "tatq"],
    ["s1.jd00.gao-introduction", "sakuragaoka"],
    ["s1.jd00.gao-aftermath", "sakuragaoka"],
  ]) {
    await loadReviewWorld(page, world);
    await page.evaluate(async id => {
      const p = window.storyProbe;
      const controller = p.regions.controller;
      const presentation = controller.presentation;
      const {createScriptEventPresentationCatalog} = await import("/play/scripts/ScriptEventPresentationCatalog.js");
      const sequence = createScriptEventPresentationCatalog().sequence(id + ".start");
      if (!sequence) throw Error("No Story staging for " + id);
      // The inspection uses production actors and camera, but no live Story
      // script owns this transaction or advances its clock.
      Object.defineProperty(controller, "ownsPlayerPresentation", {configurable:true, get:()=>presentation.ownsPlayerPresentation});
      presentation.begin({area:sequence.area});
      p.earlyStagingReview = {error:null, frame:null};
      const review = p.earlyStagingReview;
      let previous = performance.now();
      const tick = now => {
        const runtime = p.authoredScene;
        try {
          if (runtime?.active && !runtime.update(presentation.transaction, (now - previous) / 1000)) {
            throw Error("Staging stopped updating: " + id);
          }
          previous = now;
          review.frame = requestAnimationFrame(tick);
        } catch (e) {
          review.error = e.message;
        }
      };
      review.frame = requestAnimationFrame(tick);
      void presentation.adapters.playSequence(sequence, presentation.transaction)
        .then(ok => { if (!ok) throw Error("Staging rejected: " + id); })
        .catch(e => { review.error = e.message; });
    }, id);
    const samples = [];
    try {
      for (const time of [0.3, 1.8, 3.5, 6]) {
        await page.waitForFunction(time => {
          const p = window.storyProbe;
          return p.earlyStagingReview.error || (p.authoredScene?.active?.cameraElapsed >= time);
        }, time, {timeout:60_000});
        expect(await page.evaluate(() => window.storyProbe.earlyStagingReview.error)).toBeNull();
        samples.push(await page.evaluate(() => {
          const owner = window.storyProbe.authoredScene.active;
          return {
            elapsed: owner.elapsed,
            camera: owner.lastCameraPose,
            actors: owner.scene.actors.map(({tag}) => {
              const {root, model} = owner.actors.activeActor(tag);
              let poseSignature = 0;
              // Native MT5 pose matrices drive the rendered mesh directly;
              // Babylon mesh-node world matrices can be constant across frames.
              for (const matrix of model.latestControllerMatrices ?? []) {
                for (const value of matrix) {
                  poseSignature = (Math.imul(poseSignature, 31) + Math.round(value * 1e5)) | 0;
                }
              }
              return {tag, enabled:root.isEnabled(), position:root.getAbsolutePosition().asArray(), poseSignature};
            }),
          };
        }));
        await page.screenshot({path:testInfo.outputPath(`${id}-${time}.png`)});
      }
      expect(new Set(samples.map(sample => JSON.stringify(sample.camera))).size).toBeGreaterThan(1);
      for (const {actors} of samples) {
        expect(actors.every(actor => actor.enabled && actor.position.every(Number.isFinite))).toBe(true);
      }
      for (const {tag} of samples[0].actors) {
        const poses = samples.map(sample => sample.actors.find(actor => actor.tag === tag).poseSignature);
        expect(poses.some(signature => signature !== 0), `${id}: rig sampled for ${tag}`).toBe(true);
      }
      expect(new Set(samples.map(sample => sample.actors.map(actor => actor.poseSignature).join(","))).size,
        `${id}: actor positions are backed by changing rig poses`).toBeGreaterThan(1);
      await testInfo.attach(id, {body:JSON.stringify(samples, null, 2), contentType:"application/json"});
    } finally {
      await page.evaluate(() => {
        const p = window.storyProbe;
        cancelAnimationFrame(p.earlyStagingReview.frame);
        p.regions.controller.presentation.rollback("early-staging-review-finished");
        delete p.regions.controller.ownsPlayerPresentation;
      });
    }
    expect(await page.evaluate(() => window.storyProbe.lifecycle.getController().movementLocked)).toBe(false);
    expect(await page.evaluate(() => window.storyProbe.lifecycle.scheduledActors.activityActorOwners.size)).toBe(0);
  }
  const after = await checkpoint();
  expect(after.character.storyFlags).toEqual(before.character.storyFlags);
  expect(after.character.yen).toEqual(before.character.yen);
}

// Sample native playback using exactly the Story activity bindings, including
// both feeding branches. This is visual coverage, not a branch progression test.
export async function reviewEarlyNativeShots(page, testInfo) {
  for (const [area, world, ids] of [
    ["JU00", "yamanose", ["s1.ju00.first-kitten.introduction", "s1.ju00.first-kitten.fish", "s1.ju00.first-kitten.tofu"]],
    ["D000", "dobuita", ["s1.heartbeats.alley.introduction", "s1.heartbeats.alley.beer",
      "s1.d000.ambush.introduction", "s1.d000.ambush.trap", "s1.d000.nozomi-after-parlor.scene"]],
    ["TATQ", "tatq", ["s1.tatq.charlie-introduction.scene", "s1.tatq.charlie-aftermath.scene"]],
    ["JHD0", "exterior", ["s1.jhd0.first-dojo.scene", "s1.jhd0.fuku-resolve.scene",
      "s1.jhd0.ine-letter-invitation.scene", "s1.jhd0.fuku-letter-gate.scene"]],
    ["JOMO", "interior", ["s1.jomo.first-allowance.scene", "s1.jomo.chinese-letter.scene"]],
    ["DRSA", "drsa", ["s1.drsa.xia-letter-translation.scene"]],
  ]) {
    await loadReviewWorld(page, world);
    for (const id of ids) {
      await page.evaluate(({area, id}) => {
        const p = window.storyProbe;
        const presentation = p.regions.controller.presentation;
        const review = p.earlyNativeReview = {error:null, done:false, cancelling:false};
        presentation.begin({area});
        review.pending = presentation.execute({name:"start_activity", arguments:[{type:"string", isStatic:true, value:id}]})
          .catch(error => { if (!review.cancelling) review.error = error.message; })
          .finally(() => { review.done = true; });
      }, {area, id});
      const samples = [];
      try {
        for (const frame of [12, 75, 150]) {
          await page.waitForFunction(frame => {
            const p = window.storyProbe;
            return p.earlyNativeReview.done || p.director?.activeCutscene?.packageRuntime?.activityRuntime.active?.currentFrame >= frame;
          }, frame, {timeout:60_000});
          const {error,done} = await page.evaluate(() => {
            const {error,done} = window.storyProbe.earlyNativeReview;
            return {error,done};
          });
          expect(error, id).toBeNull();
          if (done) {
            expect(frame, `${id}: ended before drawing its first sampled frame`).toBeGreaterThan(12);
            break;
          }
          samples.push(await page.evaluate(() => {
            const p = window.storyProbe;
            const camera = p.lifecycle.scene.activeCamera;
            const runtime = p.director.activeCutscene?.packageRuntime;
            const activity = runtime?.activityRuntime.active;
            return {
              frame:activity?.currentFrame,
              camera:camera?.position.asArray(),
              target:camera?.getTarget().asArray(),
              actors:(activity?.record.actors ?? []).flatMap(tag => {
                const actor = runtime.actors.activeActor(tag);
                return actor ? [{tag, shown:actor.root.isEnabled(), position:actor.root.getAbsolutePosition().asArray()}] : [];
              }),
            };
          }));
          await page.screenshot({ path:testInfo.outputPath(`${id}-frame-${frame}.png`) });
        }
        await testInfo.attach(id, {body:JSON.stringify(samples, null, 2), contentType:"application/json"});
      } finally {
        await page.evaluate(async () => {
          const p = window.storyProbe;
          p.earlyNativeReview.cancelling = true;
          p.regions.controller.presentation.rollback("early-native-review-finished");
          await p.earlyNativeReview.pending;
        });
      }
      expect(await page.evaluate(() => window.storyProbe.lifecycle.getController().movementLocked)).toBe(false);
    }
  }
}

import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { SELECTABLE_CHARACTERS } from "../../play/config/characters.js";

async function downloadExport(page, selector) {
  await page.locator("#export-fab").click();
  const pending = page.waitForEvent("download");
  await page.locator(selector).click();
  const download = await pending;
  expect(await download.failure()).toBeNull();
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

async function waitForAvatar(page, name) {
  await expect.poll(() => page.evaluate(async label => {
    const { default: state } = await import("/src/state.js");
    const root = state.currentMeshes[0];
    return !state.sceneLoadTask && root?.metadata?.viewerCharacterName === label
      && root._mt5CharacterWorldMatrices?.size > 0 && !root._mt5CharacterGpuRig;
  }, name), { timeout: 45_000 }).toBe(true);
  await expect(page.locator("#canvas-container")).not.toHaveClass(/loading-active/);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function openPlayableCatalog(page) {
  // Skip the startup world; all character requests still use their real asset URLs.
  await page.route("**/models.json", route => route.fulfill({ json: [] }));
  await page.goto("/asset-viewer/");
  await expect(page.locator("[data-playable-character-id]")).toHaveCount(SELECTABLE_CHARACTERS.length, { timeout: 45_000 });
}

test("the playable roster is searchable and uses named, textured character downloads", async ({ page }, testInfo) => {
  test.skip(Boolean(process.env.E2E_PREVIEW_ORIGIN), "Uses source modules to wait for the avatar selection.");
  test.setTimeout(120_000);
  await openPlayableCatalog(page);
  const search = page.locator("#asset-search");
  await search.fill("playable characters Ryo Hazuki");
  const ryo = page.locator('[data-playable-character-id="ryo"]');
  await expect(ryo).toBeVisible();
  await ryo.click();
  await waitForAvatar(page, "Ryo Hazuki");
  await page.screenshot({ path: testInfo.outputPath("ryo-viewer.png") });
  const glb = await downloadExport(page, "#export-glb-btn");
  expect(glb.name).toBe("Ryo_Hazuki.glb");
  expect(glb.bytes.toString("ascii", 0, 4)).toBe("glTF");
  const gltf = JSON.parse(glb.bytes.toString("utf8", 20, 20 + glb.bytes.readUInt32LE(12)));
  expect(gltf.meshes.length).toBeGreaterThan(0);
  expect(gltf.images.length).toBeGreaterThan(0);
  expect(gltf.skins).toBeUndefined();

  await search.fill("playable characters Akemi Sato");
  await page.locator('[data-playable-character-id="s1-hos-l"]').click();
  await waitForAvatar(page, "Akemi Sato");
  await page.screenshot({ path: testInfo.outputPath("akemi-viewer.png") });
  const obj = await downloadExport(page, "#export-full-obj-btn");
  expect(obj.name).toBe("Akemi_Sato-OBJ.zip");
  const files = unzipSync(obj.bytes);
  expect(strFromU8(files["Akemi_Sato.obj"])).toContain("mtllib Akemi_Sato.mtl");
  expect(strFromU8(files["Akemi_Sato.mtl"])).toMatch(/map_Kd textures\//);
  expect(Object.keys(files).some(path => /^textures\/.*\.png$/.test(path))).toBe(true);
});

test("Young Ryo has two separated feet in the idle viewer and model downloads", async ({ page }, testInfo) => {
  test.skip(Boolean(process.env.E2E_PREVIEW_ORIGIN), "Uses source modules to inspect the rendered model.");
  test.setTimeout(90_000);
  await openPlayableCatalog(page);
  await page.locator("#asset-search").fill("playable characters Young Ryo");
  await page.locator('[data-playable-character-id="youngRyo"]').click();
  await waitForAvatar(page, "Young Ryo");
  const feet = await page.evaluate(async () => {
    const { default: state } = await import("/src/state.js");
    const root = state.currentMeshes[0];
    return [18, 23].map(key => {
      const node = root._mt5Nodes.find(node => (node.flag & 0xffff) === key);
      const mesh = node.mesh.getChildMeshes().find(mesh => mesh.isEnabled() && mesh.getTotalIndices() > 0);
      mesh.computeWorldMatrix(true);
      const box = mesh.getBoundingInfo().boundingBox;
      const positions = mesh.getVerticesData("position");
      const xs = positions.filter((_, i) => i % 3 === 0);
      return { x: box.centerWorld.x, minX: Math.min(...xs), maxX: Math.max(...xs), count: xs.length,
        objMinX: -box.maximumWorld.x, objMaxX: -box.minimumWorld.x };
    });
  });
  const xs = feet.map(foot => foot.x);
  expect(Math.min(...xs)).toBeLessThan(-0.04);
  expect(Math.max(...xs)).toBeGreaterThan(0.04);
  await page.screenshot({ path: testInfo.outputPath("young-ryo-idle.png") });

  const glb = await downloadExport(page, "#export-glb-btn");
  expect(glb.name).toBe("Young_Ryo.glb");
  const gltf = JSON.parse(glb.bytes.toString("utf8", 20, 20 + glb.bytes.readUInt32LE(12)));
  const exported = gltf.meshes.flatMap(mesh => mesh.primitives.map(primitive => gltf.accessors[primitive.attributes.POSITION]));
  for (const { minX, maxX, count } of feet) {
    // The GLB exporter may flip the X axis when converting handedness.
    expect(exported.some(accessor => accessor.count === count && (
      (Math.abs(accessor.min[0] - minX) < 1e-5 && Math.abs(accessor.max[0] - maxX) < 1e-5)
      || (Math.abs(accessor.min[0] + maxX) < 1e-5 && Math.abs(accessor.max[0] + minX) < 1e-5)
    ))).toBe(true);
  }

  const obj = await downloadExport(page, "#export-full-obj-btn");
  expect(obj.name).toBe("Young_Ryo-OBJ.zip");
  const files = unzipSync(obj.bytes);
  const objects = strFromU8(files["Young_Ryo.obj"]).split(/^o /m).filter(object => /^f /m.test(object));
  const objXs = objects.map(object => [...object.matchAll(/^v ([^ ]+)/gm)].map(match => Number(match[1])));
  for (const { objMinX, objMaxX, count } of feet) {
    expect(objXs.some(xs => xs.length === count && Math.abs(Math.min(...xs) - objMinX) < 1e-5
      && Math.abs(Math.max(...xs) - objMaxX) < 1e-5)).toBe(true);
  }
});

test("Noriko's baked idle and OBJ export use the same full-size geometry", async ({ page }) => {
  test.skip(Boolean(process.env.E2E_PREVIEW_ORIGIN), "Uses source modules to inspect the idle pose.");
  test.setTimeout(90_000);
  await openPlayableCatalog(page);
  await page.locator("#asset-search").fill("playable characters Noriko Nakamura");
  await page.locator('[data-playable-character-id="s1-sha-l"]').click();
  await waitForAvatar(page, "Noriko Nakamura");
  const height = await page.evaluate(async () => {
    const { default: state } = await import("/src/state.js");
    const bounds = state.currentMeshes[0].getHierarchyBoundingVectors(true,
      mesh => mesh.isEnabled() && mesh.getTotalIndices?.() > 0);
    return bounds.max.y - bounds.min.y;
  });
  expect(height).toBeCloseTo(1.58, 2);
  const obj = await downloadExport(page, "#export-full-obj-btn");
  const files = unzipSync(obj.bytes);
  const y = [...strFromU8(files["Noriko_Nakamura.obj"]).matchAll(/^v \S+ (\S+)/gm)].map(match => Number(match[1]));
  expect(Math.max(...y) - Math.min(...y)).toBeCloseTo(height, 4);
});

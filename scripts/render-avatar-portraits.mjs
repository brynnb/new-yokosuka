import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const APP_ORIGIN = process.env.AVATAR_RENDER_ORIGIN || "http://127.0.0.1:5173";
const OUT_DIR = path.resolve(process.cwd(), "public/images/character-avatars");
const WIDTH = 240;
const HEIGHT = 300;

await fs.mkdir(OUT_DIR, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
  ],
});

try {
  const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
  page.on("pageerror", (err) => console.error("[pageerror]", err.message));
  await page.route(`${APP_ORIGIN}/__avatar-render.html`, (route) => {
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><html><body style='margin:0;background:transparent'></body></html>",
    });
  });
  await page.goto(`${APP_ORIGIN}/__avatar-render.html`, { waitUntil: "domcontentloaded" });

  // Build an isolated single-WebGL-context preview host on the page.
  const characters = await page.evaluate(async ({ width, height }) => {
    const [{ SELECTABLE_CHARACTERS }, { CharacterPreview }] = await Promise.all([
      import("/play/config/characters.js"),
      import("/play/account/CharacterPreview.js"),
    ]);

    document.body.innerHTML = "";
    document.body.style.margin = "0";
    document.body.style.background = "transparent";

    const host = document.createElement("div");
    host.style.width = `${width}px`;
    host.style.height = `${height}px`;
    host.style.position = "relative";
    document.body.appendChild(host);

    const preview = new CharacterPreview(host, {
      motion: "idle",
      yawDegrees: 18,
    });
    // Stop continuous loop; we will render on demand right before capture.
    preview.engine.stopRenderLoop();
    preview.canvas.width = width;
    preview.canvas.height = height;
    preview.engine.setSize(width, height, true);

    window.__avatarPreview = preview;
    window.__avatarCharacters = SELECTABLE_CHARACTERS;
    return SELECTABLE_CHARACTERS.map((c) => ({ id: c.id, label: c.label }));
  }, { width: WIDTH, height: HEIGHT });

  console.log(`Rendering ${characters.length} playable avatar portraits to ${OUT_DIR}...`);

  let rendered = 0;
  let failed = 0;
  const startedAt = Date.now();

  for (let i = 0; i < characters.length; i += 1) {
    const { id, label } = characters[i];
    const outPath = path.join(OUT_DIR, `${id}.webp`);

    const dataUrl = await page.evaluate(async (index) => {
      const preview = window.__avatarPreview;
      const character = window.__avatarCharacters[index];
      await preview.show(character);
      if (!preview.root) return null;
      await preview.scene.whenReadyAsync();
      // Render twice so textures/materials are fully bound before synchronous capture.
      preview.scene.render();
      preview.scene.render();
      return preview.canvas.toDataURL("image/webp", 0.88);
    }, i);

    if (!dataUrl || !dataUrl.startsWith("data:image/webp;base64,")) {
      failed += 1;
      console.warn(`  [SKIP] ${id} (${label}): no WebP frame`);
      continue;
    }

    const base64 = dataUrl.slice("data:image/webp;base64,".length);
    await fs.writeFile(outPath, Buffer.from(base64, "base64"));
    rendered += 1;

    if ((i + 1) % 25 === 0 || i + 1 === characters.length) {
      const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
      console.log(`  [${i + 1}/${characters.length}] ${rendered} rendered, ${failed} failed (${elapsed}s)`);
    }
  }

  await page.evaluate(() => {
    window.__avatarPreview?.dispose?.();
  });

  console.log(`Done: ${rendered}/${characters.length} portraits saved (${failed} failed).`);
} finally {
  await browser.close();
}

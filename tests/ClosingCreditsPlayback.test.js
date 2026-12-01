import assert from "node:assert/strict";
import fs from "node:fs";
import {createHash} from "node:crypto";
import {inflateSync} from "node:zlib";
import test from "node:test";
import {closingCreditsFrame, closingCreditsEndTick} from "../play/scripts/ClosingCreditsPlayback.js";
import {NativeScriptActivityRunner} from "../play/scripts/NativeScriptActivityRunner.js";

function decodePngLuma(file) {
  const bytes = fs.readFileSync(file);
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20), colorType = bytes[25];
  const bpp = colorType === 0 ? 1 : colorType === 4 ? 2 : colorType === 2 ? 3 : 4;
  const idat = [];
  for (let o = 8; o < bytes.length;) {
    const len = bytes.readUInt32BE(o), tag = bytes.toString("ascii", o + 4, o + 8);
    if (tag === "IDAT") idat.push(bytes.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = width * bpp, out = new Uint8Array(width * height);
  const prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i += 1) {
      const x = raw[y * (stride + 1) + 1 + i];
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const paeth = () => {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      };
      cur[i] = (x + (filter === 1 ? a : filter === 2 ? b : filter === 3 ? ((a + b) >> 1) : filter === 4 ? paeth() : 0)) & 255;
    }
    for (let x = 0; x < width; x += 1) out[y * width + x] = cur[x * bpp];
    prev.set(cur);
  }
  return { width, height, luma: out };
}

function litBounds(img, yStart, yEnd) {
  let minX = img.width, maxX = -1, minY = yEnd, maxY = -1;
  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      if (img.luma[y * img.width + x] > 64) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  return { width: maxX - minX + 1, height: maxY - minY + 1, minX, maxX, minY, maxY };
}

const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const read = file => JSON.parse(fs.readFileSync(file));
const manifest = read("play/assets/ending/closing-credits/manifest.json");

test("all 61 original closing credit pages, the separate final card and the full score are registered", () => {
  const assets = read("src/runtime-assets.generated.json").assets;
  let next = 1;
  for (const sheet of manifest.sheets) {
    assert.equal(sheet.firstPage, next);
    assert.equal(sheet.height, sheet.pageCount * 512);
    next += sheet.pageCount;
  }
  assert.equal(next - 1, 61);
  assert.equal(manifest.logo.height, 64);
  for (const asset of [manifest.logo, ...manifest.sheets]) {
    const png = fs.readFileSync(asset.path);
    assert.equal(png.readUInt32BE(16), 512);
    assert.equal(png.readUInt32BE(20), asset.height);
    assert.equal(digest(png), asset.sha256);
    assert.equal(assets[asset.path].sha256, asset.sha256);
  }
  const score = read("public/music/manifest.json").tracks[manifest.music.trackId];
  assert.equal(score.loop, false);
  assert.ok(score.durationSeconds >= closingCreditsEndTick / 30);
  assert.equal(score.source.file, "RIM004.SND");
  assert.equal(digest(fs.readFileSync(manifest.music.asset)), assets[manifest.music.asset].sha256);

  // Guard against transposed VQ pages (sideways text) and bottom-up PVR flip.
  const page1 = litBounds(decodePngLuma(manifest.sheets[0].path), 0, 512);
  assert.ok(page1.width > page1.height * 2, `page 1 ("Story By / YU SUZUKI") should be horizontal, got ${page1.width}x${page1.height}`);
  const logo = decodePngLuma(manifest.logo.path);
  const topLine = litBounds(logo, 0, 32), bottomLine = litBounds(logo, 32, 64);
  assert.ok(topLine.width > bottomLine.width * 1.4, `logo top ("Presented by AM2 of CRI") should be wider than bottom ("© CRI 1999"), got ${topLine.width} vs ${bottomLine.width}`);
});

test("original page spacing and end state survive slow frames or a jump in the timeline", () => {
  assert.deepEqual(closingCreditsFrame(0), {phase:"intro",pages:[],opacity:0});
  assert.deepEqual(closingCreditsFrame(90).pages, [{n:1,y:480}]);
  assert.deepEqual(closingCreditsFrame(346).pages, [{n:1,y:-32},{n:2,y:480}]);
  const seen = new Set();
  for (let tick=0; tick < closingCreditsEndTick; tick+=13) {
    const {pages} = closingCreditsFrame(tick);
    for (const page of pages) seen.add(page.n);
    assert.ok(pages.length <= 2);
    if (pages.length === 2) assert.equal(pages[1].y-pages[0].y, 512);
  }
  assert.equal(seen.size,61);
  assert.deepEqual(closingCreditsFrame(15690).pages, [{n:61,y:0}]);
  assert.equal(closingCreditsFrame(15888).phase, "logo");
  assert.equal(closingCreditsFrame(16010).phase, "outro");
  assert.equal(closingCreditsEndTick,16040);
});

test("earned ship activity restores controls on cancellation, retry, completion and presentation failure", async () => {
  let accept, fail;
  let restores = 0;
  const runner = new NativeScriptActivityRunner({
    getArea:() => "MEND", nativeRuntime:{startObjectInteraction(){},onSettled(){},cancel(){}},
    captureClientState:()=>({stage:1}), restoreClientState:s=>{assert.equal(s.stage,1);restores++;},
    capturePlayerState:()=>({world:"s1-voyage"}), restorePlayerState:s=>assert.equal(s.world,"s1-voyage"),
    createClosingCredits:()=>({finished:new Promise((resolve,reject)=>{accept=resolve;fail=reject;}),stop:b=>{accept(b);return true;}}),
  });
  const activity = {kind:"closing-credits",area:"MEND",returnPlayerState:true};
  const context = {area:"MEND"};
  const first = runner.start(activity,context);
  assert.equal(runner.cancel(),true);
  assert.equal(await first,false);
  const second = runner.start(activity,context);
  accept(true);
  assert.equal(await second,true);
  const third = runner.start(activity,context);
  fail(Error("credits asset unavailable"));
  await assert.rejects(third,/credits asset unavailable/);
  assert.equal(restores,3);
  assert.equal(runner.active,null);
  assert.equal(runner.cancel(),false);
});

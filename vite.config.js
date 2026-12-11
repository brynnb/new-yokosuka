import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import runtimeManifest from "./src/runtime-assets.generated.json" with { type: "json" };
import {
  EMULATORJS_FILES,
  emulatorJsCacheRoot,
} from "./scripts/emulatorjs-assets.mjs";
import {
  SHARED_CONTRACT_SPECS,
  computeClientContract,
  readLocalServerRepoState,
} from "./scripts/server-contract-fingerprint.mjs";
import { evaluateServerContract } from "./src/multiplayer/ServerContract.js";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const assetDevTarget = "https://pub-c3aa1dfd53424ee9af1b87ad19954589.r2.dev";
const localRyoMotionPath = resolve(
  projectRoot, ".disc-work/runtime-motion/MOTION.BIN",
);
const ryoMotionPath = [
  process.env.SHENMUE_MOTION_PATH,
  localRyoMotionPath,
].filter(Boolean).find(existsSync) || localRyoMotionPath;
const localFightMotionPath = resolve(
  projectRoot,
  "extracted_disc3_v2/data/SCENE/03/MFBT/M_FGT1.BIN",
);
const fightMotionPath = [
  process.env.SHENMUE_FIGHT_MOTION_PATH,
  resolve(projectRoot, ".disc-work/runtime-motion/M_FGT1.BIN"),
  localFightMotionPath,
].filter(Boolean).find(existsSync) || localFightMotionPath;
const localChaiMotionPath = resolve(
  projectRoot,
  "extracted_disc3_v2/data/SCENE/03/MEND/M_FGT4.BIN",
);
const chaiMotionPath = [
  process.env.SHENMUE_CHAI_MOTION_PATH,
  resolve(projectRoot, ".disc-work/runtime-motion/M_FGT4.BIN"),
  localChaiMotionPath,
  resolve(projectRoot, "extracted_disc2_v2/data/SCENE/02/GMCT/M_FGT4.BIN"),
].filter(Boolean).find(existsSync) || null;
const motionAssets = Object.freeze(new Map([
  ["/motion/MOTION.BIN", ryoMotionPath],
  ["/motion/M_FGT1.BIN", fightMotionPath],
  ...(chaiMotionPath ? [["/motion/M_FGT4.BIN", chaiMotionPath]] : []),
]));
const localModelRoots = [
  process.env.SHENMUE_MODEL_PATH,
  resolve(projectRoot, "public/models"),
].filter((root, index, roots) => (
  Boolean(root)
  && roots.indexOf(root) === index
  && existsSync(root)
));
const localShenmue2Root = [
  process.env.SHENMUE2_MODEL_PATH,
  resolve(projectRoot, ".disc-work/shenmue2-models"),
  resolve(projectRoot, ".disc-work/shenmue2-disc1-models"),
].filter(Boolean).find(existsSync);
const emulatorCacheRoot = emulatorJsCacheRoot(projectRoot);

function copyDirectoryContents(sourceRoot, targetRoot, {
  excludeTopLevel = new Set(),
  relativeDirectory = "",
} = {}) {
  const sourceDirectory = resolve(sourceRoot, relativeDirectory);
  if (!existsSync(sourceDirectory)) return;
  mkdirSync(resolve(targetRoot, relativeDirectory), { recursive: true });
  for (const entry of readdirSync(sourceDirectory, { withFileTypes: true })) {
    if (!relativeDirectory && excludeTopLevel.has(entry.name)) continue;
    const relativePath = relativeDirectory
      ? `${relativeDirectory}/${entry.name}`
      : entry.name;
    if (entry.isDirectory()) {
      copyDirectoryContents(sourceRoot, targetRoot, {
        excludeTopLevel,
        relativeDirectory: relativePath,
      });
      continue;
    }
    // Restored/extracted audio is a development input, never a release input.
    // Keep authored JSON manifests and other public resources in the build.
    if (runtimeManifest.assets[`public/${relativePath}`]
      && !relativePath.endsWith(".json")) continue;
    if (/^(audio|music|textures\/hd)\//.test(relativePath) && !relativePath.endsWith(".json")) continue;
    const targetPath = resolve(targetRoot, relativePath);
    mkdirSync(resolve(targetPath, ".."), { recursive: true });
    copyFileSync(resolve(sourceRoot, relativePath), targetPath);
  }
}

function productionPublicAssets() {
  return {
    name: "copy-production-public-assets",
    apply: "build",
    writeBundle(outputOptions) {
      const outputDirectory = outputOptions.dir || resolve(projectRoot, "dist");
      copyDirectoryContents(resolve(projectRoot, "public"), outputDirectory, {
        // Extracted model binaries are local-development inputs. Production
        // resolves them from R2, and copying an ignored local catalog into a
        // build makes local releases huge and unlike clean CI builds.
        excludeTopLevel: new Set(["models"]),
      });
    },
  };
}

function emulatorAssets() {
  return EMULATORJS_FILES.map((file) => {
    const sourcePath = resolve(emulatorCacheRoot, file.sourcePath);
    if (!existsSync(sourcePath)) {
      throw new Error(
        `Missing pinned EmulatorJS asset ${file.sourcePath}; run npm run prepare:arcade`,
      );
    }
    return { fileName: file.outputPath, sourcePath };
  });
}

function contentTypeFor(pathname) {
  if (pathname.endsWith(".html")) return "text/html; charset=utf-8";
  if (pathname.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (pathname.endsWith(".css")) return "text/css; charset=utf-8";
  if (pathname.endsWith(".json")) return "application/json; charset=utf-8";
  if (pathname.endsWith(".wasm")) return "application/wasm";
  if (pathname.endsWith(".zip")) return "application/zip";
  if (pathname.endsWith(".ogg")) return "audio/ogg";
  if (pathname.endsWith(".wav")) return "audio/wav";
  if (pathname.endsWith(".mp3")) return "audio/mpeg";
  if (pathname.endsWith(".webm")) return "audio/webm";
  if (pathname.endsWith(".png")) return "image/png";
  if (pathname.endsWith(".jpg") || pathname.endsWith(".jpeg")) return "image/jpeg";
  if (pathname.endsWith(".webp")) return "image/webp";
  if (pathname.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

function pipeFileToResponse(response, sourcePath, options = undefined) {
  const stream = createReadStream(sourcePath, options);
  const cleanup = () => {
    if (!stream.destroyed) stream.destroy();
  };
  response.once("close", cleanup);
  stream.once("error", () => {
    cleanup();
    if (!response.writableEnded) response.end();
  });
  stream.pipe(response);
}

function serveFile(request, response, sourcePath) {
  const size = statSync(sourcePath).size;
  response.setHeader("Content-Type", contentTypeFor(sourcePath));
  response.setHeader("Accept-Ranges", "bytes");
  const rangeHeader = request.headers.range;
  if (typeof rangeHeader === "string" && rangeHeader.startsWith("bytes=")) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (match && (match[1] !== "" || match[2] !== "")) {
      let start;
      let end;
      if (match[1] === "") {
        const suffix = Number(match[2]);
        start = Math.max(0, size - suffix);
        end = size - 1;
      } else {
        start = Number(match[1]);
        end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
      }
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= size || start > end) {
        response.statusCode = 416;
        response.setHeader("Content-Range", `bytes */${size}`);
        response.end();
        return;
      }
      response.statusCode = 206;
      response.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
      response.setHeader("Content-Length", String(end - start + 1));
      if (request.method === "HEAD") {
        response.end();
        return;
      }
      pipeFileToResponse(response, sourcePath, { start, end });
      return;
    }
  }
  response.statusCode = 200;
  response.setHeader("Content-Length", String(size));
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  pipeFileToResponse(response, sourcePath);
}

const canonicalDirectoryPages = new Set([
  "/asset-viewer",
  "/play",
  "/cutscene-review",
  "/story-review",
]);

function redirectCanonicalDirectoryPages(server) {
  server.middlewares.use((request, response, next) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      next();
      return;
    }
    const url = new URL(request.url, "http://localhost");
    if (!canonicalDirectoryPages.has(url.pathname)) {
      next();
      return;
    }
    response.statusCode = 308;
    response.setHeader("Location", `${url.pathname}/${url.search}`);
    response.end();
  });
}

// The reviewer uses the actual game's renderer and DOM. Share its HTML shell
// instead of maintaining two copies of every gameplay/presentation element.
function cutsceneReviewPage() {
  const reviewHtmlPath = "story-review/index.html";
  const decorate = html => html
    .replace(/<title>.*?<\/title>/, "<title>Cutscene Review — New Yokosuka</title>")
    .replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex" />');
  return {
    name: "cutscene-review-page",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const pathname = new URL(request.url, "http://localhost").pathname;
        if (!["GET", "HEAD"].includes(request.method)
          || !["/story-review/", "/" + reviewHtmlPath].includes(pathname)) return next();
        try {
          const source = readFileSync(resolve(projectRoot, "play/index.html"), "utf8")
            .replace(/\b(href|src)="\.\//g, '$1="/play/');
          const html = await server.transformIndexHtml("/" + reviewHtmlPath, decorate(source), request.url);
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end(request.method === "HEAD" ? undefined : html);
        } catch (error) { next(error); }
      });
    },
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const playHtml = bundle["play/index.html"];
        if (playHtml?.type !== "asset") throw Error("Missing playback HTML for the cutscene reviewer.");
        this.emitFile({ type: "asset", fileName: reviewHtmlPath, source: decorate(playHtml.source) });
      },
    },
  };
}

function serveMotionAssets(server) {
  server.middlewares.use((request, response, next) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const sourcePath = motionAssets.get(pathname);
    if (!sourcePath) {
      next();
      return;
    }
    if (!existsSync(sourcePath)) {
      response.statusCode = 404;
      response.setHeader("Content-Type", "text/plain; charset=utf-8");
      response.end(`Motion source not found: ${sourcePath}`);
      return;
    }
    response.statusCode = 200;
    response.setHeader("Content-Type", "application/octet-stream");
    response.setHeader(
      "Content-Length",
      String(statSync(sourcePath).size),
    );
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    pipeFileToResponse(response, sourcePath);
  });
}

function servePreparedScenery(server) {
  server.middlewares.use((request, response, next) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const match = /^\/scenery-output\/([a-z0-9-]+)\/(world\.(?:json|bin))$/.exec(pathname);
    if (!match || !["GET", "HEAD"].includes(request.method)) return next();
    const source = resolve(projectRoot, ".disc-work/scenery-bundle", match[1], match[2]);
    if (!existsSync(source)) {
      response.statusCode = 404;
      response.end(`Build the local scenery bundle with npm run build:scenery -- ${match[1]} first.`);
      return;
    }
    response.setHeader("Cache-Control", "no-store");
    serveFile(request, response, source);
  });
}

function serveLocalRuntimeAssets(server) {
  server.middlewares.use((request, response, next) => {
    if (!["GET", "HEAD"].includes(request.method)) return next();
    const pathname = new URL(request.url, "http://localhost").pathname;
    const match = /^\/r2-assets\/shenmue\/runtime\/[0-9a-f]{64}\/(.+)$/.exec(pathname);
    if (!match) return next();
    const relPath = decodeURIComponent(match[1]);
    if (!relPath || relPath.includes("..") || relPath.includes("\\")) return next();
    const source = resolve(projectRoot, relPath);
    if (!source.startsWith(projectRoot) || !existsSync(source)) return next();
    response.setHeader("Cache-Control", "no-cache");
    serveFile(request, response, source);
  });
}

function serveLocalModelAssets(server) {
  if (localModelRoots.length === 0) return;
  server.middlewares.use((request, response, next) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (!pathname.startsWith("/models/")) {
      next();
      return;
    }
    const filename = decodeURIComponent(pathname.slice("/models/".length));
    // The staged Shenmue catalog is flat. Keep requests inside that directory.
    if (!filename || filename.includes("/") || filename.includes("\\")) {
      next();
      return;
    }
    // Local extraction roots may be partial. Resolve each asset independently
    // so a checked-in development subset does not hide files available in a
    // complete staging directory later in the search path.
    const sourcePath = localModelRoots
      .map((root) => resolve(root, filename))
      .find(existsSync);
    if (!sourcePath) {
      next();
      return;
    }
    serveFile(request, response, sourcePath);
  });
}

function serveLocalShenmue2Assets(server) {
  if (!localShenmue2Root) return;
  server.middlewares.use((request, response, next) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    let relativePath = null;
    if (pathname === "/shenmue2/models.json") {
      relativePath = existsSync(resolve(localShenmue2Root, "viewer-models.json"))
        ? "viewer-models.json"
        : "models.json";
    } else {
      const match = pathname.match(/^\/shenmue2\/(models|textures)\/([^/]+)$/);
      if (match) {
        relativePath = `${match[1]}/${decodeURIComponent(match[2])}`;
      }
    }
    if (!relativePath || relativePath.includes("\\") || relativePath.includes("..")) {
      next();
      return;
    }
    const sourcePath = resolve(localShenmue2Root, relativePath);
    if (!existsSync(sourcePath)) {
      next();
      return;
    }
    serveFile(request, response, sourcePath);
  });
}

function serveArcadeFiles(server) {
  const assets = new Map(emulatorAssets().map((asset) => (
    [`/${asset.fileName}`, asset.sourcePath]
  )));
  assets.set(
    "/arcade/emulator.html",
    resolve(projectRoot, "arcade/emulator.html"),
  );
  assets.set(
    "/arcade/emulator.js",
    resolve(projectRoot, "arcade/emulator.js"),
  );
  server.middlewares.use((request, response, next) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const assetPath = assets.get(pathname);
    if (assetPath && existsSync(assetPath)) {
      serveFile(request, response, assetPath);
      return;
    }
    next();
  });
}

function redirectCanonicalAppRoutes(server) {
  const directoryRoutes = new Set(["/asset-viewer", "/play", "/script-editor"]);
  server.middlewares.use((request, response, next) => {
    const url = new URL(request.url, "http://localhost");
    if (!directoryRoutes.has(url.pathname)) {
      next();
      return;
    }
    response.statusCode = 308;
    response.setHeader("Location", `${url.pathname}/${url.search}`);
    response.end();
  });
}

const multiplayerDevPort = Number.parseInt(
  process.env.NEW_YOKOSUKA_DEV_SERVER_PORT || "8080",
  10,
);
const multiplayerDevTarget =
  `http://127.0.0.1:${Number.isInteger(multiplayerDevPort) ? multiplayerDevPort : 8080}`;

const VIRTUAL_SERVER_CONTRACT_ID = "virtual:new-yokosuka-contract";
const RESOLVED_VIRTUAL_SERVER_CONTRACT_ID = `\0${VIRTUAL_SERVER_CONTRACT_ID}`;

async function inspectLiveLocalServerContract() {
  const clientContract = computeClientContract(projectRoot);
  const localRepoState = readLocalServerRepoState({ projectRoot });
  try {
    const response = await fetch(`${multiplayerDevTarget}/healthz`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) {
      return { unreachable: true, status: response.status, clientContract, localRepoState };
    }
    const health = await response.json();
    const serverContract = health?.serverContract || null;
    const evaluation = evaluateServerContract({
      clientContract,
      serverContract,
      localRepoState,
      checkLocalStaleness: true,
    });
    return {
      unreachable: false,
      ...evaluation,
      clientContract,
      serverContract,
      localRepoState,
    };
  } catch (error) {
    return {
      unreachable: true,
      error: error?.message || "server unreachable",
      clientContract,
      localRepoState,
    };
  }
}

function serverContractPlugin() {
  const watchedContractPaths = new Set(
    SHARED_CONTRACT_SPECS.map(entry => resolve(projectRoot, entry.clientPath)),
  );
  return {
    name: "new-yokosuka-server-contract",
    resolveId(id) {
      if (id === VIRTUAL_SERVER_CONTRACT_ID) return RESOLVED_VIRTUAL_SERVER_CONTRACT_ID;
      return null;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_SERVER_CONTRACT_ID) return null;
      for (const filePath of watchedContractPaths) {
        if (existsSync(filePath)) this.addWatchFile(filePath);
      }
      const clientContract = computeClientContract(projectRoot);
      return `export const CLIENT_SERVER_CONTRACT = Object.freeze(${JSON.stringify(clientContract)});\n`;
    },
    configureServer(server) {
      server.watcher.on("change", (changedPath) => {
        if (!watchedContractPaths.has(resolve(changedPath))) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_SERVER_CONTRACT_ID);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }
      });
      server.middlewares.use(async (request, response, next) => {
        const pathname = new URL(request.url, "http://localhost").pathname;
        if (pathname !== "/__dev/server-contract-status" || request.method !== "GET") {
          return next();
        }
        const status = await inspectLiveLocalServerContract();
        response.statusCode = 200;
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.setHeader("Cache-Control", "no-store");
        response.end(JSON.stringify(status));
      });
      server.httpServer?.once("listening", () => {
        void inspectLiveLocalServerContract().then((status) => {
          if (status.unreachable || status.ok) return;
          console.warn("\n[ServerContract] CLIENT / SERVER MISMATCH DETECTED:");
          for (const issue of status.issues) {
            console.warn(`  - ${issue.summary}${issue.detail ? ` (${issue.detail})` : ""}`);
          }
          console.warn("");
        });
      });
    },
  };
}

export default defineConfig({
  // This package is produced from the sibling Lucky Break worktree and its
  // vendored tarball changes during normal local development. Prebundling it
  // would leave a running Vite server serving an older optimized copy after a
  // sync, even though node_modules and production builds contain the new API.
  optimizeDeps: {
    exclude: ["@brynnb/lucky-break-engine"],
  },
  plugins: [
    react(),
    serverContractPlugin(),
    productionPublicAssets(),
    cutsceneReviewPage(),
    {
      name: "canonical-directory-pages",
      configureServer: redirectCanonicalDirectoryPages,
      configurePreviewServer: redirectCanonicalDirectoryPages,
    },
    {
      name: "bundle-ryo-motion",
      configureServer(server) {
        redirectCanonicalAppRoutes(server);
        serveMotionAssets(server);
        servePreparedScenery(server);
        serveLocalRuntimeAssets(server);
        serveLocalModelAssets(server);
        serveLocalShenmue2Assets(server);
        serveArcadeFiles(server);
      },
      generateBundle() {
        for (const [urlPath, sourcePath] of motionAssets) {
          if (!existsSync(sourcePath)) {
            this.warn(`Motion source not found: ${sourcePath}`);
            continue;
          }
          this.emitFile({
            type: "asset",
            fileName: urlPath.slice(1),
            source: readFileSync(sourcePath),
          });
        }
        for (const asset of emulatorAssets()) {
          this.emitFile({
            type: "asset",
            fileName: asset.fileName,
            source: readFileSync(asset.sourcePath),
          });
        }
      },
    },
  ],
  server: {
    watch: {
      ignored: ["**/.disc-work/**", "**/extracted_disc*/**", "**/tests/reports/**"],
    },
    proxy: {
      "/r2-assets": {
        target: assetDevTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/r2-assets/, ""),
      },
      "/ws": {
        target: multiplayerDevTarget,
        ws: true,
      },
      "/api": {
        target: multiplayerDevTarget,
      },
      "/healthz": {
        target: multiplayerDevTarget,
      },
    },
  },
  build: {
    // Publish maps for the open client. The vendored pool engine supplies only
    // compiled JS, with no upstream maps/private TypeScript to compose into these.
    sourcemap: true,
    manifest: false,
    // Copy public assets with the plugin above so local-only extracted models
    // never enter production output. Development still uses Vite's normal
    // public directory and the /models middleware.
    copyPublicDir: false,
    // This project emits thousands of assets. Compressing every output solely
    // to print estimated gzip sizes creates a large end-of-build memory spike
    // on the hosted deploy runner; release compression is handled by Caddy.
    reportCompressedSize: false,
    rollupOptions: {
      input: {
        landing: resolve(projectRoot, "index.html"),
        assetViewer: resolve(projectRoot, "asset-viewer/index.html"),
        play: resolve(projectRoot, "play/index.html"),
        arcadeEmulator: resolve(projectRoot, "arcade/emulator.html"),
      },
      output: {
        entryFileNames: "assets/[hash].js",
        chunkFileNames: "assets/[hash].js",
      },
    },
  },
  worker: {
    rollupOptions: {
      output: {
        entryFileNames: "assets/[hash].js",
        chunkFileNames: "assets/[hash].js",
      },
    },
  },
});

import {loadSceneryBundle, SCENERY_BUNDLE_SCHEMA} from "../../src/rendering/PreparedSceneryBundle.js";
import {readSceneResource, runSceneLoad} from "../../src/rendering/SceneAssets.js";
import {updateModelVisibility} from "../../src/variants.js";
import {auditFixedSceneryPlacements, sceneryPlacementId} from "../../tools/assets/scenery-placement-policy.js";
import {ScheduledSceneObjectCatalog} from "./ScheduledSceneObjectCatalog.js";
import {preparedSceneryKey, preparedScenerySpec} from "./PreparedSceneryPlan.js";
import {fetchAsset, fetchShenmue2Catalog} from "../../src/assetLoader.js";
import publishedCatalog from '../data/scenery-bundles.generated.json' with {type: 'json'};
import {sceneryAssetUrl, SCENERY_CATALOG_SCHEMA} from '../../src/rendering/SceneryAssetCatalog.js';
import {isMobileTouchDevice} from '../../src/rendering/GraphicsPreferences.js';

const SCENERY_DISK_CACHE_NAME = "new-yokosuka-scenery-v1";

const hash = async bytes => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
  .map(byte => byte.toString(16).padStart(2, "0")).join("");

async function openSceneryDiskCache() {
  try {
    if (typeof globalThis.caches?.open === "function") {
      return await globalThis.caches.open(SCENERY_DISK_CACHE_NAME);
    }
  } catch {
    // Private browsing or restricted storage context; fall back silently.
  }
  return null;
}

/** Prepared scenery; all remaining world owners use the ordinary loader. */
export class PreparedSceneryRuntime {
  constructor(state, {baseUrl = "/scenery-output", allowMissing = false, catalog = publishedCatalog} = {}) {
    this.state = state;
    this.baseUrl = baseUrl;
    this.allowMissing = allowMissing;
    if (catalog.schema !== SCENERY_CATALOG_SCHEMA) throw new Error('Invalid scenery catalog');
    this.catalog = catalog;
    this.warmPrefetch = null; // 1-slot desktop-only adjacent/menu district prefetch
    this.diskCachePromise = baseUrl === null ? openSceneryDiskCache() : Promise.resolve(null);
  }

  supports(world) {
    const key = preparedSceneryKey(world);
    return key !== null && (this.baseUrl !== null || Boolean(this.catalog.bundles[key]));
  }

  resource(key, filename) {
    if (this.baseUrl !== null) return {url: `${this.baseUrl}/${key}/${filename}`};
    const record = this.catalog.bundles[key]?.[filename === 'world.json' ? 'manifest' : 'binary'];
    return {url: sceneryAssetUrl(key, filename, record), integrity: record};
  }

  prefetchWorld(world) {
    // Strictly desktop-only: never prefetch adjacent/menu district bundles on mobile or Save-Data.
    if (isMobileTouchDevice() || globalThis.navigator?.connection?.saveData) return false;
    if (!world || !this.supports(world)) return false;
    const key = preparedSceneryKey(world);
    if (!key) return false;
    if (this.warmPrefetch?.key === key) return true;
    this.warmPrefetch?.controller?.abort();
    const controller = new AbortController();
    const entry = { key, controller, files: new Map() };
    this.warmPrefetch = entry;
    for (const filename of ["world.json", "world.bin"]) {
      const resource = this.resource(key, filename);
      if (!resource?.url) continue;
      const promise = this.#readRaw(resource.url, controller.signal, {
        allowMissing: true,
        integrity: resource.integrity,
        priority: "low",
      }).catch(() => null);
      entry.files.set(resource.url, promise);
    }
    return true;
  }

  async #readRaw(path, signal, {allowMissing = false, integrity = null, priority = undefined} = {}) {
    // Immutable published bundles (content-addressed by SHA-256) can be served
    // directly from persistent browser Cache Storage with zero network I/O and
    // zero redundant SHA-256 re-hashing.
    const cache = integrity && this.baseUrl === null ? await this.diskCachePromise : null;
    if (cache) {
      try {
        const cached = await cache.match(path);
        if (cached) {
          const bytes = await cached.arrayBuffer();
          if (bytes.byteLength === integrity.size) {
            return bytes;
          }
          void cache.delete(path).catch(() => {});
        }
      } catch {
        // Ignore Cache Storage read failures and fall through to network.
      }
    }
    const fetchOpts = {
      signal,
      ...(this.baseUrl !== null ? {cache: 'no-store'} : {}),
      ...(priority ? {priority} : {}),
    };
    const response = await fetch(path, fetchOpts);
    if (allowMissing && response.status === 404) return null;
    if (!response.ok) throw new Error(`Prepared scenery request failed (${response.status}): ${path}`);
    const bytes = await response.arrayBuffer();
    if (integrity && (bytes.byteLength !== integrity.size || await hash(bytes) !== integrity.sha256)) {
      throw new Error(`Prepared scenery integrity check failed: ${path}`);
    }
    if (cache && integrity) {
      try {
        const toStore = new Response(bytes.slice(0), {
          headers: { "content-type": "application/octet-stream" },
        });
        void cache.put(path, toStore).catch(() => {});
      } catch {
        // Ignore quota errors cleanly.
      }
    }
    return bytes;
  }

  async read(path, signal, {allowMissing = false, integrity = null} = {}) {
    if (this.warmPrefetch?.files?.has(path)) {
      const warmPromise = this.warmPrefetch.files.get(path);
      this.warmPrefetch.files.delete(path);
      if (this.warmPrefetch.files.size === 0) this.warmPrefetch = null;
      const warmBytes = await warmPromise;
      if (warmBytes && (!integrity || warmBytes.byteLength === integrity.size)) {
        return warmBytes;
      }
    }
    return readSceneResource(
      () => this.#readRaw(path, signal, {allowMissing, integrity}),
      {signal},
    );
  }

  async plan(world, signal) {
    const key = preparedSceneryKey(world);
    const manifestResource = this.resource(key, 'world.json');
    const binaryResource = this.resource(key, 'world.bin');
    // Fire manifest, binary bundle, and model catalog fetches in parallel on
    // millisecond 0 instead of waiting sequentially across 3 network round-trips.
    const binaryPromise = this.read(binaryResource.url, signal, {
      allowMissing: this.allowMissing,
      integrity: binaryResource.integrity,
    }).catch((error) => ({ __binaryError: error }));
    const catalogPromise = readSceneResource(async () => {
      if (world.assetFormat === "MT7") return fetchShenmue2Catalog();
      const response = await fetchAsset("models.json");
      if (!response.ok) throw new Error(`Model catalog request failed (${response.status})`);
      return response.json();
    }, {signal}).catch((error) => ({ __catalogError: error }));

    const bytes = await this.read(manifestResource.url, signal, {
      allowMissing: this.allowMissing,
      integrity: manifestResource.integrity,
    });
    // Fresh checkouts need not have compiled bundles. Only an absent manifest
    // selects the original loader; stale inputs, corrupt data and missing binary
    // payloads must remain visible errors instead of masking a broken build.
    if (bytes === null) {
      console.info(`[Scenery:${key}] No bundle; loading original assets. Build with npm run build:scenery -- ${key}`);
      return null;
    }
    const manifest = JSON.parse(new TextDecoder().decode(bytes));
    if (manifest.schema !== SCENERY_BUNDLE_SCHEMA || manifest.provenance?.key !== key) {
      throw new Error(`Rebuild the local ${key} scenery bundle before loading this world`);
    }
    const allFiles = await catalogPromise;
    if (allFiles?.__catalogError) throw allFiles.__catalogError;
    const spec = preparedScenerySpec(world, allFiles);
    if (JSON.stringify(manifest.provenance.contract) !== JSON.stringify(spec.contract)) {
      throw new Error(`Prepared world definition changed; rebuild the bundle: ${key}`);
    }
    if (world.assetFormat !== "MT7") {
      this.state.allFiles = allFiles;
      this.state.mt5Files = allFiles.filter(file => /\.mt5$/i.test(file));
    }
    const documents = [];
    // Published bundles pin both payloads and the policy verified by the
    // registration tool. Never request research/tooling files in production.
    for (const file of spec.policyFiles) {
      if (this.baseUrl === null) {
        if (manifest.provenance.sources.find(row => row.file === file)?.hash !== this.catalog.bundles[key].policyHashes[file]) {
          throw new Error(`Published scenery policy mismatch: ${file}`);
        }
        continue;
      }
      const bytes = await this.read(`/${file}`, signal);
      if (manifest.provenance.sources.find(row => row.file === file)?.hash !== await hash(bytes)) {
        throw new Error(`Prepared scenery input changed; rebuild the bundle: ${file}`);
      }
      documents.push(JSON.parse(new TextDecoder().decode(bytes)));
    }
    const included = new Set();
    if (spec.policyFiles.length && this.baseUrl !== null) {
      const [, scheduled, fixtures] = documents;
      // Recheck the actual gameplay placements, including any route enrichment.
      const audit = auditFixedSceneryPlacements(world.placements,
        new ScheduledSceneObjectCatalog(scheduled).definitions(world.id), fixtures);
      if (JSON.stringify(audit) !== JSON.stringify(manifest.provenance.placements)) {
        throw new Error("Gameplay placement ownership changed; rebuild the scenery bundle");
      }
      for (const row of audit.rows) if (row.included) included.add(row.id);
    } else if (spec.policyFiles.length) {
      for (const row of manifest.provenance.placements.rows) if (row.included) included.add(row.id);
    }
    const models = spec.models;
    if (JSON.stringify(manifest.templates.map(row => row.model)) !== JSON.stringify(models)) {
      throw new Error("Prepared model coverage changed; rebuild the scenery bundle");
    }
    if (JSON.stringify(manifest.hierarchies.map(row => row.model)) !== JSON.stringify(spec.ownership?.hierarchyFilenames || [])) {
      throw new Error("Prepared resident hierarchy coverage changed; rebuild the scenery bundle");
    }
    return {
      manifest,
      spec,
      binaryPromise,
      models: new Set(models),
      placements: world.placements.filter(row => !included.has(sceneryPlacementId(row))),
    };
  }

  async load({world, composition, manifest, binaryPromise = null, signal, additionalProgressTotal, onProgress}) {
    const state = this.state;
    return runSceneLoad(state, {signal}, async cancelled => {
      onProgress({loaded: 0, total: additionalProgressTotal + 1});
      let rawBinary;
      if (binaryPromise) {
        const result = await binaryPromise;
        if (result?.__binaryError) throw result.__binaryError;
        rawBinary = result;
      } else {
        const resource = this.resource(preparedSceneryKey(world), 'world.bin');
        rawBinary = await this.read(resource.url, signal, {integrity: resource.integrity});
      }
      const bytes = new Uint8Array(rawBinary);
      if (cancelled()) return false;
      const bundle = await loadSceneryBundle(state.scene, manifest, bytes, {signal});
      if (cancelled()) { bundle.dispose(); return false; }
      state.preparedSceneryResources = bundle;
      state.currentMeshes = [...bundle.roots];
      state.singleModelMode = false;
      // Match loadMt7Scene: MT7's authoritative timed-layer owner runs later.
      // A legacy currentZone would also let MT5 variants alter those roots on
      // subsequent clock/weather changes, not just during initial loading.
      state.currentZone = world.assetFormat === "MT7" ? null : manifest.provenance.contract.zone;
      state.currentScenePrefix = world.assetFormat === "MT7" ? null : world.prefix;
      state.currentSceneComposition = world.assetFormat === "MT7" ? null : composition;
      state.currentVariantProfile = manifest.provenance.contract.variantProfile || null;
      // MT7 day/night layers belong to WorldMapLayerState, not MT5 variants.
      if (world.assetFormat !== "MT7") updateModelVisibility(state);
      onProgress({loaded: 1, total: additionalProgressTotal + 1});
      return true;
    });
  }
}

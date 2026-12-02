import assert from "node:assert/strict";
import test from "node:test";

import {
  REQUIRED_WELCOME_CHARACTER_FIELDS,
  evaluateServerContract,
} from "../src/multiplayer/ServerContract.js";
import {
  canonicalJsonHash,
  computeClientContract,
} from "../scripts/server-contract-fingerprint.mjs";

test("canonicalJsonHash normalizes object key ordering, whitespace, and stripped metadata keys", () => {
  const a = canonicalJsonHash({ b: 1, a: { z: "x<y>&z", source: "drop" }, generatedFrom: "drop" }, ["source", "generatedFrom"]);
  const b = canonicalJsonHash({ a: { z: "x<y>&z" }, b: 1 });
  assert.equal(a, b);
  assert.equal(a.length, 16);
});

test("evaluateServerContract catches missing serverContract, missing character fields, catalog drift, and stale local binary", () => {
  const clientContract = computeClientContract();
  assert.equal(Object.keys(clientContract.contractHashes).length, 14);

  // Matching server passes cleanly.
  const matchingServer = {
    protocolVersion: clientContract.protocolVersion,
    vcsRevision: "abc1234567890",
    vcsModified: false,
    characterFields: [...REQUIRED_WELCOME_CHARACTER_FIELDS, "extraFutureField"],
    welcomeFields: ["v", "type", "character", "serverContract"],
    contractHashes: { ...clientContract.contractHashes },
  };
  assert.deepEqual(
    evaluateServerContract({
      clientContract,
      serverContract: matchingServer,
      localRepoState: { headRevision: "abc1234567890", branch: "main", hasDirtyGoFiles: false },
      checkLocalStaleness: true,
    }),
    { ok: true, issues: [] },
  );

  // Missing allowanceLastPaidDay (the exact regression we hit!) is caught immediately.
  const missingAllowance = evaluateServerContract({
    clientContract,
    serverContract: {
      ...matchingServer,
      characterFields: REQUIRED_WELCOME_CHARACTER_FIELDS.filter(f => f !== "allowanceLastPaidDay"),
    },
  });
  assert.equal(missingAllowance.ok, false);
  assert.equal(missingAllowance.issues[0].code, "missing_character_fields");
  assert.match(missingAllowance.issues[0].summary, /allowanceLastPaidDay/);

  // Shared JSON catalog drift is caught with exact catalog name.
  const driftedCatalog = evaluateServerContract({
    clientContract,
    serverContract: {
      ...matchingServer,
      contractHashes: { ...matchingServer.contractHashes, "story-regions": "0000000000000000" },
    },
  });
  assert.equal(driftedCatalog.ok, false);
  assert.equal(driftedCatalog.issues[0].code, "contract_hash_mismatch");
  assert.match(driftedCatalog.issues[0].summary, /story-regions/);

  // Docs-only commits on top of the built server revision do not false-alarm when codeRevision still matches.
  assert.deepEqual(
    evaluateServerContract({
      clientContract,
      serverContract: matchingServer,
      localRepoState: { headRevision: "docs12345678", codeRevision: "abc1234567890", branch: "codex/test", hasDirtyGoFiles: false },
      checkLocalStaleness: true,
    }),
    { ok: true, issues: [] },
  );

  // Stale local Go binary (different git code revision) is caught in dev mode.
  const staleBinary = evaluateServerContract({
    clientContract,
    serverContract: matchingServer,
    localRepoState: { headRevision: "deadbeef12345", codeRevision: "deadbeef12345", branch: "codex/test", hasDirtyGoFiles: false },
    checkLocalStaleness: true,
  });
  assert.equal(staleBinary.ok, false);
  assert.equal(staleBinary.issues[0].code, "stale_local_server_binary");

  // Uncommitted Go changes not compiled into a clean binary are caught.
  const dirtyRepo = evaluateServerContract({
    clientContract,
    serverContract: matchingServer,
    localRepoState: { headRevision: "abc1234567890", branch: "codex/test", hasDirtyGoFiles: true },
    checkLocalStaleness: true,
  });
  assert.equal(dirtyRepo.ok, false);
  assert.equal(dirtyRepo.issues[0].code, "stale_local_server_binary");

  // Old server that does not send serverContract at all is caught immediately.
  const legacyServer = evaluateServerContract({
    clientContract,
    serverContract: null,
    welcomeCharacter: { id: 5, name: "Sdfsdfsdf" },
  });
  assert.equal(legacyServer.ok, false);
  assert.deepEqual(
    legacyServer.issues.map(i => i.code),
    ["server_contract_missing", "missing_character_fields"],
  );
});

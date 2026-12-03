// Shared client/server contract evaluation (pure JS, safe in browser and Node).
// Uses automatic catalog hashes and reflected wire field lists instead of
// manual version numbers so ordinary client-only or server-internal changes
// never require manual version bumps.

export const REQUIRED_WELCOME_CHARACTER_FIELDS = Object.freeze([
  "id",
  "name",
  "avatarId",
  "worldId",
  "playMode",
  "modeRevision",
  "openingCompleted",
  "storyTimeMs",
  "scriptStateRevision",
  "storyFlags",
  "allowanceLastPaidDay",
  "yen",
]);

function shortRevision(revision) {
  if (!revision || typeof revision !== "string") return "unknown";
  return revision.slice(0, 8);
}

function revisionsMatch(a, b) {
  if (!a || !b) return false;
  return a === b || a.startsWith(b) || b.startsWith(a);
}

export function evaluateServerContract({
  clientContract,
  serverContract,
  welcomeCharacter = null,
  localRepoState = null,
  checkLocalStaleness = false,
} = {}) {
  const issues = [];
  if (!clientContract) {
    return { ok: true, issues };
  }

  if (!serverContract || typeof serverContract !== "object") {
    issues.push({
      code: "server_contract_missing",
      severity: "error",
      summary: "Running server does not report a contract fingerprint (outdated server binary).",
      detail: "Rebuild and restart new-yokosuka-server so it includes internal/contract.",
    });
    if (welcomeCharacter && typeof welcomeCharacter === "object") {
      if (typeof welcomeCharacter.allowanceLastPaidDay !== "number") {
        issues.push({
          code: "missing_character_fields",
          severity: "error",
          summary: "welcome.character is missing required field: allowanceLastPaidDay",
          detail: "Server is missing commit 6c8b9a9 / allowanceLastPaidDay on CharacterProfile.",
        });
      }
    }
    return { ok: false, issues };
  }

  if (
    Number.isInteger(clientContract.protocolVersion)
    && Number.isInteger(serverContract.protocolVersion)
    && serverContract.protocolVersion !== clientContract.protocolVersion
  ) {
    issues.push({
      code: "protocol_version_mismatch",
      severity: "error",
      summary: `Protocol version mismatch: client expects v${clientContract.protocolVersion}, server speaks v${serverContract.protocolVersion}.`,
      detail: "Update and restart the mismatched side.",
    });
  }

  const requiredFields = clientContract.requiredCharacterFields || REQUIRED_WELCOME_CHARACTER_FIELDS;
  const serverCharFields = new Set(Array.isArray(serverContract.characterFields) ? serverContract.characterFields : []);
  const missingFields = requiredFields.filter(field => !serverCharFields.has(field));
  if (missingFields.length > 0) {
    issues.push({
      code: "missing_character_fields",
      severity: "error",
      summary: `Server CharacterProfile is missing required field(s): ${missingFields.join(", ")}`,
      detail: `Server rev ${shortRevision(serverContract.vcsRevision)} does not emit all fields required by this client.`,
    });
  }

  const clientHashes = clientContract.contractHashes || {};
  const serverHashes = serverContract.contractHashes || {};
  const mismatchedCatalogs = [];
  for (const [name, clientHash] of Object.entries(clientHashes)) {
    const serverHash = serverHashes[name];
    if (!serverHash) {
      mismatchedCatalogs.push(`${name} (missing on server)`);
    } else if (serverHash !== clientHash) {
      mismatchedCatalogs.push(`${name} (client ${clientHash.slice(0, 8)} != server ${serverHash.slice(0, 8)})`);
    }
  }
  if (mismatchedCatalogs.length > 0) {
    issues.push({
      code: "contract_hash_mismatch",
      severity: "error",
      summary: `Shared contract catalog(s) differ: ${mismatchedCatalogs.join(", ")}`,
      detail: "Sync the shared JSON contracts (scripts/check-server-contract.mjs) and rebuild/restart the server.",
    });
  }

  if (checkLocalStaleness && localRepoState?.headRevision) {
    const matchesCurrentCode = (
      revisionsMatch(serverContract.vcsRevision, localRepoState.headRevision)
      || (localRepoState.codeRevision && revisionsMatch(serverContract.vcsRevision, localRepoState.codeRevision))
    );
    if (!serverContract.vcsRevision) {
      issues.push({
        code: "stale_local_server_binary",
        severity: "warning",
        summary: "Running local server binary has no embedded Git revision.",
        detail: `Rebuild new-yokosuka-server from ${localRepoState.branch || "HEAD"} (${shortRevision(localRepoState.headRevision)}).`,
      });
    } else if (!matchesCurrentCode) {
      issues.push({
        code: "stale_local_server_binary",
        severity: "error",
        summary: `Running local server (${shortRevision(serverContract.vcsRevision)}) is behind/different from new-yokosuka-server HEAD (${shortRevision(localRepoState.codeRevision || localRepoState.headRevision)} on ${localRepoState.branch || "detached"}).`,
        detail: "Rebuild and restart .build/new-yokosuka-server.",
      });
    } else if (localRepoState.hasDirtyGoFiles && !serverContract.vcsModified) {
      issues.push({
        code: "stale_local_server_binary",
        severity: "warning",
        summary: "new-yokosuka-server has uncommitted Go edits not compiled into the running binary.",
        detail: "Rebuild and restart .build/new-yokosuka-server to pick up local server edits.",
      });
    }
  }

  return {
    ok: issues.length === 0,
    issues,
  };
}
